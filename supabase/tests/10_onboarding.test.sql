-- Onboarding: nothing before consent, idempotent shop creation, isolation, invites, events, trial.
begin;
\ir support/fixtures.sql
-- fixtures create A and B WITHOUT consent. C does not exist yet.
create temp table ids (k text, v text);
grant all on ids to public;

-- ---- 1. nothing is created before consent
select tap.is((select count(*)::int from public.app_users where telegram_id = 5001), 0, 'no app_users row for an unknown telegram user');
set local role authenticated;
select tap.login('00000000-0000-0000-0000-0000000000a1');                           -- A exists but has not consented
select tap.throws($$select public.create_shop('X', 'general', 'USD', 'en')$$, 'consent_required', 'cannot create a shop before consent');
select tap.throws($$select public.save_onboarding_progress('shop')$$, 'consent_required', 'cannot save progress before consent');
select tap.throws($$select public.log_events('[]'::jsonb)$$, 'consent_required', 'cannot log events before consent');
select tap.throws($$insert into public.shops (name, owner_id) values ('Evil','00000000-0000-0000-0000-0000000000a1')$$, 'permission denied', 'no direct shop insert');
select tap.throws($$insert into public.shop_members (shop_id, user_id) values ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000a1')$$, 'permission denied', 'no direct member insert');
select tap.throws($$select * from public.events$$, 'permission denied', 'events not readable by users');
select tap.throws($$select * from public.onboarding_progress$$, 'permission denied', 'progress only via functions');
select tap.throws($$select * from public.staff_invites$$, 'permission denied', 'invites not readable by users');
reset role;

-- complete_consent: creates once, idempotent
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c1', 'c@test');
set local role service_role;
select tap.is((public.complete_consent(5001, 'Dara', 'dara', 'km-KH', '00000000-0000-0000-0000-0000000000c1')->>'is_new')::boolean, true, 'consent creates the user');
select tap.ok((select consent_at is not null from public.app_users where telegram_id = 5001), 'consent_at saved');
insert into ids select 'consent1', consent_at::text from public.app_users where telegram_id = 5001;
select tap.is((public.complete_consent(5001, 'Dara', 'dara', 'km-KH', '00000000-0000-0000-0000-0000000000c1')->>'is_new')::boolean, false, 'second Agree is not a new user');
select tap.is((select count(*)::int from public.app_users where telegram_id = 5001), 1, 'still one user');
select tap.is((select consent_at::text from public.app_users where telegram_id = 5001), (select v from ids where k = 'consent1'), 'consent_at is not overwritten');
select public.log_anonymous_event('consent_declined');
select tap.throws($$select public.log_anonymous_event('items_added')$$, 'bad_event', 'anonymous log accepts only consent_declined');
reset role;
select tap.is((select count(*)::int from public.events where name = 'consent_declined' and user_id is null and shop_id is null and props = '{}'), 1, 'declined: one anonymous event, nothing identifying');
select tap.throws($$set local role anon; select public.complete_consent(1,'x',null,'en',gen_random_uuid())$$, 'permission denied', 'anon cannot call complete_consent');
reset role;

-- ---- 2. progress, shop creation (double submit = one shop)
set local role authenticated;
select tap.login('00000000-0000-0000-0000-0000000000c1');
select tap.is(public.get_onboarding_progress()->>'consented', 'true', 'progress says consented');
select tap.is(public.get_onboarding_progress()->>'step', null, 'no step yet');
select public.save_onboarding_progress('shop', '{"draft":{"name":"Da"}}'::jsonb);
select tap.is(public.get_onboarding_progress()->>'step', 'shop', 'step saved');
select tap.is(public.get_onboarding_progress()->'data'->'draft'->>'name', 'Da', 'data saved');
select public.save_onboarding_progress('items');                                    -- no data arg keeps the old data
select tap.is(public.get_onboarding_progress()->'data'->'draft'->>'name', 'Da', 'data kept when only the step changes');
select tap.throws($$select public.save_onboarding_progress('nonsense')$$, 'check', 'bad step rejected');
insert into ids select 'shop1', public.create_shop('  Dara Mart ', 'drinks_food', 'USD', 'km')::text;
insert into ids select 'shop2', public.create_shop('Dara Mart 2', 'general', 'KHR', 'en')::text;
select tap.is((select v from ids where k = 'shop2'), (select v from ids where k = 'shop1'), 'double submit returns the same shop');
reset role;
select tap.is((select count(*)::int from public.shops where owner_id = '00000000-0000-0000-0000-0000000000c1'), 1, 'one shop only');
select tap.is((select count(*)::int from public.shop_members where user_id = '00000000-0000-0000-0000-0000000000c1' and role = 'owner'), 1, 'one owner membership');
select tap.is((select name || '/' || shop_type || '/' || base_currency || '/' || language from public.shops where owner_id = '00000000-0000-0000-0000-0000000000c1'), 'Dara Mart 2/general/KHR/en', 'retry updates the not-yet-finished shop');
select tap.is((select plan from public.shops where owner_id = '00000000-0000-0000-0000-0000000000c1'), 'free', 'no Plus trial until onboarding finishes');
set local role authenticated; select tap.login('00000000-0000-0000-0000-0000000000c1');
select public.create_shop('Dara Mart', 'drinks_food', 'USD', 'km');
select tap.throws($$select public.create_shop('', 'general', 'USD', 'km')$$, 'bad_shop_name', 'empty name rejected');
select tap.throws($$select public.create_shop('x', 'tools', 'USD', 'km')$$, 'bad_shop_type', 'unknown type rejected');
select tap.throws($$select public.create_shop('x', 'general', 'EUR', 'km')$$, 'bad_currency', 'unknown currency rejected');

-- ---- 3. starter items: min 3, idempotent, replace, integer money, owner only
select tap.throws(format($$select public.save_onboarding_items(%L, '[{"id":"10000000-0000-0000-0000-000000000001","name":"a","price_minor":100}]')$$, (select v from ids where k = 'shop1')), 'min_3_items', 'fewer than 3 items refused');
create temp table items_json (j jsonb); grant all on items_json to public;
insert into items_json values ('[{"id":"10000000-0000-0000-0000-000000000001","name":"Iced tea","price_minor":150},
  {"id":"10000000-0000-0000-0000-000000000002","name":"Coffee","price_minor":250},
  {"id":"10000000-0000-0000-0000-000000000003","name":"Water","price_minor":50}]');
select tap.is(public.save_onboarding_items((select v::uuid from ids where k = 'shop1'), (select j from items_json)), 3, 'three items saved');
select tap.is(public.save_onboarding_items((select v::uuid from ids where k = 'shop1'), (select j from items_json)), 3, 'saving the same list again is a no-op');
select tap.is((select count(*)::int from public.items where shop_id = (select v::uuid from ids where k = 'shop1')), 3, 'still 3 rows after retry');
update items_json set j = '[{"id":"10000000-0000-0000-0000-000000000001","name":"Iced tea!","price_minor":175},
  {"id":"10000000-0000-0000-0000-000000000002","name":"Coffee","price_minor":250},
  {"id":"10000000-0000-0000-0000-000000000004","name":"Juice","price_minor":300},
  {"id":"10000000-0000-0000-0000-000000000005","name":"Soda","price_minor":100}]';
select public.save_onboarding_items((select v::uuid from ids where k = 'shop1'), (select j from items_json));
select tap.is((select count(*)::int from public.items where shop_id = (select v::uuid from ids where k = 'shop1') and active), 4, 'removed item switched off, new ones added');
select tap.is((select price_minor from public.items where id = '10000000-0000-0000-0000-000000000001'), 175::bigint, 'price edited (integer cents)');
select tap.is((select count(*)::int from public.items where id = '10000000-0000-0000-0000-000000000003' and not active), 1, 'dropped item kept but inactive (never deleted)');
select tap.throws(format($$select public.save_onboarding_items(%L, '[{"id":"10000000-0000-0000-0000-000000000001","name":"a","price_minor":-5},{"id":"10000000-0000-0000-0000-000000000002","name":"b","price_minor":1},{"id":"10000000-0000-0000-0000-000000000003","name":"c","price_minor":1}]')$$, (select v from ids where k = 'shop1')), 'bad_item_price', 'negative price refused');
select tap.throws(format($$select public.save_onboarding_items(%L, '[{"id":"10000000-0000-0000-0000-000000000001","name":"a","price_minor":1.5},{"id":"10000000-0000-0000-0000-000000000002","name":"b","price_minor":1},{"id":"10000000-0000-0000-0000-000000000003","name":"c","price_minor":1}]')$$, (select v from ids where k = 'shop1')), 'invalid input syntax', 'fractional minor units refused');
select tap.throws($$select public.save_onboarding_items('00000000-0000-0000-0000-0000000000a2', '[]'::jsonb)$$, 'not_the_owner', 'cannot save items into someone else''s shop');
select tap.throws($$select public.set_report_hour('00000000-0000-0000-0000-0000000000a2', 20)$$, 'not_the_owner', 'cannot set another shop''s report hour');
select public.set_report_hour((select v::uuid from ids where k = 'shop1'), 20);
select tap.throws(format($$select public.set_report_hour(%L, 24)$$, (select v from ids where k = 'shop1')), 'bad_hour', 'hour out of range');
reset role;
select tap.is((select report_hour::int from public.shops where id = (select v::uuid from ids where k = 'shop1')), 20, 'report hour saved');
select tap.is((select currency from public.items where id = '10000000-0000-0000-0000-000000000001'), 'USD', 'items use the shop currency');

-- ---- 4. RLS isolation between shops
update public.app_users set consent_at = now() where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.is((select count(*)::int from public.items where shop_id = (select v::uuid from ids where k = 'shop1')), 0, 'B cannot see the new shop''s items');
select tap.is((select count(*)::int from public.shops where id = (select v::uuid from ids where k = 'shop1')), 0, 'B cannot see the new shop');
select tap.throws(format($$select public.save_onboarding_items(%L, (select j from items_json))$$, (select v from ids where k = 'shop1')), 'not_the_owner', 'B cannot overwrite the new shop''s items');
select tap.is(public.get_onboarding_progress()->>'step', null, 'B has no progress of its own yet (progress is per user)');
select tap.throws($$select public.save_onboarding_items((select id from public.shops where owner_id = '00000000-0000-0000-0000-0000000000b1'),
  '[{"id":"10000000-0000-0000-0000-000000000001","name":"steal","price_minor":1},{"id":"10000000-0000-0000-0000-0000000000f2","name":"b","price_minor":1},{"id":"10000000-0000-0000-0000-0000000000f3","name":"c","price_minor":1}]')$$,
  'item_id_conflict', 'an item id from another shop cannot be hijacked');
reset role;

-- ---- 5. practice sale, trial start
set local role authenticated; select tap.login('00000000-0000-0000-0000-0000000000c1');
select public.create_sale('70000000-0000-0000-0000-0000000000c1', (select v::uuid from ids where k = 'shop1'), 'USD', 4000, 'other',
  '[{"item_id":"10000000-0000-0000-0000-000000000001","qty":2}]'::jsonb, null, null, null, null, null, 'practice');
select tap.is((select total_minor from public.sales where id = '70000000-0000-0000-0000-0000000000c1'), 350::bigint, 'practice sale total from the saved item price (2 x 175)');
insert into ids select 'trial1', (public.complete_onboarding((select v::uuid from ids where k = 'shop1'))->>'trial_ends_at');
select tap.is((public.complete_onboarding((select v::uuid from ids where k = 'shop1'))->>'trial_ends_at'), (select v from ids where k = 'trial1'), 'finishing twice does not extend the trial');
reset role;
select tap.is((select plan from public.shops where id = (select v::uuid from ids where k = 'shop1')), 'plus', 'plan = plus after onboarding');
select tap.ok((select plan_expires_at between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour' from public.shops where id = (select v::uuid from ids where k = 'shop1')), 'trial lasts 30 days from completion');
select tap.is((select status from public.sales where id = '70000000-0000-0000-0000-0000000000c1'), 'voided', 'leftover practice sale voided');
select tap.is((select public.effective_plan((select v::uuid from ids where k = 'shop1'))), 'plus', 'effective plan plus');
select tap.is((select count(*)::int from public.sales where shop_id = (select v::uuid from ids where k = 'shop1') and status = 'completed'), 0, 'no completed (practice) sales remain in the books');
select tap.is((select step from public.onboarding_progress where user_id = '00000000-0000-0000-0000-0000000000c1'), 'done', 'progress = done');

-- ---- 6. staff invites: single use, expiry, consent, owner only
set local role authenticated; select tap.login('00000000-0000-0000-0000-0000000000c1');
select tap.throws($$select public.create_staff_invite('00000000-0000-0000-0000-0000000000a2')$$, 'not_the_owner', 'only the owner can invite');
insert into ids select 'tok1', public.create_staff_invite((select v::uuid from ids where k = 'shop1'))->>'token';
insert into ids select 'tok2', public.create_staff_invite((select v::uuid from ids where k = 'shop1'))->>'token';
reset role;
select tap.is((select count(*)::int from public.staff_invites where token_hash = (select v from ids where k = 'tok1')), 0, 'the token itself is not stored');
select tap.is((select count(*)::int from public.staff_invites), 2, 'two invites stored (hashed)');
select tap.ok((select min(expires_at) between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour' from public.staff_invites), 'valid for 7 days');
update public.app_users set consent_at = null where id = '00000000-0000-0000-0000-0000000000b1';
set local role authenticated; select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.throws(format($$select public.accept_staff_invite(%L)$$, (select v from ids where k = 'tok1')), 'consent_required', 'joining needs consent first');
reset role;
update public.app_users set consent_at = now() where id = '00000000-0000-0000-0000-0000000000b1';
set local role authenticated; select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.is(public.staff_invite_preview((select v from ids where k = 'tok1'))->>'shop_name', 'Dara Mart', 'preview shows the shop name');
select tap.throws($$select public.staff_invite_preview('not-a-token')$$, 'invite_invalid', 'unknown token');
select tap.is(public.accept_staff_invite((select v from ids where k = 'tok1')), (select v::uuid from ids where k = 'shop1'), 'accept returns the shop');
select tap.throws(format($$select public.accept_staff_invite(%L)$$, (select v from ids where k = 'tok1')), 'invite_invalid', 'second use of the same token fails');
reset role;
select tap.is((select role from public.shop_members where user_id = '00000000-0000-0000-0000-0000000000b1' and shop_id = (select v::uuid from ids where k = 'shop1')), 'cashier', 'staff joins as cashier');
set local role authenticated; select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.is((select count(*)::int from public.items where shop_id = (select v::uuid from ids where k = 'shop1') and active), 4, 'cashier can now see the shop''s items');
select tap.throws(format($$select public.create_staff_invite(%L)$$, (select v from ids where k = 'shop1')), 'not_the_owner', 'a cashier cannot invite');
reset role;
update public.staff_invites set expires_at = now() - interval '1 second' where token_hash = encode(sha256(convert_to((select v from ids where k = 'tok2'), 'UTF8')), 'hex');
set local role authenticated; select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.throws(format($$select public.accept_staff_invite(%L)$$, (select v from ids where k = 'tok2')), 'invite_invalid', 'expired token fails');
reset role;

-- ---- 7. events: allow-listed names and keys only
set local role authenticated; select tap.login('00000000-0000-0000-0000-0000000000c1');
select tap.is(public.log_events(jsonb_build_array(
  jsonb_build_object('name', 'items_added', 'props', jsonb_build_object('count', 5, 'customer_name', 'Sok', 'phone', '012345', 'message', repeat('x', 300))),
  jsonb_build_object('name', 'drop_table', 'props', '{}'::jsonb),
  jsonb_build_object('name', 'screen_shown', 'props', jsonb_build_object('step', 'shop'), 'shop_id', (select v from ids where k = 'shop1')),
  jsonb_build_object('name', 'screen_shown', 'props', '{}'::jsonb, 'shop_id', '00000000-0000-0000-0000-0000000000a2'))), 3, 'unknown event name dropped, 3 logged');
reset role;
select tap.is((select props from public.events where name = 'items_added' and user_id = '00000000-0000-0000-0000-0000000000c1'), jsonb_build_object('count', 5, 'message', repeat('x', 120)), 'only allow-listed props kept; text cut to 120 chars; no name/phone');
select tap.is((select count(*)::int from public.events where name = 'screen_shown' and shop_id = '00000000-0000-0000-0000-0000000000a2'), 0, 'cannot attach an event to a shop you are not in');
select tap.is((select count(*)::int from public.events where name = 'screen_shown' and shop_id = (select v::uuid from ids where k = 'shop1')), 1, 'own shop id accepted');
rollback;
