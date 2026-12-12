-- Shop A's user cannot read or write Shop B's rows.
begin;
\ir support/fixtures.sql
-- one sale + closing in each shop so there is something to (not) see
select tap.login('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  perform public.create_sale('20000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000b3","qty":1}]');
  perform public.close_day('00000000-0000-0000-0000-0000000000b2', (now() at time zone 'Asia/Phnom_Penh')::date, 300, 0);
end $$;
reset role;

select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((select count(*)::int from public.shops), 1, 'A sees only 1 shop');
select tap.is((select count(*)::int from public.items where shop_id = '00000000-0000-0000-0000-0000000000b2'), 0, 'A cannot read B items');
select tap.is((select count(*)::int from public.sales where shop_id = '00000000-0000-0000-0000-0000000000b2'), 0, 'A cannot read B sales');
select tap.is((select count(*)::int from public.sale_items), 0, 'A cannot read B sale_items');
select tap.is((select count(*)::int from public.stock_movements where shop_id = '00000000-0000-0000-0000-0000000000b2'), 0, 'A cannot read B stock_movements');
select tap.is((select count(*)::int from public.cash_closings), 0, 'A cannot read B cash_closings');
select tap.is((select count(*)::int from public.shop_members where shop_id = '00000000-0000-0000-0000-0000000000b2'), 0, 'A cannot read B members');
select tap.is((select count(*)::int from public.app_users where id = '00000000-0000-0000-0000-0000000000b1'), 0, 'A cannot read B user row');

select tap.throws($$insert into public.items (shop_id, name, price_minor) values ('00000000-0000-0000-0000-0000000000b2', 'Evil', 1)$$,
  'row-level security', 'A cannot insert an item into B');
select tap.throws($$select public.create_sale('20000000-0000-0000-0000-0000000000aa', '00000000-0000-0000-0000-0000000000b2',
  'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000b3","qty":1}]')$$, 'not_a_member', 'A cannot sell in B');
select tap.throws($$select public.void_sale('20000000-0000-0000-0000-00000000000b')$$, 'not_a_member', 'A cannot void B sale');
select tap.throws($$select public.refund_sale('20000000-0000-0000-0000-00000000000b')$$, 'not_a_member', 'A cannot refund B sale');
select tap.throws($$select public.close_day('00000000-0000-0000-0000-0000000000b2', current_date, 0, 0)$$, 'not_a_member', 'A cannot close B day');
select tap.is((select count(*)::int from public.daily_summary('00000000-0000-0000-0000-0000000000b2', (now() at time zone 'Asia/Phnom_Penh')::date)
               where sales_count > 0), 0, 'A gets no numbers from B via daily_summary');
select tap.is((select coalesce(sum(expected_minor), 0)::int from public.expected_cash('00000000-0000-0000-0000-0000000000b2', (now() at time zone 'Asia/Phnom_Penh')::date)), 0,
  'A gets no numbers from B via expected_cash');

with u as (update public.items set name = 'hacked' where shop_id = '00000000-0000-0000-0000-0000000000b2' returning 1)
  select tap.is((select count(*)::int from u), 0, 'A UPDATE on B items touches 0 rows');
-- A can still use their own shop
select tap.is((select count(*)::int from public.items), 2, 'A still sees own 2 items');
with u as (update public.items set name = 'Green Tea' where id = '00000000-0000-0000-0000-0000000000a3' returning 1)
  select tap.is((select count(*)::int from u), 1, 'A can update own item');
-- moving an item to another shop is blocked (shop_id is not an updatable column since migration 0011)
select tap.throws($$update public.items set shop_id = '00000000-0000-0000-0000-0000000000b2' where id = '00000000-0000-0000-0000-0000000000a3'$$,
  'permission denied', 'A cannot move an item into B');

-- direct writes to ledger tables / plan fields are not allowed at all
select tap.throws($$insert into public.sales (id, shop_id, currency, exchange_rate, total_minor) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2', 'USD', 4000, 1)$$,
  'permission denied', 'no direct INSERT on sales');
select tap.throws($$delete from public.sales$$, 'permission denied', 'no DELETE on sales');
select tap.throws($$update public.sales set total_minor = 0$$, 'permission denied', 'no UPDATE on sales');
select tap.throws($$update public.stock_movements set delta = 99$$, 'permission denied', 'no UPDATE on stock_movements');
select tap.throws($$update public.shops set plan = 'pro' where id = '00000000-0000-0000-0000-0000000000a2'$$,
  'permission denied', 'user cannot grant themselves a plan');
select tap.throws($$insert into public.shop_members (shop_id, user_id) values ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1')$$,
  'permission denied', 'user cannot add themselves to B');
select tap.throws($$select public.create_shop('00000000-0000-0000-0000-0000000000a1', 'x')$$,
  'permission denied', 'create_shop is not callable by users');
select tap.throws($$select public.telegram_login(1, 'x', 'x', 'en', gen_random_uuid())$$,
  'permission denied', 'telegram_login is not callable by users');
reset role;

-- anon sees nothing
set local role anon;
select tap.throws($$select count(*) from public.sales$$, 'permission denied', 'anon cannot read sales');
select tap.throws($$select public.create_sale(gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2', 'USD', 1, 'cash', '[]')$$,
  'permission denied', 'anon cannot call create_sale');
reset role;
-- no login at all
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.is((select count(*)::int from public.sales), 1, 'B sees own 1 sale');
select tap.is((select count(*)::int from public.sales where shop_id = '00000000-0000-0000-0000-0000000000a2'), 0, 'B cannot see A sales');
reset role;
rollback;
