-- daily_summary profit = sales minus the item cost snapshots.
begin;
\ir support/fixtures.sql
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  -- 3 Tea @ $2.00 (cost 50c) = 600, cost 150
  perform public.create_sale('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":3}]');
  -- 2 Tea with a discounted price of $1.50 = 300, cost 100
  perform public.create_sale('40000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":2,"unit_price_minor":150}]');
  -- KHR sale: 5 Noodles @ 4000 (cost 1000) = 20000, cost 5000, plus a custom line 1 x 1500 no cost
  perform public.create_sale('40000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2',
    'KHR', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a4","qty":5},{"name":"Bag","qty":1,"unit_price_minor":1500}]');
  -- a voided sale must not count
  perform public.create_sale('40000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]');
  perform public.void_sale('40000000-0000-0000-0000-000000000004');
end $$;

create temp table s as select * from public.daily_summary('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date);
grant select on s to public;
select tap.is((select sales_count from s where currency = 'USD'), 2::bigint, 'USD: 2 sales (void excluded)');
select tap.is((select gross_minor from s where currency = 'USD'), 900::bigint, 'USD gross = 600 + 300');
select tap.is((select cost_minor from s where currency = 'USD'), 250::bigint, 'USD cost = 150 + 100 (snapshots)');
select tap.is((select profit_minor from s where currency = 'USD'), 650::bigint, 'USD profit = 900 - 250');
select tap.is((select gross_minor from s where currency = 'KHR'), 21500::bigint, 'KHR gross = 20000 + 1500');
select tap.is((select cost_minor from s where currency = 'KHR'), 5000::bigint, 'KHR cost = 5 x 1000');
select tap.is((select profit_minor from s where currency = 'KHR'), 16500::bigint, 'KHR profit = 21500 - 5000');

-- Independent recomputation straight from the tables.
reset role;
select tap.is((select profit_minor from s where currency = 'USD'),
  (select sum(si.line_total_minor - si.line_cost_minor)::bigint from public.sale_items si join public.sales x on x.id = si.sale_id
   where x.currency = 'USD' and x.status = 'completed'), 'USD profit equals sum(line total - line cost snapshot)');

-- Cost snapshots are frozen: changing the item cost later must not change history.
update public.items set cost_minor = 999 where id = '00000000-0000-0000-0000-0000000000a3';
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((select profit_minor from public.daily_summary('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date)
               where currency = 'USD'), 650::bigint, 'profit unchanged after item cost edit');

-- A refund (with restock) of the 600 sale reverses its revenue and cost.
do $$ begin perform public.refund_sale('40000000-0000-0000-0000-000000000001', 'customer returned', true); end $$;
select tap.is((select refunds_minor from public.daily_summary('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date) where currency = 'USD'), 600::bigint, 'refund shows 600');
select tap.is((select profit_minor from public.daily_summary('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date) where currency = 'USD'), 200::bigint,
  'profit after restocked refund = (900-600) - (250-150) = 200');

-- top items / low stock
select tap.is((select name from public.daily_top_items('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date, 3) limit 1), 'Noodles', 'top item is Noodles (5 sold)');
select tap.is((select count(*)::int from public.daily_top_items('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date, 3)), 3, 'top items limited to 3 lines (Noodles, Tea, Bag)');
reset role;
update public.items set stock_qty = 2 where id = '00000000-0000-0000-0000-0000000000a3';
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((select name from public.low_stock_items('00000000-0000-0000-0000-0000000000a2')), 'Tea', 'Tea (2 <= 5) flagged as low stock');
reset role;
rollback;
