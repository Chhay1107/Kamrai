-- Pilot blockers B2 (exclusive digest lease), B3 (same-day retry), B4 (stable sales cursor).
begin;
\ir support/fixtures.sql
update public.shops set onboarding_completed_at = now(), report_hour = 12, digest_enabled = true;
select tap.login('00000000-0000-0000-0000-0000000000b1');
do $$ begin perform public.add_expense(gen_random_uuid(), '00000000-0000-0000-0000-0000000000b2', 100, 'USD', 'other'); end $$;
reset role;

-- ---------------------------------------------------------------- B2
set local role service_role;
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today()), true, 'B2: first caller holds the lease');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today()), false, 'B2: overlapping caller cannot send');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today(), true), false, 'B2: a forced re-send also waits for the live lease');
reset role;
update public.digest_log set claimed_until = now() - interval '1 second' where shop_id = '00000000-0000-0000-0000-0000000000a2';
set local role service_role;
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today()), true, 'B2: an expired lease (crashed sender) can be retried');
select public.digest_mark('00000000-0000-0000-0000-0000000000a2', public.pp_today(), true);
select tap.is((select claimed_until from public.digest_log where shop_id = '00000000-0000-0000-0000-0000000000a2'), null::timestamptz, 'B2: mark releases the lease');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today()), false, 'B2: no scheduled send after success');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000a2', public.pp_today(), true), true, 'B2: manual re-send allowed once the lease is free');
reset role;

-- ---------------------------------------------------------------- B3
create temp table due (label text, j jsonb);
grant all on due to public;
set local role service_role;
insert into due values ('11', public.digest_due((public.pp_today()::timestamp + time '11:00') at time zone 'Asia/Phnom_Penh'));
insert into due values ('12', public.digest_due((public.pp_today()::timestamp + time '12:00') at time zone 'Asia/Phnom_Penh'));
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000b2', public.pp_today()), true, 'B3: noon attempt 1');
select public.digest_mark('00000000-0000-0000-0000-0000000000b2', public.pp_today(), false, 'telegram_500');
insert into due values ('13_after_fail', public.digest_due((public.pp_today()::timestamp + time '13:00') at time zone 'Asia/Phnom_Penh'));
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000b2', public.pp_today()), true, 'B3: 13:00 attempt 2');
select public.digest_mark('00000000-0000-0000-0000-0000000000b2', public.pp_today(), false, 'telegram_500');
select tap.is(public.digest_claim('00000000-0000-0000-0000-0000000000b2', public.pp_today()), true, 'B3: 14:00 attempt 3');
select public.digest_mark('00000000-0000-0000-0000-0000000000b2', public.pp_today(), false, 'telegram_500');
insert into due values ('15_exhausted', public.digest_due((public.pp_today()::timestamp + time '15:00') at time zone 'Asia/Phnom_Penh'));
reset role;
create function pg_temp.has(p_label text, p_shop text) returns boolean language sql as $$
  select exists (select 1 from due, jsonb_array_elements(due.j) s where due.label = p_label and s->>'shop_id' = p_shop) $$;
select tap.ok(not pg_temp.has('11', '00000000-0000-0000-0000-0000000000b2'), 'B3: not due before the report hour');
select tap.ok(pg_temp.has('12', '00000000-0000-0000-0000-0000000000b2'), 'B3: due at the report hour');
select tap.ok(pg_temp.has('13_after_fail', '00000000-0000-0000-0000-0000000000b2'), 'B3: failed noon digest is due at 13:00');
select tap.ok(not pg_temp.has('15_exhausted', '00000000-0000-0000-0000-0000000000b2'), 'B3: no retry after 3 attempts');
select tap.ok(not pg_temp.has('13_after_fail', '00000000-0000-0000-0000-0000000000a2'), 'B3: a delivered shop is not retried');
update public.shops set digest_enabled = false where id = '00000000-0000-0000-0000-0000000000b2';
update public.digest_log set attempts = 1 where shop_id = '00000000-0000-0000-0000-0000000000b2';
set local role service_role;
select tap.ok(not exists (select 1 from jsonb_array_elements(public.digest_due((public.pp_today()::timestamp + time '13:00') at time zone 'Asia/Phnom_Penh')) s
  where s->>'shop_id' = '00000000-0000-0000-0000-0000000000b2'), 'B3: a muted shop is not retried');
reset role;

-- ---------------------------------------------------------------- B4: 5 sales, 3 sharing one timestamp, page size 2
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ declare i int; begin
  for i in 1..3 loop
    perform public.create_sale(('14000000-0000-0000-0000-00000000000' || i)::uuid, '00000000-0000-0000-0000-0000000000a2',
      'USD', 4000, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', p_created_at => now());
  end loop;
  perform public.create_sale('14000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a2',
    'USD', 4000, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', p_created_at => now() - interval '1 minute');
  perform public.create_sale('14000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000a2',
    'USD', 4000, 'khqr', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', p_created_at => now() - interval '2 minutes');
end $$;
create temp table seen (page int, id uuid);
do $$ declare v jsonb; c_at timestamptz; c_id uuid; p int := 0; begin
  loop
    v := public.list_sales('00000000-0000-0000-0000-0000000000a2', public.pp_today() - 1, public.pp_today(), 2, c_at, c_id);
    exit when jsonb_array_length(v) = 0 or p > 10;
    p := p + 1;
    insert into seen select p, (e->>'id')::uuid from jsonb_array_elements(v) e;
    c_at := (v->-1->>'created_at')::timestamptz; c_id := (v->-1->>'id')::uuid;
  end loop;
end $$;
select tap.is((select count(*)::int from seen), 5, 'B4: paging returns all 5 sales');
select tap.is((select count(distinct id)::int from seen), 5, 'B4: each sale exactly once');
select tap.is((select max(page) from seen), 3, 'B4: 3 pages of size 2');
reset role;
rollback;
