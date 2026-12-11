-- Voice entries: flag default, RLS isolation, accuracy view math, state transitions.
begin;
\ir support/fixtures.sql

select tap.is((select voice_enabled from public.shops where id = '00000000-0000-0000-0000-0000000000a2'), false, 'voice_enabled defaults to false');

-- disabled shop: no items leak, drafts refused
set local role service_role;
select tap.is(public.voice_context(1001)->>'voice_enabled', 'false', 'context says voice is off');
select tap.is(jsonb_array_length(public.voice_context(1001)->'items'), 0, 'no item list returned while voice is off');
select tap.throws($$select public.voice_create_draft('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2','x','{}','t',1000)$$,
  'voice_disabled', 'draft refused while voice is off');
select tap.is(public.voice_context(555555), null::jsonb, 'unknown telegram user -> null');
reset role;

update public.shops set voice_enabled = true;
update public.items set aliases = array['cha','kafe'] where id = '00000000-0000-0000-0000-0000000000a3';
set local role service_role;
select tap.is(jsonb_array_length(public.voice_context(1001)->'items'), 2, 'enabled: shop A items returned (own shop only)');
select tap.is(public.voice_context(1001)->'items'->1->'aliases', '["cha", "kafe"]'::jsonb, 'aliases returned');
select tap.is(public.voice_context(1001)->>'exchange_rate', '4000', 'exchange rate returned');
select tap.throws($$select public.voice_create_draft('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a2','x','{}','t',1)$$,
  'not_a_member', 'a non-member cannot create a draft for the shop');
-- entries: A: 3 confirmed clean, 1 edited(corrected), 1 cancelled, 1 draft ; B: 1 draft
create temp table ids (k text, id uuid);
grant all on ids to public;
insert into ids select 'a' || g, public.voice_create_draft('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2','two tea','{"lines":[]}','elevenlabs',3000)
  from generate_series(1, 6) g;
insert into ids select 'b1', public.voice_create_draft('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b2','coffee','{}','whisper',2000)
  where false;
reset role;
update public.shops set voice_enabled = true where id = '00000000-0000-0000-0000-0000000000b2';
set local role service_role;
insert into ids select 'b1', public.voice_create_draft('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b2','coffee','{}','whisper',2000);
reset role;

-- real sales to link
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  for i in 1..4 loop
    perform public.create_sale(('70000000-0000-0000-0000-00000000000' || i)::uuid, '00000000-0000-0000-0000-0000000000a2',
      'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]');
  end loop;
end $$;
reset role;

set local role service_role;
select tap.is(public.voice_complete_entry((select id from ids where k='a1'), '70000000-0000-0000-0000-000000000001'), 'confirmed', 'complete -> confirmed');
select tap.is(public.voice_complete_entry((select id from ids where k='a1'), '70000000-0000-0000-0000-000000000001'), 'confirmed', 'complete twice -> still confirmed (idempotent)');
select tap.is(public.voice_complete_entry((select id from ids where k='a1'), '70000000-0000-0000-0000-000000000009'), 'confirmed', 'a later complete with another sale id changes nothing');
select tap.is((select sale_id from public.voice_entries where id = (select id from ids where k='a1')), '70000000-0000-0000-0000-000000000001'::uuid, 'sale link kept from the first confirm');
select public.voice_complete_entry((select id from ids where k='a2'), '70000000-0000-0000-0000-000000000002');
select public.voice_complete_entry((select id from ids where k='a3'), '70000000-0000-0000-0000-000000000003');
select tap.is(public.voice_cancel_entry((select id from ids where k='a5')), 'cancelled', 'cancel draft');
select tap.is(public.voice_cancel_entry((select id from ids where k='a1')), 'confirmed', 'a confirmed entry cannot be cancelled');
select tap.is(public.voice_complete_entry((select id from ids where k='a5'), '70000000-0000-0000-0000-000000000003'), 'cancelled', 'a cancelled entry cannot be confirmed');
select tap.throws($$select public.voice_complete_entry((select id from ids where k='a6'), (select 'ffffffff-0000-0000-0000-000000000000'::uuid))$$, 'sale_not_in_shop', 'cannot link a sale that does not exist');
reset role;

-- edit path is called by the shop's own member (Mini App)
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is(public.voice_resolve_in_app((select id from ids where k='a4'), true, '70000000-0000-0000-0000-000000000004'), 'edited', 'resolve marks entry edited');
select tap.is((select was_corrected from public.voice_entries where id = (select id from ids where k='a4')), true, 'edited entry has was_corrected = true');
reset role;
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.throws($$select public.voice_resolve_in_app((select id from ids where k='a6'), true)$$, 'not_a_member', 'other shop cannot resolve A entry');
reset role;

-- in-app resolve WITHOUT a Supabase sale (the Mini App keeps sales in its own store)
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is(public.voice_resolve_in_app((select id from ids where k='a6'), false), 'edited', 'resolve without a sale id works');
select tap.is((select sale_id from public.voice_entries where id = (select id from ids where k='a6')), null::uuid, 'no sale linked');
select tap.is((select was_corrected from public.voice_entries where id = (select id from ids where k='a6')), false, 'saved unchanged in the app => was_corrected = false');
select tap.is(public.voice_resolve_in_app((select id from ids where k='a6'), true), 'edited', 'second resolve is a no-op');
select tap.is((select was_corrected from public.voice_entries where id = (select id from ids where k='a6')), false, '...and does not flip was_corrected');
select tap.is(public.voice_resolve_in_app((select id from ids where k='a1'), true), 'confirmed', 'an entry the bot already confirmed is reported as confirmed (duplicate warning)');
reset role;

-- the accuracy view: A has 6 entries: 3 confirmed, 2 edited (a4 corrected, a6 saved unchanged in the app), 1 cancelled
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((select total_entries from public.voice_accuracy), 6::bigint, 'view: total 6');
select tap.is((select completed_entries from public.voice_accuracy), 5::bigint, 'view: 5 ended in a sale');
select tap.is((select uncorrected_entries from public.voice_accuracy), 4::bigint, 'view: 4 saved without correction');
select tap.is((select cancelled_entries from public.voice_accuracy), 1::bigint, 'view: 1 cancelled');
select tap.is((select accuracy from public.voice_accuracy), 0.8000::numeric, 'view: accuracy = 4 / 5 = 0.80');
select tap.is((select count(*)::int from public.voice_accuracy), 1, 'view shows only my shop');
-- RLS
select tap.is((select count(*)::int from public.voice_entries), 6, 'A sees only own shop''s 6 entries');
select tap.is((select count(*)::int from public.voice_entries where shop_id = '00000000-0000-0000-0000-0000000000b2'), 0, 'A cannot read B entries');
select tap.throws($$insert into public.voice_entries (shop_id, user_id, transcript, parsed, status, stt_provider) values ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000a1','x','{}','draft','t')$$, 'permission denied', 'no direct insert');
select tap.throws($$update public.voice_entries set status = 'confirmed'$$, 'permission denied', 'no direct update');
select tap.throws($$delete from public.voice_entries$$, 'permission denied', 'no delete');
select tap.throws($$select public.voice_create_draft('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2','x','{}','t',1)$$, 'permission denied', 'users cannot call voice_create_draft');
select tap.throws($$select public.voice_complete_entry(gen_random_uuid(), gen_random_uuid())$$, 'permission denied', 'users cannot call voice_complete_entry');
select tap.throws($$select public.voice_context(1001)$$, 'permission denied', 'users cannot call voice_context');
-- owner can flip the flag for own shop only
update public.shops set voice_enabled = false where id = '00000000-0000-0000-0000-0000000000a2';
select tap.is((select voice_enabled from public.shops where id = '00000000-0000-0000-0000-0000000000a2'), false, 'owner can switch voice off');
with u as (update public.shops set voice_enabled = false where id = '00000000-0000-0000-0000-0000000000b2' returning 1)
  select tap.is((select count(*)::int from u), 0, 'A cannot touch B''s flag');
reset role;
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.is((select accuracy from public.voice_accuracy), null::numeric, 'B: no completed entries -> accuracy NULL (not a fake 100%)');
select tap.is((select count(*)::int from public.voice_entries), 1, 'B sees only own entry');
reset role;

-- DB-level guard: confirmed without a sale is impossible
select tap.throws($$insert into public.voice_entries (shop_id, user_id, transcript, parsed, status, stt_provider) values ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000a1','x','{}','confirmed','t')$$, 'check', 'status confirmed requires a sale');
select tap.throws($$insert into public.voice_entries (shop_id, user_id, transcript, parsed, status, stt_provider, sale_id) values ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000a1','x','{}','draft','t','70000000-0000-0000-0000-000000000001')$$, 'check', 'a draft cannot carry a sale');
select tap.ok((select count(*) from public.voice_entries where status = 'edited' and sale_id is null) = 1, 'an edited entry may have no Supabase sale');
-- Nothing in this file touched sales except the 4 real ones we created
select tap.is((select count(*)::int from public.sales), 4, 'voice functions never create sales');
rollback;
