-- Profit reads, actions, bootstrap, sales history and the daily digest (IMPLEMENTATION_PLAN.md §4.3–4.5, C4/C5).
-- Pattern: *_internal functions hold the logic (no auth; service role / definer callers only);
-- public wrappers check membership first. Every figure is computed from recorded rows; unknown cost is never 0.

-- ---------------------------------------------------------------- profit_summary (§4.4)

create function public.profit_summary_internal(p_shop_id uuid, p_from date, p_to date)
returns table (currency text, sales_count bigint, net_sales_minor bigint, refunds_minor bigint, known_cost_minor bigint,
               unknown_cost_net_minor bigint, unknown_cost_lines bigint, operating_expenses_minor bigint,
               known_contribution_minor bigint, profit_complete boolean, gross_profit_minor bigint, estimated_profit_minor bigint)
language sql stable set search_path = public, pg_temp as $$
  with made_sales as (
    select s.id, s.currency from public.sales s
    where s.shop_id = p_shop_id and s.business_date between p_from and p_to and s.status in ('completed', 'refunded')
  ),
  made as (
    select m.currency, si.line_net_minor as net, si.line_cost_minor as cost
    from made_sales m join public.sale_items si on si.sale_id = m.id
  ),
  refunded as (
    select s.currency, si.line_net_minor as net, si.line_cost_minor as cost, coalesce(s.refund_restocked, false) as restocked
    from public.sales s join public.sale_items si on si.sale_id = s.id
    where s.shop_id = p_shop_id and s.status = 'refunded' and s.refund_business_date between p_from and p_to
  ),
  agg as (
    select c.cur,
      (select count(*) from made_sales where currency = c.cur) as n,
      coalesce((select sum(net) from made where currency = c.cur), 0) as net_sales,
      coalesce((select sum(net) from refunded where currency = c.cur), 0) as refunds,
      coalesce((select sum(cost) from made where currency = c.cur), 0)
        - coalesce((select sum(cost) from refunded where currency = c.cur and restocked), 0) as known_cost,
      coalesce((select sum(net) from made where currency = c.cur and cost is null), 0) as unknown_net,
      (select count(*) from made where currency = c.cur and cost is null)
        + (select count(*) from refunded where currency = c.cur and cost is null) as unknown_lines,
      coalesce((select sum(net) from refunded where currency = c.cur and cost is not null), 0) as refunds_known,
      coalesce((select sum(e.amount_minor) from public.expenses e
                where e.shop_id = p_shop_id and e.currency = c.cur and e.voided_at is null
                  and e.category <> 'owner_withdrawal' and e.expense_date between p_from and p_to), 0) as opex
    from (values ('KHR'), ('USD')) as c (cur)
  )
  select cur, n, net_sales::bigint, refunds::bigint, known_cost::bigint, unknown_net::bigint, unknown_lines, opex::bigint,
         (net_sales - unknown_net - refunds_known - known_cost)::bigint,
         unknown_lines = 0,
         case when unknown_lines = 0 then (net_sales - refunds - known_cost)::bigint end,
         case when unknown_lines = 0 then (net_sales - refunds - known_cost - opex)::bigint end
  from agg order by cur
$$;

create function public.profit_summary(p_shop_id uuid, p_from date, p_to date)
returns table (currency text, sales_count bigint, net_sales_minor bigint, refunds_minor bigint, known_cost_minor bigint,
               unknown_cost_net_minor bigint, unknown_cost_lines bigint, operating_expenses_minor bigint,
               known_contribution_minor bigint, profit_complete boolean, gross_profit_minor bigint, estimated_profit_minor bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_member(p_shop_id);
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then raise exception 'bad_range' using errcode = '22023'; end if;
  return query select * from public.profit_summary_internal(p_shop_id, p_from, p_to);
end $$;

-- ---------------------------------------------------------------- product_profit (completed sales only)

create function public.product_profit(p_shop_id uuid, p_from date, p_to date)
returns table (item_id uuid, name text, currency text, qty bigint, net_minor bigint, known_cost_minor bigint,
               contribution_minor bigint, unknown_cost_lines bigint, loss_lines bigint, loss_minor bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_member(p_shop_id);
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then raise exception 'bad_range' using errcode = '22023'; end if;
  return query
  select si.item_id, coalesce(max(i.name), min(si.name)), s.currency,
         sum(si.qty)::bigint, sum(si.line_net_minor)::bigint,
         coalesce(sum(si.line_cost_minor), 0)::bigint,
         coalesce(sum(si.line_net_minor - si.line_cost_minor) filter (where si.line_cost_minor is not null), 0)::bigint,
         count(*) filter (where si.line_cost_minor is null),
         count(*) filter (where si.line_cost_minor > si.line_net_minor),
         coalesce(sum(si.line_cost_minor - si.line_net_minor) filter (where si.line_cost_minor > si.line_net_minor), 0)::bigint
  from public.sales s
  join public.sale_items si on si.sale_id = s.id
  left join public.items i on i.id = si.item_id
  where s.shop_id = p_shop_id and s.status = 'completed' and s.business_date between p_from and p_to
  group by s.currency, si.item_id, case when si.item_id is null then si.name end
  order by 5 desc;
end $$;

-- ---------------------------------------------------------------- profit_actions (§4.3)

create function public.profit_actions_internal(p_shop_id uuid, p_today date, p_limit integer default 3)
returns jsonb
language sql stable set search_path = public, pg_temp as $$
  with win as (select p_today - 13 as d_from, p_today as d_to),
  lines as (
    select si.id, si.item_id, si.name, s.currency, si.line_net_minor as net, si.line_cost_minor as cost,
           coalesce(si.item_id::text, 'custom:' || left(si.name, 50)) as subject
    from public.sales s join public.sale_items si on si.sale_id = s.id, win
    where s.shop_id = p_shop_id and s.status = 'completed' and s.business_date between win.d_from and win.d_to
  ),
  candidates as (
    -- 1. sales with unknown cost (catalogue item, or a custom line grouped by name)
    select 1 as rank, 'missing_cost' as kind,
           l.subject as subject_id,
           coalesce(max(i.name), min(l.name)) as subject_name, l.currency,
           sum(l.net)::bigint as impact, count(*)::int as line_count,
           (array_agg(l.id order by l.id))[1:200] as evidence,
           case when l.item_id is null then 'set_line_cost' else 'set_cost' end as fix
    from lines l left join public.items i on i.id = l.item_id
    where l.cost is null
    group by l.subject, l.item_id, l.currency
    union all
    -- 2. active item priced below its known cost (every future sale loses money)
    select 2, 'price_below_cost', i.id::text, i.name, i.currency, (i.cost_minor - i.price_minor)::bigint, 0, '{}'::uuid[], 'edit_price'
    from public.items i
    where i.shop_id = p_shop_id and i.active and i.cost_minor is not null and i.price_minor < i.cost_minor
    union all
    -- 3. recent sales below cost after discount
    select 3, 'loss_sales', l.subject,
           coalesce(max(i.name), min(l.name)), l.currency,
           sum(l.cost - l.net)::bigint, count(*)::int, (array_agg(l.id order by l.id))[1:200], 'edit_price'
    from lines l left join public.items i on i.id = l.item_id
    where l.cost is not null and l.cost > l.net
    group by l.subject, l.item_id, l.currency
    union all
    -- 4. negative stock (impact = missing units, not money)
    select 4, 'negative_stock', i.id::text, i.name, null, (-i.stock_qty)::bigint, 0, '{}'::uuid[], 'adjust_stock'
    from public.items i
    where i.shop_id = p_shop_id and i.active and i.track_stock and i.stock_qty < 0
    union all
    -- 5. yesterday had sales but was not reviewed
    select 5, 'day_unreviewed', (p_today - 1)::text, (p_today - 1)::text, null, count(*)::bigint, 0, '{}'::uuid[], 'review_day'
    from public.sales s
    where s.shop_id = p_shop_id and s.status = 'completed' and s.business_date = p_today - 1
      and not exists (select 1 from public.day_reviews r where r.shop_id = p_shop_id and r.business_date = p_today - 1)
    having count(*) > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', c.kind, 'subject_id', c.subject_id, 'subject_name', c.subject_name, 'currency', c.currency,
      'period', jsonb_build_object('from', (select d_from from win), 'to', (select d_to from win)),
      'impact_minor', c.impact, 'line_count', c.line_count, 'evidence', to_jsonb(c.evidence), 'fix', c.fix)
    order by c.rank, c.impact desc, c.subject_id), '[]'::jsonb)
  from (
    select * from candidates c
    where c.kind = 'missing_cost' or not exists (
      select 1 from public.action_dismissals d
      where d.shop_id = p_shop_id and d.kind = c.kind and d.subject_id = c.subject_id and d.dismissed_until > now())
    order by c.rank, c.impact desc, c.subject_id
    limit greatest(1, least(coalesce(p_limit, 3), 20))
  ) c
$$;

create function public.profit_actions(p_shop_id uuid, p_limit integer default 3) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_member(p_shop_id);
  return public.profit_actions_internal(p_shop_id, public.pp_today(), p_limit);
end $$;

-- ---------------------------------------------------------------- home_overview (one call for slow networks)

create function public.home_overview(p_shop_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_today date := public.pp_today();
begin
  perform public.assert_member(p_shop_id);
  return jsonb_build_object(
    'date', v_today,
    'summary', (select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) from public.profit_summary_internal(p_shop_id, v_today, v_today) p),
    'review', coalesce((select jsonb_build_object('confirmed_at', r.confirmed_at, 'no_missing_expenses', r.no_missing_expenses)
                        from public.day_reviews r where r.shop_id = p_shop_id and r.business_date = v_today),
                       jsonb_build_object('confirmed_at', null, 'no_missing_expenses', false)),
    'actions', public.profit_actions_internal(p_shop_id, v_today, 3),
    'last_sale_at', (select max(s.created_at) from public.sales s where s.shop_id = p_shop_id and s.status <> 'voided'));
end $$;

-- ---------------------------------------------------------------- shop bootstrap (Codex gap 1)

-- The caller's shop (owned first, then oldest membership). NULL when the user has no shop yet.
create function public.shop_bootstrap() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select jsonb_build_object(
      'user_id', v_uid, 'shop_id', s.id, 'name', s.name, 'shop_type', s.shop_type,
      'base_currency', s.base_currency, 'default_exchange_rate', s.default_exchange_rate,
      'language', s.language, 'role', m.role, 'report_hour', s.report_hour, 'digest_enabled', s.digest_enabled,
      'onboarding_completed', s.onboarding_completed_at is not null,
      'plan', public.effective_plan(s.id), 'plan_expires_at', s.plan_expires_at,
      'business_date', public.pp_today())
    into v
  from public.shop_members m join public.shops s on s.id = m.shop_id
  where m.user_id = v_uid
  order by (m.role = 'owner') desc, m.joined_at
  limit 1;
  return v;
end $$;

-- ---------------------------------------------------------------- sales history (Codex gap 3)

-- Newest first, keyset-paginated on created_at (pass the last row's created_at as p_before).
create function public.list_sales(p_shop_id uuid, p_from date, p_to date, p_limit integer default 50,
  p_before timestamptz default null) returns jsonb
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
        and (p_before is null or s.created_at < p_before)
      order by s.created_at desc, s.id desc
      limit greatest(1, least(coalesce(p_limit, 50), 200))
    ) x);
end $$;

-- ---------------------------------------------------------------- custom-line cost repair

-- Custom (non-catalogue) lines have no item to backfill through. Owner only; fills only unknown costs.
-- p_cost_minor is in each line's SALE currency.
create function public.set_sale_line_cost(p_shop_id uuid, p_sale_item_ids uuid[], p_cost_minor bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n integer;
begin
  perform public.assert_owner(p_shop_id);
  if p_cost_minor is null or p_cost_minor < 0 or p_cost_minor > 1000000000000 then raise exception 'bad_amount' using errcode = '22023'; end if;
  if p_sale_item_ids is null or cardinality(p_sale_item_ids) = 0 then raise exception 'no_lines' using errcode = '22023'; end if;
  if cardinality(p_sale_item_ids) > 1000 then raise exception 'too_many_lines' using errcode = '22023'; end if;
  update public.sale_items set unit_cost_minor = p_cost_minor
   where shop_id = p_shop_id and item_id is null and unit_cost_minor is null and id = any (p_sale_item_ids);
  get diagnostics v_n = row_count;
  return jsonb_build_object('updated', v_n);
end $$;

-- ---------------------------------------------------------------- daily digest (§4.5)

-- Shops whose digest is due at p_now (Phnom Penh hour = report_hour), with everything the message needs.
-- p_date + p_force re-send a day by hand (ignores hour, mute and the sent marker; never for muted shops).
create function public.digest_due(p_now timestamptz default now(), p_date date default null, p_force boolean default false)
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
    and (p_force or s.report_hour = ctx.h)
    and (p_force or not exists (select 1 from public.digest_log g where g.shop_id = s.id and g.business_date = ctx.d
                                and (g.sent_at is not null or g.attempts >= 3)))
    -- active today, or sold in the previous 7 days (a missed day still gets a review request)
    and (exists (select 1 from public.sales x where x.shop_id = s.id and x.status <> 'voided'
                 and x.business_date between ctx.d - 7 and ctx.d)
         or exists (select 1 from public.expenses e where e.shop_id = s.id and e.voided_at is null and e.expense_date = ctx.d))
$$;

-- Atomic claim before sending: true = this caller may send now. At most 3 attempts per shop/day.
create function public.digest_claim(p_shop_id uuid, p_date date, p_force boolean default false) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ok boolean;
begin
  insert into public.digest_log (shop_id, business_date, attempts) values (p_shop_id, p_date, 1)
  on conflict (shop_id, business_date) do update set attempts = public.digest_log.attempts + 1
    where p_force or (public.digest_log.sent_at is null and public.digest_log.attempts < 3)
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;

create function public.digest_mark(p_shop_id uuid, p_date date, p_sent boolean, p_error text default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.digest_log
     set sent_at = case when p_sent then now() else sent_at end,
         last_error = case when p_sent then null else left(p_error, 200) end
   where shop_id = p_shop_id and business_date = p_date
$$;

drop function public.nightly_report_payload(date);   -- replaced by digest_due (it counted unknown cost as 0)

-- Hourly (each shop chooses its Phnom Penh hour). Same job name, so the old 21:00 schedule is replaced.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule('kamrai-nightly-report') where exists (select 1 from cron.job where jobname = 'kamrai-nightly-report');
    perform cron.schedule('kamrai-nightly-report', '0 * * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/nightly-report',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
        body := '{}'::jsonb)
    $job$);
  else
    raise notice 'pg_cron/pg_net not installed: digest NOT scheduled (see supabase/README.md).';
  end if;
end $$;

-- ---------------------------------------------------------------- grants

revoke execute on function public.profit_summary_internal(uuid, date, date), public.profit_actions_internal(uuid, date, integer),
  public.digest_due(timestamptz, date, boolean), public.digest_claim(uuid, date, boolean), public.digest_mark(uuid, date, boolean, text)
  from public, anon, authenticated;
grant execute on function public.profit_summary_internal(uuid, date, date), public.profit_actions_internal(uuid, date, integer),
  public.digest_due(timestamptz, date, boolean), public.digest_claim(uuid, date, boolean), public.digest_mark(uuid, date, boolean, text)
  to service_role;

do $$ declare f text; begin
  foreach f in array array[
    'public.profit_summary(uuid,date,date)', 'public.product_profit(uuid,date,date)', 'public.profit_actions(uuid,integer)',
    'public.home_overview(uuid)', 'public.shop_bootstrap()', 'public.list_sales(uuid,date,date,integer,timestamptz)',
    'public.set_sale_line_cost(uuid,uuid[],bigint)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
