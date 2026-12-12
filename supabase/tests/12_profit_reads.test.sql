-- Migration 0012: profit_summary (G1, G2, G9, G10, G11), product_profit, profit_actions, home_overview,
-- shop_bootstrap, list_sales, set_sale_line_cost, digest_due/claim/mark. Same golden numbers as src/lib/profit.test.ts.
begin;
\ir support/fixtures.sql

insert into public.items (id, shop_id, name, currency, price_minor, cost_minor, stock_qty, track_stock) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2', 'Soap', 'KHR', 5000, 3000, 50, true),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a2', 'Candle', 'KHR', 5000, null, 10, true),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000a2', 'Gum', 'KHR', 1000, 1500, 10, true),
  ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000a2', 'Ice', 'KHR', 500, 100, 1, true);
create temp table sum_khr (label text, j jsonb);
grant all on sum_khr to public;

-- ---------------------------------------------------------------- G1 + G10
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('12000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'KHR', null, 'khqr',
    '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1},{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1}]', p_discount_minor => 1000);
  perform public.add_expense('12100000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 1000, 'KHR', 'electricity');
  perform public.add_expense('12100000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2', 50000, 'KHR', 'owner_withdrawal');
  perform public.add_expense('12100000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2', 700, 'KHR', 'rent');
  perform public.void_expense('12100000-0000-0000-0000-000000000003');
end $$;
insert into sum_khr select 'g1', to_jsonb(p) from public.profit_summary('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today()) p where p.currency = 'KHR';
reset role;
select tap.is((select (j->>'net_sales_minor', j->>'known_cost_minor', j->>'gross_profit_minor', j->>'operating_expenses_minor', j->>'estimated_profit_minor')::text
  from sum_khr where label = 'g1'), '(9000,6000,3000,1000,2000)', 'G1: net 9000, cost 6000, gross 3000, opex 1000, estimated 2000');
select tap.is((select (j->>'profit_complete')::boolean from sum_khr where label = 'g1'), true, 'G1 complete');
select tap.is((select (j->>'operating_expenses_minor')::bigint from sum_khr where label = 'g1'), 1000::bigint,
  'G10: owner withdrawal and voided expense excluded from operating expenses');

-- ---------------------------------------------------------------- G2: one unknown cost -> incomplete
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('12000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2', 'KHR', null, 'khqr',
    '[{"item_id":"00000000-0000-0000-0000-0000000000c2","qty":1}]');
end $$;
insert into sum_khr select 'g2', to_jsonb(p) from public.profit_summary('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today()) p where p.currency = 'KHR';
reset role;
select tap.is((select (j->>'profit_complete', j->>'unknown_cost_lines', j->>'unknown_cost_net_minor', j->>'known_contribution_minor')::text
  from sum_khr where label = 'g2'), '(false,1,5000,3000)', 'G2: incomplete, 1 unknown line, 5000 unknown net, known contribution 3000');
select tap.is((select (j->'estimated_profit_minor', j->'gross_profit_minor')::text from sum_khr where label = 'g2'), '(null,null)',
  'G2: estimated and gross profit are NULL, never a number');

-- ---------------------------------------------------------------- G9: refund today of a sale made 2 days ago (restocked)
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('12000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2', 'KHR', null, 'khqr',
    '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1}]', p_created_at => now() - interval '2 days');
  perform public.refund_sale('12000000-0000-0000-0000-000000000003', 'returned', true);
end $$;
insert into sum_khr select 'g9_day1', to_jsonb(p) from public.profit_summary('00000000-0000-0000-0000-0000000000a2', public.pp_today() - 2, public.pp_today() - 2) p where p.currency = 'KHR';
insert into sum_khr select 'g9_today', to_jsonb(p) from public.profit_summary('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today()) p where p.currency = 'KHR';
reset role;
select tap.is((select (j->>'net_sales_minor', j->>'refunds_minor', j->>'known_cost_minor', j->>'estimated_profit_minor')::text
  from sum_khr where label = 'g9_day1'), '(5000,0,3000,2000)', 'G9: sale day unchanged by the later refund');
select tap.is((select (j->>'refunds_minor', j->>'known_cost_minor')::text from sum_khr where label = 'g9_today'),
  '(5000,3000)', 'G9: refund day subtracts the total and returns the restocked cost (6000 - 3000)');

-- ---------------------------------------------------------------- G11: Phnom Penh day boundary
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('12000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a2', 'KHR', null, 'khqr',
    '[{"item_id":"00000000-0000-0000-0000-0000000000a4","qty":1}]',
    p_created_at => ((public.pp_today() - 1)::timestamp + time '23:59') at time zone 'Asia/Phnom_Penh');
  perform public.create_sale('12000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000a2', 'KHR', null, 'khqr',
    '[{"item_id":"00000000-0000-0000-0000-0000000000a4","qty":1}]',
    p_created_at => least(now(), (public.pp_today()::timestamp + time '00:01') at time zone 'Asia/Phnom_Penh'));
end $$;
reset role;
select tap.is((select business_date from public.sales where id = '12000000-0000-0000-0000-000000000004'), public.pp_today() - 1, 'G11: 23:59 lands on yesterday');
select tap.is((select business_date from public.sales where id = '12000000-0000-0000-0000-000000000005'), public.pp_today(), 'G11: 00:01 lands on today');

-- ---------------------------------------------------------------- product_profit
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin  -- G4 loss sale, a Gum sale (price below cost), oversell Ice
  perform public.create_sale('12000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000000a2', 'KHR', null, 'khqr',
    '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1}]', p_discount_minor => 2500);
  perform public.create_sale('12000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000a2', 'KHR', null, 'khqr',
    '[{"item_id":"00000000-0000-0000-0000-0000000000c4","qty":3}]');
end $$;
select tap.is((select (qty, net_minor, known_cost_minor, contribution_minor, loss_lines, loss_minor)::text
  from public.product_profit('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today())
  where item_id = '00000000-0000-0000-0000-0000000000c1'), '(3,11500,9000,2500,1,500)',
  'product_profit Soap today: 3 sold, net 11500, cost 9000, contribution 2500, one 500 loss line (refunded sale excluded)');
select tap.is((select unknown_cost_lines from public.product_profit('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today())
  where item_id = '00000000-0000-0000-0000-0000000000c2'), 1::bigint, 'product_profit flags the unknown-cost Candle line');

-- ---------------------------------------------------------------- profit_actions
select tap.is((select jsonb_agg(a->>'kind') from jsonb_array_elements(public.profit_actions('00000000-0000-0000-0000-0000000000a2', 20)) a),
  '["missing_cost","price_below_cost","loss_sales","negative_stock","day_unreviewed"]'::jsonb, 'all five rules fire, in rank order');
select tap.is(jsonb_array_length(public.profit_actions('00000000-0000-0000-0000-0000000000a2')), 3, 'default: at most 3 actions');
select tap.is((select (a->>'subject_id', a->>'impact_minor', a->>'line_count', jsonb_array_length(a->'evidence'), a->>'fix')::text
  from jsonb_array_elements(public.profit_actions('00000000-0000-0000-0000-0000000000a2', 20)) a where a->>'kind' = 'missing_cost'),
  '(00000000-0000-0000-0000-0000000000c2,5000,1,1,set_cost)', 'missing_cost: Candle, 5000 net, evidence = the sale line');
select tap.is((select (a->>'impact_minor')::bigint from jsonb_array_elements(public.profit_actions('00000000-0000-0000-0000-0000000000a2', 20)) a
  where a->>'kind' = 'loss_sales'), 500::bigint, 'loss_sales impact = G4 500 loss');
select tap.is((select (a->>'impact_minor')::bigint from jsonb_array_elements(public.profit_actions('00000000-0000-0000-0000-0000000000a2', 20)) a
  where a->>'kind' = 'negative_stock'), 2::bigint, 'negative_stock impact = 2 missing units');
do $$ begin perform public.dismiss_action('00000000-0000-0000-0000-0000000000a2', 'loss_sales', '00000000-0000-0000-0000-0000000000c1'); end $$;
select tap.ok(not exists (select 1 from jsonb_array_elements(public.profit_actions('00000000-0000-0000-0000-0000000000a2', 20)) a
  where a->>'kind' = 'loss_sales'), 'dismissed action is hidden');
-- the fix makes the action disappear: backfill the Candle line, set Gum price, correct Ice stock, review yesterday
do $$ begin
  perform public.backfill_sale_costs('00000000-0000-0000-0000-0000000000c2', 2000,
    array(select id from public.sale_items where item_id = '00000000-0000-0000-0000-0000000000c2'));
  perform public.adjust_stock('00000000-0000-0000-0000-0000000000c4', 0);
  perform public.confirm_day('00000000-0000-0000-0000-0000000000a2', public.pp_today() - 1, true);
end $$;
update public.items set price_minor = 2000 where id = '00000000-0000-0000-0000-0000000000c3';
select tap.is(public.profit_actions('00000000-0000-0000-0000-0000000000a2', 20), '[]'::jsonb, 'after the fixes, no actions remain');
reset role;

-- ---------------------------------------------------------------- custom line cost repair
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('12000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-0000000000a2', 'KHR', null, 'khqr',
    '[{"name":"Bag","qty":2,"unit_price_minor":500}]');
end $$;
select tap.is((select (a->>'subject_id', a->>'fix')::text from jsonb_array_elements(public.profit_actions('00000000-0000-0000-0000-0000000000a2', 20)) a),
  '(custom:Bag,set_line_cost)', 'custom line without cost -> set_line_cost action');
select tap.is((public.set_sale_line_cost('00000000-0000-0000-0000-0000000000a2',
  array(select id from public.sale_items where name = 'Bag'), 200) ->> 'updated')::int, 1, 'custom line cost filled');
select tap.is((public.set_sale_line_cost('00000000-0000-0000-0000-0000000000a2',
  array(select id from public.sale_items where name = 'Bag'), 999) ->> 'updated')::int, 0, 'never overwrites a known cost');
select tap.is((select (j->>'profit_complete')::boolean from (select to_jsonb(p) j
  from public.profit_summary('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today()) p where p.currency = 'KHR') x),
  true, 'profit is complete again after all costs are repaired');

-- ---------------------------------------------------------------- home_overview, bootstrap, list_sales
select tap.is((select (j->>'date' = public.pp_today()::text, jsonb_array_length(j->'summary'), j->'review'->'confirmed_at', jsonb_typeof(j->'actions'))::text
  from (select public.home_overview('00000000-0000-0000-0000-0000000000a2') j) x), '(t,2,null,array)', 'home_overview shape');
do $$ begin perform public.confirm_day('00000000-0000-0000-0000-0000000000a2', public.pp_today(), true); end $$;
select tap.ok(public.home_overview('00000000-0000-0000-0000-0000000000a2') -> 'review' ->> 'confirmed_at' is not null, 'home_overview shows the review');
select tap.is((select (j->>'shop_id', j->>'base_currency', j->>'default_exchange_rate', j->>'role', j->>'business_date' = public.pp_today()::text)::text
  from (select public.shop_bootstrap() j) x), '(00000000-0000-0000-0000-0000000000a2,USD,4000,owner,t)', 'shop_bootstrap returns the real profile and rate');
select tap.is((select jsonb_array_length(public.list_sales('00000000-0000-0000-0000-0000000000a2', public.pp_today() - 3, public.pp_today(), 3))), 3, 'list_sales page size');
select tap.is((select jsonb_array_length(public.list_sales('00000000-0000-0000-0000-0000000000a2', public.pp_today() - 3, public.pp_today(), 200))), 8, 'list_sales: all 8 sales (incl. refunded)');
select tap.is((select jsonb_array_length(public.list_sales('00000000-0000-0000-0000-0000000000a2', public.pp_today() - 3, public.pp_today(), 200,
  (select created_at from public.sales where id = '12000000-0000-0000-0000-000000000005'), '12000000-0000-0000-0000-000000000005'))), 2, 'list_sales keyset page before a sale');
select tap.is((select (s->'lines'->0->>'discount_minor', s->'lines'->0->>'unit_cost_minor', s->>'currency')::text
  from jsonb_array_elements(public.list_sales('00000000-0000-0000-0000-0000000000a2', public.pp_today() - 3, public.pp_today(), 200)) s
  where s->>'id' = '12000000-0000-0000-0000-000000000006'), '(2500,3000,KHR)', 'list_sales lines carry discount and cost snapshot');
reset role;

-- ---------------------------------------------------------------- isolation and roles
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.throws($$select * from public.profit_summary('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today())$$, 'not_a_member', 'B cannot read A profit');
select tap.throws($$select * from public.product_profit('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today())$$, 'not_a_member', 'B cannot read A products');
select tap.throws($$select public.profit_actions('00000000-0000-0000-0000-0000000000a2')$$, 'not_a_member', 'B cannot read A actions');
select tap.throws($$select public.home_overview('00000000-0000-0000-0000-0000000000a2')$$, 'not_a_member', 'B cannot read A home');
select tap.throws($$select public.list_sales('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today())$$, 'not_a_member', 'B cannot list A sales');
select tap.throws($$select public.set_sale_line_cost('00000000-0000-0000-0000-0000000000a2', array[gen_random_uuid()], 1)$$, 'not_the_owner', 'B cannot repair A costs');
select tap.is((select public.shop_bootstrap() ->> 'shop_id'), '00000000-0000-0000-0000-0000000000b2', 'B bootstraps into its own shop');
select tap.throws($$select public.profit_summary_internal('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today())$$, 'permission denied', 'internal functions are not callable by users');
select tap.throws($$select * from public.profit_summary('00000000-0000-0000-0000-0000000000b2', public.pp_today() - 500, public.pp_today())$$, 'bad_range', 'range capped at 400 days');
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'new@test');
insert into public.app_users (id, telegram_id, first_name) values ('00000000-0000-0000-0000-0000000000f1', 1009, 'New');
select tap.login('00000000-0000-0000-0000-0000000000f1');
select tap.is(public.shop_bootstrap(), null::jsonb, 'user without a shop bootstraps to NULL');
reset role;

-- ---------------------------------------------------------------- digest: hour, claim, mark, mute, owners only
update public.shops set onboarding_completed_at = now(), report_hour = extract(hour from now() at time zone 'Asia/Phnom_Penh')::int
  where id = '00000000-0000-0000-0000-0000000000a2';
set local role service_role;
create temp table d as select
  public.digest_due(now()) as due_now,
  public.digest_due(now() + interval '1 hour') as due_next_hour;
select tap.ok(exists (select 1 from jsonb_array_elements(due_now) s where s->>'shop_id' = '00000000-0000-0000-0000-0000000000a2'), 'due at the shop''s report hour') from d;
select tap.ok(not exists (select 1 from jsonb_array_elements(due_next_hour) s where s->>'shop_id' = '00000000-0000-0000-0000-0000000000a2'), 'not due at another hour') from d;
select tap.ok(not exists (select 1 from jsonb_array_elements(due_now) s where s->>'shop_id' = '00000000-0000-0000-0000-0000000000b2'), 'shop without completed onboarding is skipped') from d;
select tap.is((select (s->'summary'->0->>'profit_complete', s->'summary'->0->>'currency', jsonb_array_length(s->'recipients'))::text
  from d, jsonb_array_elements(due_now) s where s->>'shop_id' = '00000000-0000-0000-0000-0000000000a2'), '(true,KHR,1)', 'payload carries profit_summary rows and the owner');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today()), true, 'first claim wins');
select public.digest_mark('00000000-0000-0000-0000-0000000000a2', public.pp_today(), true);
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today()), false, 'no second send after success');
select tap.ok(not exists (select 1 from jsonb_array_elements(public.digest_due(now())) s where s->>'shop_id' = '00000000-0000-0000-0000-0000000000a2'), 'sent shop is no longer due');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000b2', public.pp_today()), true, 'failed shop: attempt 1');
select public.digest_mark('00000000-0000-0000-0000-0000000000b2', public.pp_today(), false, 'telegram 500');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000b2', public.pp_today()), true, 'attempt 2');
select public.digest_mark('00000000-0000-0000-0000-0000000000b2', public.pp_today(), false, 'telegram 500');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000b2', public.pp_today()), true, 'attempt 3');
select public.digest_mark('00000000-0000-0000-0000-0000000000b2', public.pp_today(), false, 'telegram 500');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000b2', public.pp_today()), false, 'no 4th attempt');
reset role;
update public.shops set digest_enabled = false where id = '00000000-0000-0000-0000-0000000000a2';
set local role service_role;
select tap.ok(not exists (select 1 from jsonb_array_elements(public.digest_due(now(), public.pp_today(), true)) s
  where s->>'shop_id' = '00000000-0000-0000-0000-0000000000a2'), 'a muted shop is never sent, even by a forced re-send');
reset role;
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.throws($$select public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today())$$, 'permission denied', 'users cannot claim digests');
reset role;

rollback;
