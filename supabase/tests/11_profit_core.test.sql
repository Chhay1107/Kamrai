-- Migration 0011: unknown cost, discount allocation, expenses, restock, cost log, backfill, review, isolation.
-- Golden vectors G1, G2, G3, G4, G5, G6, G7, G10 (IMPLEMENTATION_PLAN.md §6); the read-side halves are in 12_*.
begin;
\ir support/fixtures.sql

-- KHR test items in shop A: Soap 5,000៛ cost 3,000៛ (...c1), Candle 5,000៛ unknown cost (...c2), Rice no stock tracking (...c3)
insert into public.items (id, shop_id, name, currency, price_minor, cost_minor, stock_qty, track_stock) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2', 'Soap', 'KHR', 5000, 3000, 10, true),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a2', 'Candle', 'KHR', 5000, null, 10, true),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000a2', 'Rice', 'KHR', 1000, null, 0, false);

-- ---------------------------------------------------------------- helpers (pure)
select tap.is(public.allocate_discount(array[1000, 1000, 1000]::bigint[], 100), array[34, 33, 33]::bigint[],
  'G7: 100 over 1000/1000/1000 = 34/33/33 (tie -> earlier line)');
select tap.is(public.allocate_discount(array[5000, 5000]::bigint[], 1000), array[500, 500]::bigint[], 'G1 split 500/500');
select tap.is(public.allocate_discount(array[1, 2]::bigint[], 2), array[1, 1]::bigint[], 'largest remainder: 0.67 wins over 1.33 floor');
select tap.is(public.allocate_discount(array[300, 700]::bigint[], 0), array[0, 0]::bigint[], 'zero discount');
select tap.is(public.weighted_average_cost(0, null, 10, 30000), 3000::bigint, 'restock from zero stock: total/qty');
select tap.is(public.weighted_average_cost(10, 3000, 10, 40000), 3500::bigint, 'G5: 10@3000 + 10@4000 = 3500');
select tap.is(public.weighted_average_cost(5, null, 10, 40000), null::bigint, 'G6: unknown old cost with stock stays unknown');
select tap.is(public.weighted_average_cost(-2, 9999, 4, 1000), 250::bigint, 'negative stock: new cost = total/qty');
select tap.is(public.weighted_average_cost(1, 0, 2, 1), 0::bigint, 'half-up rounding: 1/3 -> 0');
select tap.is(public.weighted_average_cost(1, 1, 1, 0), 1::bigint, 'half-up rounding: 0.5 -> 1');

-- ---------------------------------------------------------------- create_sale with discount (G1, G4)
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  -- G1: two Soap at 5,000៛, 1,000៛ discount
  perform public.create_sale('11000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'KHR', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1},{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1}]',
    p_discount_minor => 1000);
  -- G4: one Soap, 2,500៛ discount
  perform public.create_sale('11000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2',
    'KHR', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1}]', p_discount_minor => 2500);
  -- unknown cost: Candle, plus a custom line without cost
  perform public.create_sale('11000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2',
    'KHR', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000c2","qty":1},{"name":"Bag","qty":1,"unit_price_minor":500}]');
end $$;
reset role;

select tap.is((select total_minor from public.sales where id = '11000000-0000-0000-0000-000000000001'), 9000::bigint, 'G1 total = 10000 - 1000');
select tap.is((select sum(line_net_minor)::bigint from public.sale_items where sale_id = '11000000-0000-0000-0000-000000000001'),
  9000::bigint, 'Σ line_net = sales.total_minor');
select tap.is((select array_agg(discount_minor order by discount_minor) from public.sale_items where sale_id = '11000000-0000-0000-0000-000000000001'),
  array[500, 500]::bigint[], 'G1 discount allocated 500/500');
select tap.is((select sum(line_cost_minor)::bigint from public.sale_items where sale_id = '11000000-0000-0000-0000-000000000001'),
  6000::bigint, 'G1 cost = 2 x 3000');
select tap.is((select line_cost_minor - line_net_minor from public.sale_items where sale_id = '11000000-0000-0000-0000-000000000002'),
  500::bigint, 'G4: 3000 cost - 2500 net = 500 loss');
select tap.is((select count(*)::int from public.sale_items where sale_id = '11000000-0000-0000-0000-000000000003' and unit_cost_minor is null),
  2, 'unknown item cost and omitted custom cost stay NULL (never 0)');
select tap.is((select count(*)::int from public.sale_items where sale_id = '11000000-0000-0000-0000-000000000003' and line_cost_minor is null),
  2, 'line_cost_minor is NULL for unknown cost');

select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.throws($$select public.create_sale('11000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000a2',
  'KHR', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1}]', p_discount_minor => 5001)$$,
  'discount_exceeds_total', 'discount above the total rejected');
select tap.throws($$select public.create_sale('11000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000a2',
  'KHR', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1}]', p_discount_minor => -1)$$,
  'discount_exceeds_total', 'negative discount rejected');
select tap.throws($$select public.create_sale('11000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000a2',
  'KHR', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":100001}]')$$, 'bad_qty', 'qty cap');
-- retry of G1 with a different discount returns the original sale unchanged
select tap.is((select total_minor from public.create_sale('11000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
  'KHR', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":5}]', p_discount_minor => 0)), 9000::bigint,
  'retry is idempotent (original total)');
reset role;
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000c1'), 7, 'Soap stock 10 - 3 sold');

-- cash payment is checked against the NET total
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((select total_minor from public.create_sale('11000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a2',
  'KHR', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1}]', 'KHR', 4000, p_discount_minor => 1000)),
  4000::bigint, 'cash 4000 accepted for a 5000 - 1000 sale');
reset role;

-- G3: same-day void restores stock exactly once
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.void_sale('11000000-0000-0000-0000-000000000004');
  perform public.void_sale('11000000-0000-0000-0000-000000000004');
end $$;
reset role;
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000c1'), 7, 'G3: void + retry restores once');

-- stock may go negative (an offline sale already happened)
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('11000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000a2',
    'KHR', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000c2","qty":12}]');
end $$;
reset role;
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000c2'), -3, 'oversell accepted; stock -3');

-- ---------------------------------------------------------------- sale lines are history
select tap.throws($$update public.sale_items set qty = 9 where sale_id = '11000000-0000-0000-0000-000000000001'$$,
  'immutable', 'sale line qty cannot change (even for the table owner)');
select tap.throws($$update public.sale_items set unit_cost_minor = 1 where sale_id = '11000000-0000-0000-0000-000000000001'$$,
  'immutable', 'a known line cost cannot be overwritten');

-- ---------------------------------------------------------------- restock (G5, G6)
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((select (public.restock_item('12000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c3', 10, 30000) ->> 'cost_minor')::bigint),
  3000::bigint, 'untracked item: restock 10 for 30000 -> cost 3000');
select tap.is((select (public.restock_item('12000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000c3', 10, 40000) ->> 'cost_minor')::bigint),
  3500::bigint, 'G5: then 10 for 40000 -> 3500');
select tap.is((select (public.restock_item('12000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000c3', 10, 40000) ->> 'stock_qty')::int),
  20, 'restock retry is idempotent (stock 20, not 30)');
select tap.throws($$select public.restock_item('12000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000c1', 1, 1)$$,
  'id_conflict', 'same purchase id for another item rejected');
select tap.throws($$select public.restock_item('12000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000c3', 0, 1)$$,
  'bad_qty', 'restock qty must be positive');
reset role;
select tap.is((select track_stock from public.items where id = '00000000-0000-0000-0000-0000000000c3'), true, 'restock starts tracking stock');
select tap.is((select count(*)::int from public.stock_movements where item_id = '00000000-0000-0000-0000-0000000000c3' and reason = 'purchase'),
  2, 'two purchase stock movements');
select tap.is((select array_agg(source order by id) from public.item_cost_log where item_id = '00000000-0000-0000-0000-0000000000c3'),
  array['restock', 'restock'], 'restock cost changes logged as restock');
select tap.is((select count(*)::int from public.expenses), 0, 'restock is never an operating expense');

-- G6: Candle cost unknown, stock -3 -> restock uses total/qty; with positive stock and unknown cost it stays unknown
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin perform public.adjust_stock('00000000-0000-0000-0000-0000000000c2', 5); end $$;
select tap.is((select (public.restock_item('12000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000c2', 10, 40000) ->> 'cost_minor')),
  null, 'G6: unknown cost + stock 5 -> cost stays unknown');
reset role;
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000c2'), 15, 'stock 5 + 10');
select tap.is((select reason from public.stock_movements where item_id = '00000000-0000-0000-0000-0000000000c2' order by id desc limit 1 offset 1),
  'adjustment', 'adjust_stock logged as adjustment');

-- ---------------------------------------------------------------- set_item_cost + cost log
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin perform public.set_item_cost('00000000-0000-0000-0000-0000000000c1', 3200, 'supplier price up'); end $$;
reset role;
select tap.is((select (old_cost_minor, new_cost_minor, source, reason)::text from public.item_cost_log
  where item_id = '00000000-0000-0000-0000-0000000000c1' order by id desc limit 1), '(3000,3200,manual,"supplier price up")',
  'manual cost change logged with old/new/reason');
select tap.is((select unit_cost_minor from public.sale_items where sale_id = '11000000-0000-0000-0000-000000000002'), 3000::bigint,
  'past sale keeps its cost snapshot');
select tap.is((select source from public.item_cost_log where item_id = '00000000-0000-0000-0000-0000000000c1' order by id limit 1),
  'setup', 'item created with a cost is logged as setup');

-- ---------------------------------------------------------------- backfill (G2 repair)
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((select (public.backfill_sale_costs('00000000-0000-0000-0000-0000000000c2', 2000,
  array(select id from public.sale_items where item_id = '00000000-0000-0000-0000-0000000000c2')) ->> 'updated')::int),
  2, 'backfill fills the 2 unknown Candle lines');
select tap.is((select (public.backfill_sale_costs('00000000-0000-0000-0000-0000000000c2', 9999,
  array(select id from public.sale_items where item_id = '00000000-0000-0000-0000-0000000000c2')) ->> 'updated')::int),
  0, 'a second backfill never overwrites a known cost');
select tap.is((select (public.backfill_sale_costs('00000000-0000-0000-0000-0000000000c1', 1,
  array(select id from public.sale_items where name = 'Bag')) ->> 'updated')::int),
  0, 'backfill only touches lines of the given item');
reset role;
select tap.is((select array_agg(distinct unit_cost_minor) from public.sale_items where item_id = '00000000-0000-0000-0000-0000000000c2'),
  array[2000]::bigint[], 'Candle lines now cost 2000');
select tap.is((select (source, sale_item_count)::text from public.item_cost_log where source = 'backfill'), '(backfill,2)', 'backfill logged with count');

-- ---------------------------------------------------------------- expenses (G10 storage half)
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((select (amount_minor, category, expense_date = public.pp_today())::text from public.add_expense(
  '13000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 1000, 'KHR', 'electricity')),
  '(1000,electricity,t)', 'expense saved; date defaults to Phnom Penh today');
select tap.is((select amount_minor from public.add_expense(
  '13000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 7777, 'KHR', 'rent')), 1000::bigint,
  'expense retry is idempotent');
select tap.is((select category from public.add_expense(
  '13000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2', 50000, 'KHR', 'owner_withdrawal')),
  'owner_withdrawal', 'owner withdrawal is a separate category');
select tap.throws($$select public.add_expense(gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2', 0, 'KHR', 'rent')$$,
  'bad_amount', 'zero expense rejected');
select tap.throws($$select public.add_expense(gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2', 10, 'KHR', 'food')$$,
  'bad_category', 'unknown category rejected');
select tap.throws($$select public.add_expense(gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2', 10, 'KHR', 'rent', public.pp_today() + 1)$$,
  'future_date', 'future expense date rejected');
select tap.is((select voided_at is not null from public.void_expense('13000000-0000-0000-0000-000000000002')), true, 'expense voided');
select tap.throws($$delete from public.expenses$$, 'permission denied', 'expenses cannot be deleted by users');
reset role;

-- ---------------------------------------------------------------- review / dismiss / digest
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((select no_missing_expenses from public.confirm_day('00000000-0000-0000-0000-0000000000a2', public.pp_today(), true)),
  true, 'day confirmed');
select tap.is((select no_missing_expenses from public.confirm_day('00000000-0000-0000-0000-0000000000a2', public.pp_today(), false)),
  false, 're-confirm updates the review');
select tap.throws($$select public.confirm_day('00000000-0000-0000-0000-0000000000a2', public.pp_today() + 1, true)$$,
  'future_date', 'cannot confirm a future day');
select tap.throws($$select public.dismiss_action('00000000-0000-0000-0000-0000000000a2', 'missing_cost', 'x')$$,
  'not_dismissable', 'missing_cost cannot be dismissed');
do $$ begin perform public.dismiss_action('00000000-0000-0000-0000-0000000000a2', 'loss_sales', '00000000-0000-0000-0000-0000000000c1'); end $$;
do $$ begin perform public.set_digest('00000000-0000-0000-0000-0000000000a2', false); end $$;
reset role;
select tap.is((select dismissed_until > now() + interval '6 days' from public.action_dismissals), true, 'dismissed for 7 days');
select tap.is((select digest_enabled from public.shops where id = '00000000-0000-0000-0000-0000000000a2'), false, 'digest muted');

-- ---------------------------------------------------------------- onboarding items: cost + opening stock
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.is(public.save_onboarding_items('00000000-0000-0000-0000-0000000000b2', '[
  {"id":"00000000-0000-0000-0000-0000000000d1","name":"Water","price_minor":1000,"cost_minor":600,"stock_qty":24},
  {"id":"00000000-0000-0000-0000-0000000000d2","name":"Ice","price_minor":500},
  {"id":"00000000-0000-0000-0000-0000000000d3","name":"Cola","price_minor":2000,"cost_minor":null}]'::jsonb), 3, 'onboarding saves 3 items');
reset role;
select tap.is((select (cost_minor, stock_qty, track_stock)::text from public.items where id = '00000000-0000-0000-0000-0000000000d1'),
  '(600,24,t)', 'cost and opening stock saved; stock tracked');
select tap.is((select (cost_minor is null, track_stock)::text from public.items where id = '00000000-0000-0000-0000-0000000000d2'),
  '(t,f)', 'omitted cost = unknown; no stock = untracked');
select tap.is((select source from public.item_cost_log where item_id = '00000000-0000-0000-0000-0000000000d1'), 'setup', 'onboarding cost logged as setup');

-- ---------------------------------------------------------------- isolation
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.is((select count(*)::int from public.expenses), 0, 'B sees no A expenses');
select tap.is((select count(*)::int from public.stock_purchases), 0, 'B sees no A purchases');
select tap.is((select count(*)::int from public.item_cost_log where shop_id = '00000000-0000-0000-0000-0000000000a2'), 0, 'B sees no A cost log');
select tap.is((select count(*)::int from public.day_reviews), 0, 'B sees no A reviews');
select tap.is((select count(*)::int from public.action_dismissals), 0, 'B sees no A dismissals');
select tap.throws($$select count(*) from public.digest_log$$, 'permission denied', 'digest_log is service-role only');
select tap.throws($$select public.add_expense(gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2', 10, 'KHR', 'rent')$$,
  'not_a_member', 'B cannot add an expense to A');
select tap.throws($$select public.add_expense('13000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2', 10, 'KHR', 'rent')$$,
  'id_conflict', 'reusing A''s expense id in B is a conflict, not a read');
select tap.throws($$select public.void_expense('13000000-0000-0000-0000-000000000001')$$, 'not_a_member', 'B cannot void A''s expense');
select tap.throws($$select public.restock_item(gen_random_uuid(), '00000000-0000-0000-0000-0000000000c1', 1, 1)$$, 'not_a_member', 'B cannot restock A''s item');
select tap.throws($$select public.set_item_cost('00000000-0000-0000-0000-0000000000c1', 1)$$, 'not_a_member', 'B cannot set A''s cost');
select tap.throws($$select public.adjust_stock('00000000-0000-0000-0000-0000000000c1', 1)$$, 'not_a_member', 'B cannot adjust A''s stock');
select tap.throws($$select public.backfill_sale_costs('00000000-0000-0000-0000-0000000000c1', 1, array[gen_random_uuid()])$$,
  'not_the_owner', 'B cannot backfill A''s costs');
select tap.throws($$select public.confirm_day('00000000-0000-0000-0000-0000000000a2', public.pp_today(), true)$$, 'not_a_member', 'B cannot review A''s day');
select tap.throws($$select public.set_digest('00000000-0000-0000-0000-0000000000a2', true)$$, 'not_the_owner', 'B cannot change A''s digest');
reset role;

-- staff (non-owner member) cannot backfill or change the digest
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'staff@test');
insert into public.app_users (id, telegram_id, first_name) values ('00000000-0000-0000-0000-0000000000e1', 1003, 'Staff');
insert into public.shop_members (shop_id, user_id, role) values ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000e1', 'staff');
select tap.login('00000000-0000-0000-0000-0000000000e1');
select tap.throws($$select public.backfill_sale_costs('00000000-0000-0000-0000-0000000000c1', 1, array[gen_random_uuid()])$$,
  'not_the_owner', 'staff cannot backfill');
select tap.throws($$select public.set_digest('00000000-0000-0000-0000-0000000000a2', true)$$, 'not_the_owner', 'staff cannot change the digest');

-- anon has no access to the new functions
reset role;
set local role anon;
select tap.throws($$select public.add_expense(gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2', 10, 'KHR', 'rent')$$,
  'permission denied', 'anon cannot call add_expense');
reset role;

rollback;
