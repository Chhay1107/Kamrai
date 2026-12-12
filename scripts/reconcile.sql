-- Deterministic reconciliation report: run on the source and on the restored copy, then diff.
\set QUIET on
\pset footer off
\pset format unaligned
\pset tuples_only on
select 'rows', table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text
  from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name;
select 'auth_users', count(*) from auth.users;
select 'sales', currency, status, count(*), sum(total_minor) from public.sales group by 1, 2, 3 order by 2, 3;
select 'sale_lines', s.currency, count(*), sum(si.line_net_minor), sum(si.unit_cost_minor * si.qty), count(*) filter (where si.unit_cost_minor is null)
  from public.sale_items si join public.sales s on s.id = si.sale_id group by 1, 2 order by 2;
select 'expenses', currency, count(*), sum(amount_minor) filter (where voided_at is null) from public.expenses group by 1, 2 order by 2;
select 'inventory', shop_id, count(*), sum(stock_qty), sum(cost_minor), count(*) filter (where cost_minor is null) from public.items group by 1, 2 order by 2;
select 'ledger_mismatch', count(*) from public.items i
  where i.stock_qty <> coalesce((select sum(m.delta) from public.stock_movements m where m.item_id = i.id), 0);
select 'profit', s.id, p.* from public.shops s
  cross join lateral public.profit_summary_internal(s.id,
    coalesce((select min(business_date) from public.sales where shop_id = s.id), current_date),
    greatest(current_date, coalesce((select max(business_date) from public.sales where shop_id = s.id), current_date))) p
  order by s.id, p.currency;
