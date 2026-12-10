-- Reporting. Day = Asia/Phnom_Penh calendar day (sales.business_date).
-- All reports are per currency; USD and KHR are never silently mixed.
-- security INVOKER: RLS applies, so a user only gets their own shops' numbers.

-- Cash that should be in the drawer from SALES of that day, per currency.
--   + cash tendered (currency_paid)      - change given (change_currency)       [sales made that day]
--   - the same net amount for cash sales REFUNDED that day (money handed back)
-- Voided sales are excluded (same-day void = never happened). Non-cash sales are excluded.
-- Not included: opening float, paid-ins/outs (not modelled).
create function public.expected_cash(p_shop_id uuid, p_date date)
returns table (currency text, expected_minor bigint)
language sql stable as $$
  with ev as (
    select s.currency_paid as cur, s.paid_minor as amt from public.sales s
      where s.shop_id = p_shop_id and s.business_date = p_date and s.payment_method = 'cash'
        and s.status in ('completed', 'refunded')
    union all
    select s.change_currency, -s.change_minor from public.sales s
      where s.shop_id = p_shop_id and s.business_date = p_date and s.payment_method = 'cash'
        and s.status in ('completed', 'refunded')
    union all
    select s.currency_paid, -s.paid_minor from public.sales s
      where s.shop_id = p_shop_id and s.refund_business_date = p_date and s.payment_method = 'cash'
        and s.status = 'refunded'
    union all
    select s.change_currency, s.change_minor from public.sales s
      where s.shop_id = p_shop_id and s.refund_business_date = p_date and s.payment_method = 'cash'
        and s.status = 'refunded'
  )
  select c.cur, coalesce(sum(ev.amt), 0)::bigint
  from (values ('KHR'), ('USD')) as c (cur)
  left join ev on ev.cur = c.cur
  group by c.cur
  order by c.cur
$$;

-- gross    = sales made that day (completed or later refunded)
-- refunds  = sales refunded that day (whenever they were sold)
-- cost     = cost snapshots of that day's sales, minus the cost of sales refunded that day with restock
-- profit   = gross - refunds - cost
create function public.daily_summary(p_shop_id uuid, p_date date)
returns table (currency text, sales_count bigint, gross_minor bigint, refunds_minor bigint,
               cost_minor bigint, profit_minor bigint)
language sql stable as $$
  with sale_cost as (
    select si.sale_id, sum(si.line_cost_minor) as cost
    from public.sale_items si where si.shop_id = p_shop_id group by si.sale_id
  ),
  made as (
    select s.currency as cur, count(*) as n, sum(s.total_minor) as gross, sum(coalesce(c.cost, 0)) as cost
    from public.sales s left join sale_cost c on c.sale_id = s.id
    where s.shop_id = p_shop_id and s.business_date = p_date and s.status in ('completed', 'refunded')
    group by s.currency
  ),
  refunded as (
    select s.currency as cur, sum(s.total_minor) as amt,
           sum(case when s.refund_restocked then coalesce(c.cost, 0) else 0 end) as cost_back
    from public.sales s left join sale_cost c on c.sale_id = s.id
    where s.shop_id = p_shop_id and s.refund_business_date = p_date and s.status = 'refunded'
    group by s.currency
  )
  select c.cur,
         coalesce(m.n, 0)::bigint,
         coalesce(m.gross, 0)::bigint,
         coalesce(r.amt, 0)::bigint,
         (coalesce(m.cost, 0) - coalesce(r.cost_back, 0))::bigint,
         (coalesce(m.gross, 0) - coalesce(r.amt, 0) - (coalesce(m.cost, 0) - coalesce(r.cost_back, 0)))::bigint
  from (values ('KHR'), ('USD')) as c (cur)
  left join made m on m.cur = c.cur
  left join refunded r on r.cur = c.cur
  order by c.cur
$$;

-- Best sellers by quantity (completed sales only).
create function public.daily_top_items(p_shop_id uuid, p_date date, p_limit integer default 3)
returns table (name text, qty bigint)
language sql stable as $$
  select si.name, sum(si.qty)::bigint as qty
  from public.sale_items si join public.sales s on s.id = si.sale_id
  where s.shop_id = p_shop_id and s.business_date = p_date and s.status = 'completed'
  group by si.name
  order by qty desc, si.name
  limit p_limit
$$;

create function public.low_stock_items(p_shop_id uuid, p_limit integer default 10)
returns table (item_id uuid, name text, stock_qty integer, low_stock_threshold integer)
language sql stable as $$
  select i.id, i.name, i.stock_qty, i.low_stock_threshold
  from public.items i
  where i.shop_id = p_shop_id and i.active and i.track_stock and i.stock_qty <= i.low_stock_threshold
  order by i.stock_qty, i.name
  limit p_limit
$$;

-- Count the drawer. Stores expected (from expected_cash) next to counted, so the difference is kept.
create function public.close_day(p_shop_id uuid, p_date date,
  p_counted_usd_minor bigint, p_counted_khr_minor bigint, p_note text default null)
returns public.cash_closings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.assert_member(p_shop_id);
  v_usd bigint; v_khr bigint;
  v_row public.cash_closings;
begin
  if p_date > (now() at time zone 'Asia/Phnom_Penh')::date then
    raise exception 'cannot_close_future_day' using errcode = '22023';
  end if;
  select expected_minor into v_usd from public.expected_cash(p_shop_id, p_date) where currency = 'USD';
  select expected_minor into v_khr from public.expected_cash(p_shop_id, p_date) where currency = 'KHR';
  insert into public.cash_closings (shop_id, business_date, expected_usd_minor, expected_khr_minor,
                                    counted_usd_minor, counted_khr_minor, note, closed_by)
  values (p_shop_id, p_date, v_usd, v_khr, p_counted_usd_minor, p_counted_khr_minor, p_note, v_uid)
  on conflict (shop_id, business_date) do update
    set expected_usd_minor = excluded.expected_usd_minor, expected_khr_minor = excluded.expected_khr_minor,
        counted_usd_minor = excluded.counted_usd_minor, counted_khr_minor = excluded.counted_khr_minor,
        note = excluded.note, closed_by = excluded.closed_by, closed_at = now()
  returning * into v_row;
  return v_row;
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'public.expected_cash(uuid,date)', 'public.daily_summary(uuid,date)',
    'public.daily_top_items(uuid,date,integer)', 'public.low_stock_items(uuid,integer)',
    'public.close_day(uuid,date,bigint,bigint,text)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
