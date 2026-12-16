-- Telegram bot main menu: read-only business figures for the owner's own shop, and the language switch.
-- The bot is the only caller (service_role only). The shop is found from the Telegram user id that Telegram
-- delivered with the update; no shop id ever comes from the chat. Figures reuse profit_summary_internal and
-- low_stock_items, so they match the Mini App's Home and Reports screens:
--   * the shop's base currency row only (as Home and Reports);
--   * "week" starts on Monday and "month" is the last 30 days, as the Mini App's "This week" / "This month";
--   * profit is null when some sold product has no cost (shown as "not available", never as 0).

-- The shop a Telegram user owns (the same choice as capture_context): null fields when there is none.
create function public.bot_owner_shop(p_telegram_id bigint) returns public.shops
language sql stable security definer set search_path = public, pg_temp as $$
  select s.* from public.app_users u
  join public.shop_members m on m.user_id = u.id and m.role = 'owner'
  join public.shops s on s.id = m.shop_id and s.onboarding_completed_at is not null
  where u.telegram_id = p_telegram_id
  order by m.joined_at limit 1
$$;

-- p_view: main | sales | stock | today | week | month (the last three are the report periods).
create function public.bot_menu(p_telegram_id bigint, p_view text default 'main') returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_shop public.shops;
  v_today date := public.pp_today();
  v_from date := public.pp_today();
  v_row record;
  v_out jsonb;
begin
  if p_view is null or p_view not in ('main', 'sales', 'stock', 'today', 'week', 'month') then
    raise exception 'bad_view' using errcode = '22023';
  end if;
  select * into v_shop from public.bot_owner_shop(p_telegram_id);
  if v_shop.id is null then
    return jsonb_build_object('account', exists (select 1 from public.app_users where telegram_id = p_telegram_id), 'shop', null);
  end if;
  if p_view = 'week' then v_from := v_today - (extract(isodow from v_today)::int - 1);
  elsif p_view = 'month' then v_from := v_today - 29;
  end if;

  select * into v_row from public.profit_summary_internal(v_shop.id, v_from, v_today) p where p.currency = v_shop.base_currency;
  v_out := jsonb_build_object(
    'account', true, 'language', v_shop.language, 'date', v_today, 'from', v_from,
    'shop', jsonb_build_object('name', v_shop.name, 'currency', v_shop.base_currency),
    'summary', jsonb_build_object('sales_count', coalesce(v_row.sales_count, 0), 'sales_minor', coalesce(v_row.net_sales_minor, 0),
                                  'profit_minor', v_row.estimated_profit_minor));

  if p_view = 'sales' then
    -- As Home: completed sales of today; KHQR apart, every other method counted as cash.
    v_out := v_out || jsonb_build_object(
      'payments', (select jsonb_build_object(
          'cash_minor', coalesce(sum(s.total_minor) filter (where s.payment_method <> 'khqr'), 0),
          'khqr_minor', coalesce(sum(s.total_minor) filter (where s.payment_method = 'khqr'), 0))
        from public.sales s
        where s.shop_id = v_shop.id and s.business_date = v_today and s.status = 'completed' and s.currency = v_shop.base_currency),
      'recent', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'more', x.lines - 1, 'total_minor', x.total_minor,
                                                              'currency', x.currency) order by x.created_at desc, x.id desc), '[]'::jsonb)
        from (select s.id, s.created_at, s.total_minor, s.currency,
                     (select si.name from public.sale_items si where si.sale_id = s.id order by si.id limit 1) as name,
                     (select count(*) from public.sale_items si where si.sale_id = s.id) as lines
              from public.sales s
              where s.shop_id = v_shop.id and s.business_date = v_today and s.status = 'completed'
              order by s.created_at desc, s.id desc limit 5) x));
  elsif p_view = 'stock' then
    -- low_stock_items orders by quantity left: out of stock first.
    v_out := v_out || jsonb_build_object(
      'low', (select coalesce(jsonb_agg(jsonb_build_object('item_id', l.item_id, 'name', l.name, 'stock_qty', l.stock_qty)
                                        order by l.stock_qty, l.name), '[]'::jsonb)
              from public.low_stock_items(v_shop.id, 8) l),
      'low_count', (select count(*) from public.items i
                    where i.shop_id = v_shop.id and i.active and i.track_stock and i.stock_qty <= i.low_stock_threshold));
  elsif p_view in ('today', 'week', 'month') then
    v_out := v_out || jsonb_build_object(
      'top', (select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'qty', t.qty) order by t.qty desc, t.net desc, t.name), '[]'::jsonb)
              from (select coalesce(max(i.name), min(si.name)) as name, sum(si.qty)::bigint as qty, sum(si.line_net_minor) as net
                    from public.sales s
                    join public.sale_items si on si.sale_id = s.id
                    left join public.items i on i.id = si.item_id
                    where s.shop_id = v_shop.id and s.status = 'completed' and s.currency = v_shop.base_currency
                      and s.business_date between v_from and v_today
                    group by si.item_id, case when si.item_id is null then si.name end
                    order by 2 desc, 3 desc, 1 limit 3) t));
  end if;
  return v_out;
end $$;

-- The language switch: the shop's language is the one the Mini App uses, so both stay in step.
-- Returns the language, or null when this Telegram user owns no shop yet.
create function public.bot_set_language(p_telegram_id bigint, p_language text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_shop public.shops;
begin
  if p_language is null or p_language not in ('km', 'en') then raise exception 'bad_language' using errcode = '22023'; end if;
  select * into v_shop from public.bot_owner_shop(p_telegram_id);
  if v_shop.id is null then return null; end if;
  update public.shops set language = p_language where id = v_shop.id;
  update public.app_users set language = p_language where telegram_id = p_telegram_id;
  return p_language;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.bot_owner_shop(bigint)', 'public.bot_menu(bigint,text)', 'public.bot_set_language(bigint,text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
