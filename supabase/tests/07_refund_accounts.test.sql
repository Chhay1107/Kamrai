-- refund_sale, create_shop / join_shop / telegram_login, plan trial, nightly payload.
begin;
\ir support/fixtures.sql

-- ---- refund
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('60000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":4}]');
  perform public.refund_sale('60000000-0000-0000-0000-000000000001', 'defective', true);
end $$;
reset role;
select tap.is((select status from public.sales where id = '60000000-0000-0000-0000-000000000001'), 'refunded', 'status = refunded');
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a3'), 10, 'refund with restock puts stock back');
select tap.is((select delta from public.stock_movements where reason = 'refund'), 4, 'refund movement +4');
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.refund_sale('60000000-0000-0000-0000-000000000001');   -- retry is a no-op
  perform public.create_sale('60000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":2}]');
  perform public.refund_sale('60000000-0000-0000-0000-000000000002', 'spoiled', false);
end $$;
select tap.throws($$select public.void_sale('60000000-0000-0000-0000-000000000001')$$, 'sale_is_refunded', 'cannot void a refunded sale');
reset role;
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a3'), 8, 'refund without restock leaves stock down; double refund added nothing');
select tap.is((select count(*)::int from public.sales), 2, 'refunded sales are still in the table');

-- ---- telegram_login / create_shop / join_shop (service role)
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c1', 'c@test');
set local role service_role;
select tap.is((public.complete_consent(2001, 'Chan', 'chan', 'km-KH', '00000000-0000-0000-0000-0000000000c1')->>'is_new')::boolean, true, 'complete_consent creates a new user (after Agree)');
select tap.ok((select consent_at is not null from public.app_users where telegram_id = 2001), 'consent_at saved');
select tap.is((select language from public.app_users where telegram_id = 2001), 'km', 'km language code -> km');
select tap.is((public.telegram_login(2001, 'Chan N', 'chann', 'en', null)->>'user_id')::uuid, '00000000-0000-0000-0000-0000000000c1'::uuid, 'second login finds the same user (no new id needed)');
select tap.is((select language from public.app_users where telegram_id = 2001), 'km', 'later login does not overwrite the chosen language');
select tap.is((select first_name from public.app_users where telegram_id = 2001), 'Chan N', 'profile name refreshed on login');
select tap.is(public.find_app_user(2001), '00000000-0000-0000-0000-0000000000c1'::uuid, 'find_app_user');
select tap.is(public.find_app_user(999999), null::uuid, 'find_app_user unknown -> null');
select tap.throws($$select public.complete_consent(3001, 'X', null, 'en', null)$$, 'user_id_required', 'new user without an auth id is refused');
select tap.throws($$select public.telegram_login(3001, 'X', null, 'en', gen_random_uuid())$$, 'consent_required', 'telegram_login never creates an account');
select tap.is((select count(*)::int from public.app_users where telegram_id = 3001), 0, 'no app_users row without consent');

select tap.is((select count(*)::int from (select public.create_shop('00000000-0000-0000-0000-0000000000c1', '  Chan Store  ', 4050)) q), 1, 'create_shop works');
select tap.is((select name from public.shops where owner_id = '00000000-0000-0000-0000-0000000000c1'), 'Chan Store', 'shop name trimmed');
select tap.is((select plan from public.shops where owner_id = '00000000-0000-0000-0000-0000000000c1'), 'plus', 'new shop starts on Plus');
select tap.ok((select plan_expires_at between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour'
               from public.shops where owner_id = '00000000-0000-0000-0000-0000000000c1'), 'trial lasts 30 days');
select tap.is((select role from public.shop_members where user_id = '00000000-0000-0000-0000-0000000000c1'), 'owner', 'creator is owner member');
select tap.is(public.effective_plan((select id from public.shops where owner_id = '00000000-0000-0000-0000-0000000000c1')), 'plus', 'effective plan = plus during trial');
update public.shops set plan_expires_at = now() - interval '1 second' where owner_id = '00000000-0000-0000-0000-0000000000c1';
select tap.is(public.effective_plan((select id from public.shops where owner_id = '00000000-0000-0000-0000-0000000000c1')), 'free', 'effective plan = free after the trial');

select tap.is((select (public.join_shop('00000000-0000-0000-0000-0000000000b1', upper((select join_code from public.shops where id = '00000000-0000-0000-0000-0000000000a2')))).name), 'Shop A', 'join_shop by code (case-insensitive)');
select tap.is((select role from public.shop_members where user_id = '00000000-0000-0000-0000-0000000000b1' and shop_id = '00000000-0000-0000-0000-0000000000a2'), 'staff', 'joiner is staff');
select tap.ok((public.join_shop('00000000-0000-0000-0000-0000000000b1', (select join_code from public.shops where id = '00000000-0000-0000-0000-0000000000a2'))).id is not null, 'joining twice is harmless');
select tap.throws($$select public.join_shop('00000000-0000-0000-0000-0000000000b1', 'nope')$$, 'invalid_join_code', 'bad code rejected');
reset role;
-- the new staff member can now see shop A (membership is what RLS keys on)
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.is((select count(*)::int from public.shops), 2, 'B now sees own shop + joined shop A');
reset role;

-- ---- digest payload (replaced nightly_report_payload in 0012): only active shops; OWNER recipients; cash difference
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('60000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]');
  perform public.close_day('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date, 150, 0);
end $$;
reset role;
update public.shops set onboarding_completed_at = now();
set local role service_role;
create temp table p as select public.digest_due(now(), (now() at time zone 'Asia/Phnom_Penh')::date, true) as j;
grant all on p to public;
reset role;
select tap.is((select jsonb_array_length(j) from p), 1, 'payload has only the shop with sales (Shop B and Chan Store skipped)');
select tap.is((select j->0->>'shop_name' from p), 'Shop A', 'payload is for Shop A');
select tap.is((select jsonb_array_length(j->0->'recipients') from p), 1, 'recipients = owner only (joined staff B gets no costs)');
select tap.is((select j->0->'cash_closing'->>'diff_usd_minor' from p), '-50', 'cash difference = counted 150 - expected 200');
select tap.is((select jsonb_array_length(j->0->'summary') from p), 2, 'summary has a USD and a KHR row');
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.throws($$select public.digest_due()$$, 'permission denied', 'users cannot call digest_due');
reset role;
rollback;
