-- Pilot blockers B2–B4 (docs/PILOT_READINESS.md). Forward-only; replaces functions from 0012.
--  B2: digest_claim takes an exclusive 10-minute lease, so an overlapping caller cannot send the same digest.
--      digest_mark releases it; a crashed sender's lease expires and the next hourly run may retry.
--  B3: failed attempts stay eligible on later hours of the same day (still mute-, owner- and attempt-limited).
--  B4: list_sales cursor is (created_at, id): pass the last row's created_at AND id.

alter table public.digest_log add column claimed_until timestamptz;

-- true = this caller holds the lease and may send now. Scheduled: unsent, < 3 attempts, no live lease.
-- Forced (manual re-send): ignores sent/attempts but still never overlaps a live lease.
create or replace function public.digest_claim(p_shop_id uuid, p_date date, p_force boolean default false) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ok boolean;
begin
  insert into public.digest_log (shop_id, business_date, attempts, claimed_until)
  values (p_shop_id, p_date, 1, now() + interval '10 minutes')
  on conflict (shop_id, business_date) do update
    set attempts = public.digest_log.attempts + 1, claimed_until = now() + interval '10 minutes'
    where (public.digest_log.claimed_until is null or public.digest_log.claimed_until <= now())
      and (p_force or (public.digest_log.sent_at is null and public.digest_log.attempts < 3))
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;

create or replace function public.digest_mark(p_shop_id uuid, p_date date, p_sent boolean, p_error text default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.digest_log
     set sent_at = case when p_sent then now() else sent_at end,
         last_error = case when p_sent then null else left(p_error, 200) end,
         claimed_until = null
   where shop_id = p_shop_id and business_date = p_date
$$;

create or replace function public.digest_due(p_now timestamptz default now(), p_date date default null, p_force boolean default false)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with ctx as (
    select coalesce(p_date, (p_now at time zone 'Asia/Phnom_Penh')::date) as d,
           extract(hour from p_now at time zone 'Asia/Phnom_Penh')::int as h
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'shop_id', s.id, 'shop_name', s.name, 'date', ctx.d, 'language', s.language,
    'summary', (select jsonb_agg(to_jsonb(p)) from public.profit_summary_internal(s.id, ctx.d, ctx.d) p),
    'top_action', public.profit_actions_internal(s.id, ctx.d, 1) -> 0,
    'reviewed', exists (select 1 from public.day_reviews r where r.shop_id = s.id and r.business_date = ctx.d),
    'top_items', coalesce((select jsonb_agg(to_jsonb(t)) from public.daily_top_items(s.id, ctx.d, 3) t), '[]'::jsonb),
    'low_stock', coalesce((select jsonb_agg(to_jsonb(l)) from public.low_stock_items(s.id, 5) l), '[]'::jsonb),
    'cash_closing', (select jsonb_build_object(
        'expected_usd_minor', c.expected_usd_minor, 'expected_khr_minor', c.expected_khr_minor,
        'counted_usd_minor', c.counted_usd_minor, 'counted_khr_minor', c.counted_khr_minor,
        'diff_usd_minor', c.diff_usd_minor, 'diff_khr_minor', c.diff_khr_minor)
      from public.cash_closings c where c.shop_id = s.id and c.business_date = ctx.d),
    -- owners only: staff must not receive cost and profit figures
    'recipients', coalesce((select jsonb_agg(jsonb_build_object('telegram_id', u.telegram_id, 'language', u.language))
      from public.shop_members m join public.app_users u on u.id = m.user_id
      where m.shop_id = s.id and m.role = 'owner'), '[]'::jsonb)
  )), '[]'::jsonb)
  from public.shops s, ctx
  where s.onboarding_completed_at is not null and s.digest_enabled
    and (p_force or s.report_hour = ctx.h
         -- B3: a failed or abandoned attempt is retried on later hourly runs the same day (max 3 attempts in total)
         or (ctx.h > s.report_hour and exists (select 1 from public.digest_log g where g.shop_id = s.id
               and g.business_date = ctx.d and g.sent_at is null and g.attempts between 1 and 2)))
    and (p_force or not exists (select 1 from public.digest_log g where g.shop_id = s.id and g.business_date = ctx.d
                                and (g.sent_at is not null or g.attempts >= 3)))
    -- active today, or sold in the previous 7 days (a missed day still gets a review request)
    and (exists (select 1 from public.sales x where x.shop_id = s.id and x.status <> 'voided'
                 and x.business_date between ctx.d - 7 and ctx.d)
         or exists (select 1 from public.expenses e where e.shop_id = s.id and e.voided_at is null and e.expense_date = ctx.d))
$$;

drop function public.list_sales(uuid, date, date, integer, timestamptz);
-- Newest first. Next page: pass the last row's created_at as p_before and its id as p_before_id.
create function public.list_sales(p_shop_id uuid, p_from date, p_to date, p_limit integer default 50,
  p_before timestamptz default null, p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_member(p_shop_id);
  if p_from is null or p_to is null or p_from > p_to then raise exception 'bad_range' using errcode = '22023'; end if;
  return (
    select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]'::jsonb) from (
      select s.created_at, s.id, to_jsonb(s) - 'shop_id' || jsonb_build_object('lines', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', si.id, 'item_id', si.item_id, 'name', si.name, 'qty', si.qty,
            'unit_price_minor', si.unit_price_minor, 'discount_minor', si.discount_minor, 'line_net_minor', si.line_net_minor,
            'unit_cost_minor', si.unit_cost_minor, 'line_cost_minor', si.line_cost_minor) order by si.id), '[]'::jsonb)
        from public.sale_items si where si.sale_id = s.id)) as j
      from public.sales s
      where s.shop_id = p_shop_id and s.business_date between p_from and p_to
        -- B4: keyset on (created_at, id); sales sharing a timestamp are never skipped or repeated
        and (p_before is null or s.created_at < p_before
             or (p_before_id is not null and s.created_at = p_before and s.id < p_before_id))
      order by s.created_at desc, s.id desc
      limit greatest(1, least(coalesce(p_limit, 50), 200))
    ) x);
end $$;

revoke execute on function public.digest_due(timestamptz, date, boolean), public.digest_claim(uuid, date, boolean),
  public.digest_mark(uuid, date, boolean, text) from public, anon, authenticated;
grant execute on function public.digest_due(timestamptz, date, boolean), public.digest_claim(uuid, date, boolean),
  public.digest_mark(uuid, date, boolean, text) to service_role;
revoke execute on function public.list_sales(uuid, date, date, integer, timestamptz, uuid) from public, anon;
grant execute on function public.list_sales(uuid, date, date, integer, timestamptz, uuid) to authenticated, service_role;
