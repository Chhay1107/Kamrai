-- Acceptance boundaries omitted from the previous suite. Uses the actual SQL functions.
begin;
\ir support/fixtures.sql

-- Two claim calls before the first sender reports success/failure: both callers
-- must not receive permission to send. No Telegram call occurs in this test.
set local role service_role;
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today()),
  true, 'digest: initial caller may send');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today()),
  false, 'digest: overlapping caller cannot claim an unfinished send');
reset role;

-- A failed scheduled delivery must become eligible for retry within the same day.
update public.shops set onboarding_completed_at = now(), report_hour = 12, digest_enabled = true
  where id = '00000000-0000-0000-0000-0000000000b2';
select tap.login('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  perform public.add_expense('13100000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-0000000000b2', 100, 'USD', 'other');
end $$;
reset role;
set local role service_role;
select tap.ok(exists (
  select 1 from jsonb_array_elements(public.digest_due(
    (public.pp_today()::timestamp + time '12:00') at time zone 'Asia/Phnom_Penh')) s
  where s->>'shop_id' = '00000000-0000-0000-0000-0000000000b2'),
  'digest: active shop is due at its selected hour');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000b2', public.pp_today()),
  true, 'digest: first scheduled attempt may send');
select public.digest_mark('00000000-0000-0000-0000-0000000000b2', public.pp_today(), false, 'isolated test failure');
select tap.ok(exists (
  select 1 from jsonb_array_elements(public.digest_due(
    (public.pp_today()::timestamp + time '13:00') at time zone 'Asia/Phnom_Penh')) s
  where s->>'shop_id' = '00000000-0000-0000-0000-0000000000b2'),
  'digest: failed noon delivery is eligible on the next hourly run');
reset role;

-- A timestamp-only cursor must not lose another sale with the same timestamp.
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('13000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-0000000000a2', 'USD', 4000, 'cash',
    '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', p_created_at => now());
  perform public.create_sale('13000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-0000000000a2', 'USD', 4000, 'cash',
    '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', p_created_at => now());
end $$;
create temp table page_one as select public.list_sales(
  '00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today(), 1) as rows;
select tap.is(jsonb_array_length(rows), 1, 'history: first page contains one sale') from page_one;
select tap.is(jsonb_array_length(public.list_sales(
  '00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today(), 1,
  (rows->0->>'created_at')::timestamptz, (rows->0->>'id')::uuid)), 1,
  'history: next page retains the other sale sharing the timestamp') from page_one;
reset role;

-- Approved journey at the SQL boundary: sale -> explanation -> explicit future
-- price change -> next sale -> review -> digest payload. This is not UI sign-off.
update public.shops set base_currency = 'KHR', onboarding_completed_at = now()
  where id = '00000000-0000-0000-0000-0000000000a2';
select tap.login('00000000-0000-0000-0000-0000000000a1');
insert into public.items (id, shop_id, name, currency, price_minor, cost_minor, stock_qty, track_stock)
values ('13000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2',
  'Pilot journey item', 'KHR', 2500, 3000, 10, true);
do $$ begin
  perform public.create_sale('13000000-0000-0000-0000-000000000011',
    '00000000-0000-0000-0000-0000000000a2', 'KHR', 4000, 'cash',
    '[{"item_id":"13000000-0000-0000-0000-0000000000c1","qty":1}]');
end $$;
select tap.is((select estimated_profit_minor from public.profit_summary(
  '00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today()) where currency = 'KHR'),
  -500::bigint, 'journey: recorded below-cost sale produces a 500 riel loss');
select tap.ok(exists (select 1 from jsonb_array_elements(public.profit_actions(
  '00000000-0000-0000-0000-0000000000a2', 20)) a
  where a->>'subject_id' = '13000000-0000-0000-0000-0000000000c1' and a->>'kind' = 'loss_sales'
    and jsonb_array_length(a->'evidence') = 1), 'journey: loss action supplies the affected sale-line evidence');
select tap.is((select price_minor from public.items where id = '13000000-0000-0000-0000-0000000000c1'),
  2500::bigint, 'journey: reading recommendations does not change the selling price');
update public.items set price_minor = 3500 where id = '13000000-0000-0000-0000-0000000000c1';
do $$ begin
  perform public.create_sale('13000000-0000-0000-0000-000000000012',
    '00000000-0000-0000-0000-0000000000a2', 'KHR', 4000, 'cash',
    '[{"item_id":"13000000-0000-0000-0000-0000000000c1","qty":1}]');
  perform public.confirm_day('00000000-0000-0000-0000-0000000000a2', public.pp_today(), true);
end $$;
select tap.is((select unit_price_minor from public.sale_items where sale_id = '13000000-0000-0000-0000-000000000012'),
  3500::bigint, 'journey: the next POS sale uses the explicitly changed price');
select tap.is((select unit_price_minor from public.sale_items where sale_id = '13000000-0000-0000-0000-000000000011'),
  2500::bigint, 'journey: the prior sale keeps its original price snapshot');
select tap.is((select estimated_profit_minor from public.profit_summary(
  '00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today()) where currency = 'KHR'),
  0::bigint, 'journey: the two real recorded margins reconcile to zero');
reset role;
set local role service_role;
select '# JOURNEY_DIGEST ' || s::text from jsonb_array_elements(public.digest_due(now(), public.pp_today(), true)) s
  where s->>'shop_id' = '00000000-0000-0000-0000-0000000000a2';
reset role;
rollback;
