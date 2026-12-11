-- Admin functions: only listed admins can call them; no table access; the one write is audited.
begin;
\ir support/fixtures.sql

-- A is an admin, B is not
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.sales (id, shop_id, created_by, currency, exchange_rate, total_minor, payment_method)
  values ('70000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'USD', 4000, 500, 'khqr'),
         ('70000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'KHR', 4100, 8000, 'khqr');
insert into public.voice_entries (shop_id, user_id, transcript, parsed, status, stt_provider, was_corrected, sale_id)
  values ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'two tea', '{"unmatched":["foo"]}', 'confirmed', 'elevenlabs', false, '70000000-0000-0000-0000-000000000001'),
         ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'coffee', '{}', 'edited', 'whisper', true, null);

set local role authenticated;
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.throws($$select * from public.admin_shops()$$, 'not_admin', 'non-admin cannot list shops');
select tap.throws($$select public.admin_set_voice_enabled('00000000-0000-0000-0000-0000000000b2', true)$$, 'not_admin', 'non-admin (even the shop owner) cannot use the admin switch');
select tap.throws($$select * from public.admin_voice_entries()$$, 'not_admin', 'non-admin cannot read all voice entries');
select tap.throws($$select * from public.admin_audit_log()$$, 'not_admin', 'non-admin cannot read the audit log');
select tap.is(public.is_admin(), false, 'is_admin false for B');
select tap.throws($$select * from public.admin_users$$, 'permission denied', 'admin_users is not readable by users');
select tap.throws($$select * from public.admin_audit$$, 'permission denied', 'admin_audit is not readable by users');

select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is(public.is_admin(), true, 'is_admin true for A');
select tap.is((select count(*)::int from public.admin_shops()), 2, 'admin sees every shop, not only their own');
select tap.is((select usd_minor_30d from public.admin_shops() where name = 'Shop A'), 500::bigint, 'USD total kept separate');
select tap.is((select khr_minor_30d from public.admin_shops() where name = 'Shop B'), 8000::bigint, 'KHR total kept separate');
select tap.is((select usd_minor_30d from public.admin_shops() where name = 'Shop B'), 0::bigint, 'no USD sales -> 0');
select tap.is((select voice_accuracy from public.admin_shops() where name = 'Shop A'), 1.0000::numeric, 'A voice accuracy 1/1');
select tap.is((select voice_accuracy from public.admin_shops() where name = 'Shop B'), 0.0000::numeric, 'B voice accuracy 0/1 (edited and corrected)');
select tap.is((select count(*)::int from public.admin_voice_entries()), 2, 'admin sees entries of all shops');
select tap.is((select count(*)::int from public.admin_voice_entries('00000000-0000-0000-0000-0000000000a2')), 1, 'filter by shop');
select tap.is((select unmatched from public.admin_voice_entries('00000000-0000-0000-0000-0000000000a2')), '["foo"]'::jsonb, 'unmatched words shown');

select tap.is(public.admin_set_voice_enabled('00000000-0000-0000-0000-0000000000b2', true), true, 'admin switches voice on for another shop');
select tap.is((select voice_enabled from public.admin_shops() where name = 'Shop B'), true, 'change visible');
select tap.throws($$select public.admin_set_voice_enabled('99999999-0000-0000-0000-000000000000', true)$$, 'shop_not_found', 'unknown shop');
select tap.is((select detail from public.admin_audit_log() limit 1), '{"from": false, "to": true}'::jsonb, 'change recorded in the audit log');
select tap.is((select count(*)::int from public.admin_audit_log()), 1, 'failed attempt left no audit row');

-- no anonymous access
reset role;
set local role anon;
select tap.throws($$select * from public.admin_shops()$$, 'permission denied', 'anon cannot call admin functions');
reset role;

-- sales untouched
select tap.is((select count(*)::int from public.sales), 2, 'admin functions never create or change sales');
rollback;
