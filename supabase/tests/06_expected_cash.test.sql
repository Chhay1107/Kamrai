-- expected_cash() matches the cash sales for that day (USD + KHR, change, refunds).
begin;
\ir support/fixtures.sql
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  -- 1) USD sale $6.00, customer pays exactly $6.00
  perform public.create_sale('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":3}]');
  -- 2) USD sale $2.00 paid with a $5.00 note, $3.00 change in USD  => drawer +200
  perform public.create_sale('50000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', 'USD', 500, 'USD', 300);
  -- 3) KHR sale 8000, customer pays 10000 KHR, change 2000 KHR => drawer KHR +8000
  perform public.create_sale('50000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2',
    'KHR', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a4","qty":2}]', 'KHR', 10000, 'KHR', 2000);
  -- 4) $2.00 sale paid with $5.00 but change given in riel: 3.00 USD = 12000 KHR at 4000
  --    => drawer USD +500, KHR -12000
  perform public.create_sale('50000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', 'USD', 500, 'KHR', 12000);
  -- 5) USD-priced sale paid in riel: $2.00 = 8000 KHR at 4000, paid 8000 KHR => drawer KHR +8000
  perform public.create_sale('50000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', 'KHR', 8000);
  -- 6) KHQR sale: not cash
  perform public.create_sale('50000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":10}]');
  -- 7) voided cash sale: not counted
  perform public.create_sale('50000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]');
  perform public.void_sale('50000000-0000-0000-0000-000000000007');
  -- 8) sale from 3 days ago: other day
  perform public.create_sale('50000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', null, null, null, null, now() - interval '3 days');
end $$;
-- today:  USD = 600 + 200 + 500 + 200(sale 5 paid in KHR -> 0 USD!) ...
-- USD drawer: s1 +600, s2 +500-300, s4 +500  = 1300 ; KHR drawer: s3 +10000-2000, s4 -12000, s5 +8000 = 4000
select tap.is((select expected_minor from public.expected_cash('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date) where currency = 'USD'), 1300::bigint,
  'USD drawer = 600 + (500-300) + 500');
select tap.is((select expected_minor from public.expected_cash('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date) where currency = 'KHR'), 4000::bigint,
  'KHR drawer = (10000-2000) - 12000 + 8000');
select tap.is((select expected_minor from public.expected_cash('00000000-0000-0000-0000-0000000000a2', ((now() at time zone 'Asia/Phnom_Penh')::date - 3)) where currency = 'USD'), 200::bigint,
  'sale from 3 days ago is counted on its own day');
select tap.is((select count(*)::int from public.expected_cash('00000000-0000-0000-0000-0000000000a2', date '2000-01-01')), 2,
  'an empty day returns a zero row for both currencies');

-- Refund today of sale 3 (KHR cash 10000 in, 2000 out): hands back 8000 KHR
do $$ begin perform public.refund_sale('50000000-0000-0000-0000-000000000003', 'oops', true); end $$;
select tap.is((select expected_minor from public.expected_cash('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date) where currency = 'KHR'), -4000::bigint,
  'refunded sale: its sale-day cash is kept, refund pays it back on the refund day (net 4000 - 8000)');
-- Refund of the 3-day-old sale today: reduces TODAY, leaves that old day untouched
do $$ begin perform public.refund_sale('50000000-0000-0000-0000-000000000008'); end $$;
select tap.is((select expected_minor from public.expected_cash('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date) where currency = 'USD'), 1100::bigint,
  'refund of an old sale reduces today (1300 - 200)');
select tap.is((select expected_minor from public.expected_cash('00000000-0000-0000-0000-0000000000a2', ((now() at time zone 'Asia/Phnom_Penh')::date - 3)) where currency = 'USD'), 200::bigint,
  'the old day keeps its original expected cash');

-- close_day stores expected vs counted
select tap.is((select diff_usd_minor from public.close_day('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date, 1000, 0)), -100::bigint,
  'close_day: counted 1000 vs expected 1100 => -100 USD');
select tap.is((select diff_khr_minor from public.close_day('00000000-0000-0000-0000-0000000000a2', (now() at time zone 'Asia/Phnom_Penh')::date, 1100, 0)), 4000::bigint,
  'close_day re-close updates (counted 0 vs expected -4000 => +4000 KHR)');
select tap.is((select count(*)::int from public.cash_closings), 1, 'still one closing row for the day');
select tap.throws($$select public.close_day('00000000-0000-0000-0000-0000000000a2', current_date + 5, 0, 0)$$, 'cannot_close_future_day', 'future day cannot be closed');
reset role;

-- Day boundary: 23:30 Phnom Penh (= 16:30 UTC) belongs to that day; 00:30 PP next day (17:30 UTC) to the next.
select tap.is((select business_date from (select ('2026-03-10 16:30:00+00'::timestamptz at time zone 'Asia/Phnom_Penh')::date as business_date) q), date '2026-03-10',
  '16:30 UTC is still 10 March in Phnom Penh');
select tap.is((select ('2026-03-10 17:30:00+00'::timestamptz at time zone 'Asia/Phnom_Penh')::date), date '2026-03-11',
  '17:30 UTC is already 11 March in Phnom Penh');
rollback;
