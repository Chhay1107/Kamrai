-- Selling an item lowers stock and creates a stock_movement.
begin;
\ir support/fixtures.sql

select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":3}]');
end $$;
reset role;

select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a3'), 7,
  'stock 10 - 3 sold = 7');
select tap.is((select count(*)::int from public.stock_movements
               where item_id = '00000000-0000-0000-0000-0000000000a3' and reason = 'sale'), 1,
  'one sale stock_movement written');
select tap.is((select delta from public.stock_movements
               where item_id = '00000000-0000-0000-0000-0000000000a3' and reason = 'sale'), -3,
  'movement delta is -3');
select tap.is((select sale_id from public.stock_movements
               where item_id = '00000000-0000-0000-0000-0000000000a3' and reason = 'sale'),
  '10000000-0000-0000-0000-000000000001'::uuid, 'movement is linked to the sale');
select tap.is((select total_minor from public.sales where id = '10000000-0000-0000-0000-000000000001'), 600::bigint,
  'total = 3 x $2.00 = 600 cents');
select tap.is((select exchange_rate from public.sales where id = '10000000-0000-0000-0000-000000000001'), 4000,
  'exchange rate saved on the sale (shop default 4000)');
select tap.is((select unit_cost_minor from public.sale_items where sale_id = '10000000-0000-0000-0000-000000000001'), 50::bigint,
  'unit cost snapshot saved (50 cents)');
select tap.is((select sum(delta)::int from public.stock_movements where item_id = '00000000-0000-0000-0000-0000000000a3'),
  10 - 3, 'movement ledger (initial 10, sale -3) sums to current stock');

-- KHR-priced item sold in USD at the saved rate: 4000 riel at 4000 riel/USD = $1.00 = 100 cents
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2',
    'USD', 4000, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000a4","qty":2}]');
end $$;
reset role;
select tap.is((select total_minor from public.sales where id = '10000000-0000-0000-0000-000000000002'), 200::bigint,
  'KHR item converted to USD at the sale rate (2 x 100 cents)');
select tap.is((select unit_cost_minor from public.sale_items where sale_id = '10000000-0000-0000-0000-000000000002'), 25::bigint,
  'KHR cost 1000 converted to 25 cents');

-- Items that do not track stock do not move it.
update public.items set track_stock = false where id = '00000000-0000-0000-0000-0000000000a4';
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2',
    'KHR', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000a4","qty":1}]');
end $$;
reset role;
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a4'), 18,
  'untracked item stock unchanged by later sale (20 - 2 earlier sale = 18)');

-- Validation
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.throws($$select public.create_sale('10000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000a2',
  'USD', null, 'cash', '[]')$$, 'empty_sale', 'empty sale rejected');
select tap.throws($$select public.create_sale('10000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000a2',
  'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', 'USD', 100)$$,
  'insufficient_payment', 'cash tendered below total rejected');
reset role;
-- A stock correction (adjust_stock; direct UPDATE of stock_qty is not granted since 0011) is recorded in the ledger.
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.throws($$update public.items set stock_qty = 99 where id = '00000000-0000-0000-0000-0000000000a3'$$,
  'permission denied', 'direct stock UPDATE is not allowed');
select tap.throws($$update public.items set cost_minor = 1 where id = '00000000-0000-0000-0000-0000000000a3'$$,
  'permission denied', 'direct cost UPDATE is not allowed');
do $$ begin perform public.adjust_stock('00000000-0000-0000-0000-0000000000a3', 20); end $$;
reset role;
select tap.is((select delta from public.stock_movements where item_id = '00000000-0000-0000-0000-0000000000a3' and reason = 'adjustment'), 13,
  'manual stock edit 7 -> 20 logged as adjustment +13');
select tap.is((select sum(delta)::int from public.stock_movements where item_id = '00000000-0000-0000-0000-0000000000a3'),
  (select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a3'), 'ledger always sums to current stock');
select tap.is((select delta from public.stock_movements where item_id = '00000000-0000-0000-0000-0000000000a3' and reason = 'initial'), 10, 'item created with stock 10 logged as initial');

rollback;
