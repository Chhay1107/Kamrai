-- create_sale / void_sale / refund_sale. All security definer, membership checked via auth.uid().

-- Convert minor units between USD (cents) and KHR (riel). p_rate = riel per 1 USD.
create function public.convert_minor(p_amount bigint, p_from text, p_to text, p_rate integer)
returns bigint language sql immutable as $$
  select case
    when p_from = p_to then p_amount
    when p_from = 'USD' and p_to = 'KHR' then round(p_amount::numeric * p_rate / 100)::bigint
    when p_from = 'KHR' and p_to = 'USD' then round(p_amount::numeric * 100 / p_rate)::bigint
  end
$$;

create function public.assert_member(p_shop_id uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not public.is_shop_member(p_shop_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  return v_uid;
end $$;

-- p_lines: [{"item_id": uuid, "qty": int, "unit_price_minor": bigint?}   -- catalogue item
--           {"name": text, "qty": int, "unit_price_minor": bigint, "unit_cost_minor": bigint?}] -- custom line
-- Idempotent on p_id: a retry returns the original sale and changes no stock.
create function public.create_sale(
  p_id uuid, p_shop_id uuid, p_currency text, p_exchange_rate integer,
  p_payment_method text, p_lines jsonb,
  p_currency_paid text default null, p_paid_minor bigint default null,
  p_change_currency text default null, p_change_minor bigint default null,
  p_created_at timestamptz default null, p_note text default null)
returns public.sales
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.assert_member(p_shop_id);
  v_rate integer;
  v_sale public.sales;
  v_line jsonb;
  v_item public.items;
  v_qty integer;
  v_price bigint;
  v_cost bigint;
  v_name text;
  v_total bigint := 0;
  v_resolved jsonb := '[]'::jsonb;
  v_cur_paid text;
  v_paid bigint;
  v_chg_cur text;
  v_chg bigint;
begin
  if p_id is null then raise exception 'sale_id_required' using errcode = '22023'; end if;
  if p_currency not in ('USD', 'KHR') then raise exception 'bad_currency' using errcode = '22023'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'empty_sale' using errcode = '22023';
  end if;

  -- Fast path for retries.
  select * into v_sale from public.sales where id = p_id;
  if found then
    if v_sale.shop_id <> p_shop_id then raise exception 'sale_id_conflict' using errcode = '23505'; end if;
    return v_sale;
  end if;

  select coalesce(p_exchange_rate, s.default_exchange_rate) into v_rate
    from public.shops s where s.id = p_shop_id;
  if v_rate is null or v_rate <= 0 then raise exception 'bad_exchange_rate' using errcode = '22023'; end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_qty := (v_line ->> 'qty')::integer;
    if v_qty is null or v_qty <= 0 then raise exception 'bad_qty' using errcode = '22023'; end if;
    if v_line ->> 'item_id' is not null then
      select * into v_item from public.items
        where id = (v_line ->> 'item_id')::uuid and shop_id = p_shop_id;
      if not found then raise exception 'item_not_found' using errcode = '23503'; end if;
      v_name := v_item.name;
      v_price := coalesce((v_line ->> 'unit_price_minor')::bigint,
                          public.convert_minor(v_item.price_minor, v_item.currency, p_currency, v_rate));
      v_cost := public.convert_minor(v_item.cost_minor, v_item.currency, p_currency, v_rate);
    else
      v_name := nullif(btrim(v_line ->> 'name'), '');
      if v_name is null or (v_line ->> 'unit_price_minor') is null then
        raise exception 'custom_line_needs_name_and_price' using errcode = '22023';
      end if;
      v_price := (v_line ->> 'unit_price_minor')::bigint;
      v_cost := coalesce((v_line ->> 'unit_cost_minor')::bigint, 0);
    end if;
    if v_price < 0 then raise exception 'bad_price' using errcode = '22023'; end if;
    v_total := v_total + v_qty * v_price;
    v_resolved := v_resolved || jsonb_build_object(
      'item_id', v_line ->> 'item_id', 'name', v_name, 'qty', v_qty,
      'price', v_price, 'cost', v_cost);
  end loop;

  if p_payment_method = 'cash' then
    v_cur_paid := coalesce(p_currency_paid, p_currency);
    v_paid := coalesce(p_paid_minor, public.convert_minor(v_total, p_currency, v_cur_paid, v_rate));
    v_chg_cur := coalesce(p_change_currency, v_cur_paid);
    v_chg := coalesce(p_change_minor, 0);
    if public.convert_minor(v_paid, v_cur_paid, p_currency, v_rate) < v_total then
      raise exception 'insufficient_payment' using errcode = '22023';
    end if;
  end if;

  insert into public.sales (id, shop_id, created_by, created_at, currency, exchange_rate, total_minor,
                            payment_method, currency_paid, paid_minor, change_currency, change_minor, note)
  values (p_id, p_shop_id, v_uid,
          least(coalesce(p_created_at, now()), now()),   -- offline sales keep their time, never the future
          p_currency, v_rate, v_total, p_payment_method, v_cur_paid, v_paid, v_chg_cur, coalesce(v_chg, 0), p_note)
  on conflict (id) do nothing
  returning * into v_sale;

  if not found then  -- lost a race with a concurrent retry of the same sale
    select * into v_sale from public.sales where id = p_id;
    if v_sale.shop_id <> p_shop_id then raise exception 'sale_id_conflict' using errcode = '23505'; end if;
    return v_sale;
  end if;

  perform set_config('kamrai.stock_reason', 'sale', true);
  perform set_config('kamrai.stock_sale_id', p_id::text, true);
  for v_line in select * from jsonb_array_elements(v_resolved) loop
    insert into public.sale_items (sale_id, shop_id, item_id, name, qty, unit_price_minor, unit_cost_minor)
    values (p_id, p_shop_id, (v_line ->> 'item_id')::uuid, v_line ->> 'name',
            (v_line ->> 'qty')::integer, (v_line ->> 'price')::bigint, (v_line ->> 'cost')::bigint);
    if v_line ->> 'item_id' is not null then
      update public.items set stock_qty = stock_qty - (v_line ->> 'qty')::integer
        where id = (v_line ->> 'item_id')::uuid and track_stock;
    end if;
  end loop;
  perform set_config('kamrai.stock_reason', '', true);
  perform set_config('kamrai.stock_sale_id', '', true);
  return v_sale;
end $$;

create function public.restock_sale(p_sale_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare r record;
begin
  perform set_config('kamrai.stock_reason', p_reason, true);
  perform set_config('kamrai.stock_sale_id', p_sale_id::text, true);
  for r in select item_id, sum(qty)::integer as qty from public.sale_items
           where sale_id = p_sale_id and item_id is not null group by item_id order by item_id loop
    update public.items set stock_qty = stock_qty + r.qty where id = r.item_id and track_stock;
  end loop;
  perform set_config('kamrai.stock_reason', '', true);
  perform set_config('kamrai.stock_sale_id', '', true);
end $$;
revoke execute on function public.restock_sale(uuid, text) from public, anon, authenticated;

-- Void = "this sale was a mistake". Allowed only on the sale's own Phnom Penh day
-- (the day's cash/profit then simply never included it). Later corrections use refund_sale.
create function public.void_sale(p_sale_id uuid, p_reason text default null)
returns public.sales
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sale public.sales;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale_not_found' using errcode = 'P0002'; end if;
  perform public.assert_member(v_sale.shop_id);
  if v_sale.status = 'voided' then return v_sale; end if;           -- idempotent
  if v_sale.status <> 'completed' then raise exception 'sale_is_%', v_sale.status using errcode = '23514'; end if;
  if v_sale.business_date <> (now() at time zone 'Asia/Phnom_Penh')::date then
    raise exception 'void_only_same_day: use refund_sale' using errcode = '23514';
  end if;
  perform public.restock_sale(p_sale_id, 'void');
  update public.sales set status = 'voided', voided_at = now(), void_reason = p_reason
    where id = p_sale_id returning * into v_sale;
  return v_sale;
end $$;

-- Full refund of a completed sale, on any later day. Counted as a refund on the day it happens.
create function public.refund_sale(p_sale_id uuid, p_reason text default null, p_restock boolean default true)
returns public.sales
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sale public.sales;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale_not_found' using errcode = 'P0002'; end if;
  perform public.assert_member(v_sale.shop_id);
  if v_sale.status = 'refunded' then return v_sale; end if;         -- idempotent
  if v_sale.status <> 'completed' then raise exception 'sale_is_%', v_sale.status using errcode = '23514'; end if;
  if p_restock then perform public.restock_sale(p_sale_id, 'refund'); end if;
  update public.sales set status = 'refunded', refunded_at = now(), refund_reason = p_reason,
         refund_restocked = p_restock
    where id = p_sale_id returning * into v_sale;
  return v_sale;
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'public.create_sale(uuid,uuid,text,integer,text,jsonb,text,bigint,text,bigint,timestamptz,text)',
    'public.void_sale(uuid,text)', 'public.refund_sale(uuid,text,boolean)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
