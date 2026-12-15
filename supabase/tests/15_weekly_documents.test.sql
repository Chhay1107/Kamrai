begin;
\ir support/fixtures.sql
select tap.login('00000000-0000-0000-0000-0000000000a1');
-- sales today, six days ago (inside the week) and eight days ago (outside it); offline sales keep their time
select public.create_sale('15000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-0000000000a2','USD',4000,'cash',
 '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', p_created_at => now() - interval '6 days');
select public.create_sale('15000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-0000000000a2','USD',4000,'cash',
 '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]');
select public.create_sale('15000000-0000-0000-0000-000000000103','00000000-0000-0000-0000-0000000000a2','USD',4000,'cash',
 '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', p_created_at => now() - interval '8 days');
create temp table w as select public.owner_document('00000000-0000-0000-0000-0000000000a2','weekly') j;
select tap.is((select j->>'from' from w), (public.pp_today() - 6)::text, 'W1 weekly covers the 7 days ending today');
select tap.is((select jsonb_array_length(j->'sales') from w), 2, 'W1 weekly lists the sales inside the week only');
select tap.is((select (jsonb_path_query_first(j, '$.summary[*] ? (@.currency == "USD")')->>'sales_count')::int from w), 2, 'W1 weekly totals come from profit_summary for the week');
select tap.is((select j->>'recipient_telegram_id' from w), '1001', 'W1 report goes to the signed-in owner''s own chat');
select tap.is((select jsonb_array_length(public.owner_document('00000000-0000-0000-0000-0000000000a2','daily')->'sales')), 1, 'W1 daily still covers one day');
select tap.is((select public.owner_document('00000000-0000-0000-0000-0000000000a2','daily')->>'from'), public.pp_today()::text, 'W1 daily from = date');
select tap.throws($q$select public.owner_document('00000000-0000-0000-0000-0000000000a2','monthly')$q$, 'bad_input', 'W1 unknown report kind rejected');
select tap.throws($q$select public.digest_owner_ids('00000000-0000-0000-0000-0000000000a2')$q$, 'permission denied', 'W1 owners cannot list owner ids');
reset role;
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.throws($q$select public.owner_document('00000000-0000-0000-0000-0000000000a2','weekly')$q$, 'not_the_owner', 'W1 other owner cannot export the weekly report');
reset role;
insert into public.shop_members(shop_id,user_id,role) values ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000b1','staff');
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.throws($q$select public.owner_document('00000000-0000-0000-0000-0000000000a2','weekly')$q$, 'not_the_owner', 'W1 staff cannot export the weekly report');
reset role;
set local role service_role;
select tap.is(public.digest_owner_ids('00000000-0000-0000-0000-0000000000a2'), '["00000000-0000-0000-0000-0000000000a1"]'::jsonb, 'W1 nightly job sees owners only, not staff');
reset role;
rollback;
