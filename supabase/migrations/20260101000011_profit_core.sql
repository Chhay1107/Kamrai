-- Profit core (IMPLEMENTATION_PLAN.md §4.1–4.2, contract v1).
--  * Unknown cost is NULL, never 0. Existing 0 costs were defaults ("not entered") and become NULL (founder Q2).
--  * Sale lines carry an allocated discount; sales.total_minor = Σ line_net_minor.
--  * Expenses, restock purchases, day reviews, action dismissals, digest log.
--  * Cost and stock change only through logged functions (column-level UPDATE grants on items).

-- ---------------------------------------------------------------- unknown cost = NULL

alter table public.items alter column cost_minor drop not null, alter column cost_minor set default null;
update public.items set cost_minor = null where cost_minor = 0;

alter table public.sale_items alter column unit_cost_minor drop not null, alter column unit_cost_minor drop default;
update public.sale_items set unit_cost_minor = null where unit_cost_minor = 0;
-- line_cost_minor (generated: qty * unit_cost_minor) is now NULL for unknown-cost lines.

-- ---------------------------------------------------------------- line discount

alter table public.sale_items
  add column discount_minor bigint not null default 0,
  add constraint sale_items_discount_check check (discount_minor >= 0 and discount_minor <= qty * unit_price_minor),
  add column line_net_minor bigint generated always as (qty * unit_price_minor - discount_minor) stored;

-- Sale lines are history: the only allowed change is filling an unknown cost (backfill_sale_costs).
create function public.sale_items_guard_update() returns trigger language plpgsql as $$
begin
  if (new.id, new.sale_id, new.shop_id, new.item_id, new.name, new.qty, new.unit_price_minor, new.discount_minor)
     is distinct from
     (old.id, old.sale_id, old.shop_id, old.item_id, old.name, old.qty, old.unit_price_minor, old.discount_minor)
     or (old.unit_cost_minor is not null and new.unit_cost_minor is distinct from old.unit_cost_minor)
     or new.unit_cost_minor is null and old.unit_cost_minor is not null then
    raise exception 'sale lines are immutable; only an unknown cost may be filled' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger sale_items_guard before update on public.sale_items
  for each row execute function public.sale_items_guard_update();

-- ---------------------------------------------------------------- stock & cost logging

alter table public.stock_movements drop constraint stock_movements_reason_check;
alter table public.stock_movements add constraint stock_movements_reason_check
  check (reason in ('initial', 'sale', 'void', 'refund', 'adjustment', 'purchase'));

create table public.item_cost_log (
  id bigint generated always as identity primary key,
  shop_id uuid not null,
  item_id uuid not null,
  old_cost_minor bigint,
  new_cost_minor bigint,
  source text not null check (source in ('setup', 'manual', 'restock', 'backfill')),
  reason text check (length(reason) <= 200),
  sale_item_count integer,
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (shop_id, item_id) references public.items (shop_id, id)
);
create index item_cost_log_item_idx on public.item_cost_log (item_id, created_at);

-- Our functions set kamrai.cost_source / kamrai.cost_reason (transaction-local) first.
create function public.log_cost_change() returns trigger language plpgsql
  security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.cost_minor is null then return null; end if;
  elsif new.cost_minor is not distinct from old.cost_minor then
    return null;
  end if;
  insert into public.item_cost_log (shop_id, item_id, old_cost_minor, new_cost_minor, source, reason, created_by)
  values (new.shop_id, new.id, case when tg_op = 'UPDATE' then old.cost_minor end, new.cost_minor,
          coalesce(nullif(current_setting('kamrai.cost_source', true), ''),
                   case when tg_op = 'INSERT' then 'setup' else 'manual' end),
          nullif(current_setting('kamrai.cost_reason', true), ''), auth.uid());
  return null;
end $$;
create trigger items_cost_log after insert or update of cost_minor on public.items
  for each row execute function public.log_cost_change();
create trigger item_cost_log_no_delete before delete on public.item_cost_log
  for each row execute function public.forbid_delete();

-- ---------------------------------------------------------------- new tables

create table public.expenses (
  id uuid primary key,                       -- client-generated: offline retries are idempotent
  shop_id uuid not null references public.shops (id),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 1000000000000),
  currency text not null check (currency in ('USD', 'KHR')),
  category text not null check (category in
    ('transportation', 'rent', 'electricity', 'packaging', 'other', 'owner_withdrawal')),
  expense_date date not null,
  note text check (length(note) <= 200),
  created_by uuid references public.app_users (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz
);
create index expenses_shop_date_idx on public.expenses (shop_id, expense_date);
create trigger expenses_no_delete before delete on public.expenses
  for each row execute function public.forbid_delete();

create table public.stock_purchases (
  id uuid primary key,                       -- client-generated
  shop_id uuid not null,
  item_id uuid not null,
  qty integer not null check (qty > 0 and qty <= 100000),
  total_cost_minor bigint not null check (total_cost_minor >= 0 and total_cost_minor <= 1000000000000),
  currency text not null check (currency in ('USD', 'KHR')),
  unit_cost_after_minor bigint,              -- item cost after this purchase (NULL = still unknown)
  stock_after integer not null,
  note text check (length(note) <= 200),
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (shop_id, item_id) references public.items (shop_id, id)
);
create index stock_purchases_item_idx on public.stock_purchases (item_id, created_at);
create trigger stock_purchases_no_delete before delete on public.stock_purchases
  for each row execute function public.forbid_delete();

create table public.day_reviews (
  shop_id uuid not null references public.shops (id),
  business_date date not null,
  confirmed_at timestamptz not null default now(),
  confirmed_by uuid references public.app_users (id),
  no_missing_expenses boolean not null,
  primary key (shop_id, business_date)
);

create table public.action_dismissals (
  shop_id uuid not null references public.shops (id),
  kind text not null check (kind in ('price_below_cost', 'loss_sales', 'negative_stock', 'day_unreviewed')),
  subject_id text not null check (length(subject_id) <= 64),
  dismissed_until timestamptz not null,
  dismissed_by uuid references public.app_users (id),
  primary key (shop_id, kind, subject_id)
);

create table public.digest_log (
  shop_id uuid not null references public.shops (id),
  business_date date not null,
  attempts integer not null default 0,
  sent_at timestamptz,
  last_error text,
  primary key (shop_id, business_date)
);

alter table public.shops add column digest_enabled boolean not null default true;

-- ---------------------------------------------------------------- RLS & grants

alter table public.item_cost_log enable row level security;
alter table public.expenses enable row level security;
alter table public.stock_purchases enable row level security;
alter table public.day_reviews enable row level security;
alter table public.action_dismissals enable row level security;
alter table public.digest_log enable row level security;
revoke all on public.item_cost_log, public.expenses, public.stock_purchases, public.day_reviews,
  public.action_dismissals, public.digest_log from public, anon, authenticated;

grant select on public.item_cost_log, public.expenses, public.stock_purchases, public.day_reviews,
  public.action_dismissals to authenticated;
create policy item_cost_log_read on public.item_cost_log for select to authenticated using (public.is_shop_member(shop_id));
create policy expenses_read on public.expenses for select to authenticated using (public.is_shop_member(shop_id));
create policy stock_purchases_read on public.stock_purchases for select to authenticated using (public.is_shop_member(shop_id));
create policy day_reviews_read on public.day_reviews for select to authenticated using (public.is_shop_member(shop_id));
create policy action_dismissals_read on public.action_dismissals for select to authenticated using (public.is_shop_member(shop_id));
-- digest_log: service role only (no policy, no grant).

-- Items: cost and stock only via set_item_cost / adjust_stock / restock_item (always logged).
revoke update on public.items from authenticated;
grant update (name, price_minor, low_stock_threshold, track_stock, active, aliases) on public.items to authenticated;

-- ---------------------------------------------------------------- helpers

create function public.pp_today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Phnom_Penh')::date
$$;

-- Largest-remainder split of p_discount over p_gross (proportional; ties go to the earlier line).
-- Σ result = p_discount exactly. Requires 0 <= p_discount <= Σ p_gross.
create function public.allocate_discount(p_gross bigint[], p_discount bigint) returns bigint[]
language plpgsql immutable as $$
declare
  v_total numeric := 0; v_out bigint[] := '{}'; v_left bigint := p_discount; i integer; r record;
begin
  for i in 1 .. coalesce(array_length(p_gross, 1), 0) loop v_total := v_total + p_gross[i]; end loop;
  if p_discount = 0 or v_total = 0 then
    return array_fill(0::bigint, array[coalesce(array_length(p_gross, 1), 0)]);
  end if;
  for i in 1 .. array_length(p_gross, 1) loop
    v_out := v_out || floor(p_discount::numeric * p_gross[i] / v_total)::bigint;
    v_left := v_left - v_out[i];
  end loop;
  for r in
    select g.i from generate_subscripts(p_gross, 1) as g (i)
    order by (p_discount::numeric * p_gross[g.i] / v_total) - floor(p_discount::numeric * p_gross[g.i] / v_total) desc, g.i
    limit v_left
  loop
    v_out[r.i] := v_out[r.i] + 1;
  end loop;
  return v_out;
end $$;

-- Weighted-average unit cost after a purchase, half-up to the minor unit (NULL = unknown).
create function public.weighted_average_cost(p_old_stock integer, p_old_cost bigint, p_qty integer, p_total bigint)
returns bigint language sql immutable as $$
  select case
    when p_old_stock <= 0 then round(p_total::numeric / p_qty)::bigint
    when p_old_cost is null then null
    else round((p_old_stock::numeric * p_old_cost + p_total) / (p_old_stock + p_qty))::bigint
  end
$$;

-- ---------------------------------------------------------------- create_sale (adds p_discount_minor; unknown cost stays NULL)

drop function public.create_sale(uuid, uuid, text, integer, text, jsonb, text, bigint, text, bigint, timestamptz, text);

-- p_lines: [{"item_id": uuid, "qty": int, "unit_price_minor": bigint?}   -- catalogue item
--           {"name": text, "qty": int, "unit_price_minor": bigint, "unit_cost_minor": bigint?}] -- custom line
-- p_discount_minor: sale-level discount, split over lines by largest remainder.
-- Idempotent on p_id: a retry returns the original sale and changes no stock. Stock may go negative.
create function public.create_sale(
  p_id uuid, p_shop_id uuid, p_currency text, p_exchange_rate integer,
  p_payment_method text, p_lines jsonb,
  p_currency_paid text default null, p_paid_minor bigint default null,
  p_change_currency text default null, p_change_minor bigint default null,
  p_created_at timestamptz default null, p_note text default null,
  p_discount_minor bigint default null)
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
  v_gross bigint := 0;
  v_discount bigint := coalesce(p_discount_minor, 0);
  v_total bigint;
  v_grosses bigint[] := '{}';
  v_alloc bigint[];
  v_resolved jsonb := '[]'::jsonb;
  v_cur_paid text;
  v_paid bigint;
  v_chg_cur text;
  v_chg bigint;
  i integer := 0;
begin
  if p_id is null then raise exception 'sale_id_required' using errcode = '22023'; end if;
  if p_currency not in ('USD', 'KHR') then raise exception 'bad_currency' using errcode = '22023'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'empty_sale' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 200 then raise exception 'too_many_lines' using errcode = '22023'; end if;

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
    if v_qty is null or v_qty <= 0 or v_qty > 100000 then raise exception 'bad_qty' using errcode = '22023'; end if;
    if v_line ->> 'item_id' is not null then
      select * into v_item from public.items
        where id = (v_line ->> 'item_id')::uuid and shop_id = p_shop_id;
      if not found then raise exception 'item_not_found' using errcode = '23503'; end if;
      v_name := v_item.name;
      v_price := coalesce((v_line ->> 'unit_price_minor')::bigint,
                          public.convert_minor(v_item.price_minor, v_item.currency, p_currency, v_rate));
      v_cost := public.convert_minor(v_item.cost_minor, v_item.currency, p_currency, v_rate);   -- NULL stays NULL
    else
      v_name := nullif(btrim(v_line ->> 'name'), '');
      if v_name is null or (v_line ->> 'unit_price_minor') is null then
        raise exception 'custom_line_needs_name_and_price' using errcode = '22023';
      end if;
      v_price := (v_line ->> 'unit_price_minor')::bigint;
      v_cost := (v_line ->> 'unit_cost_minor')::bigint;                                        -- omitted = unknown
      if v_cost is not null and (v_cost < 0 or v_cost > 1000000000000) then
        raise exception 'bad_amount' using errcode = '22023';
      end if;
    end if;
    if v_price < 0 or v_price > 1000000000000 then raise exception 'bad_price' using errcode = '22023'; end if;
    v_gross := v_gross + v_qty * v_price;
    v_grosses := v_grosses || (v_qty * v_price);
    v_resolved := v_resolved || jsonb_build_object(
      'item_id', v_line ->> 'item_id', 'name', v_name, 'qty', v_qty,
      'price', v_price, 'cost', v_cost);
  end loop;

  if v_discount < 0 or v_discount > v_gross then
    raise exception 'discount_exceeds_total' using errcode = '22023';
  end if;
  v_alloc := public.allocate_discount(v_grosses, v_discount);
  v_total := v_gross - v_discount;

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
    i := i + 1;
    insert into public.sale_items (sale_id, shop_id, item_id, name, qty, unit_price_minor, unit_cost_minor, discount_minor)
    values (p_id, p_shop_id, (v_line ->> 'item_id')::uuid, v_line ->> 'name',
            (v_line ->> 'qty')::integer, (v_line ->> 'price')::bigint, (v_line ->> 'cost')::bigint, v_alloc[i]);
    if v_line ->> 'item_id' is not null then
      update public.items set stock_qty = stock_qty - (v_line ->> 'qty')::integer
        where id = (v_line ->> 'item_id')::uuid and track_stock;
    end if;
  end loop;
  perform set_config('kamrai.stock_reason', '', true);
  perform set_config('kamrai.stock_sale_id', '', true);
  return v_sale;
end $$;

-- ---------------------------------------------------------------- expenses

create function public.add_expense(
  p_id uuid, p_shop_id uuid, p_amount_minor bigint, p_currency text, p_category text,
  p_expense_date date default null, p_note text default null)
returns public.expenses
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_member(p_shop_id); v_row public.expenses; v_date date := coalesce(p_expense_date, public.pp_today());
begin
  if p_id is null then raise exception 'id_required' using errcode = '22023'; end if;
  select * into v_row from public.expenses where id = p_id;
  if found then
    if v_row.shop_id <> p_shop_id then raise exception 'id_conflict' using errcode = '23505'; end if;
    return v_row;
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 1000000000000 then
    raise exception 'bad_amount' using errcode = '22023';
  end if;
  if p_currency is null or p_currency not in ('USD', 'KHR') then raise exception 'bad_currency' using errcode = '22023'; end if;
  if p_category is null or p_category not in ('transportation', 'rent', 'electricity', 'packaging', 'other', 'owner_withdrawal') then
    raise exception 'bad_category' using errcode = '22023';
  end if;
  if v_date > public.pp_today() then raise exception 'future_date' using errcode = '22023'; end if;
  if length(p_note) > 200 then raise exception 'text_too_long' using errcode = '22023'; end if;
  insert into public.expenses (id, shop_id, amount_minor, currency, category, expense_date, note, created_by)
  values (p_id, p_shop_id, p_amount_minor, p_currency, p_category, v_date, nullif(btrim(p_note), ''), v_uid)
  on conflict (id) do nothing
  returning * into v_row;
  if not found then
    select * into v_row from public.expenses where id = p_id;
    if v_row.shop_id <> p_shop_id then raise exception 'id_conflict' using errcode = '23505'; end if;
  end if;
  return v_row;
end $$;

create function public.void_expense(p_id uuid) returns public.expenses
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_row public.expenses;
begin
  select * into v_row from public.expenses where id = p_id for update;
  if not found then raise exception 'expense_not_found' using errcode = 'P0002'; end if;
  perform public.assert_member(v_row.shop_id);
  if v_row.voided_at is null then
    update public.expenses set voided_at = now() where id = p_id returning * into v_row;
  end if;
  return v_row;
end $$;

-- ---------------------------------------------------------------- cost & stock

-- Lock an item of a shop the caller belongs to.
create function public.lock_member_item(p_item_id uuid) returns public.items
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_item public.items;
begin
  select * into v_item from public.items where id = p_item_id for update;
  if not found then raise exception 'item_not_found' using errcode = '23503'; end if;
  perform public.assert_member(v_item.shop_id);
  return v_item;
end $$;
revoke execute on function public.lock_member_item(uuid) from public, anon, authenticated;

-- Restock: quantity + TOTAL cost (in the item's currency). Weighted-average cost; never an operating expense.
-- An item that did not track stock starts tracking at the purchased quantity.
create function public.restock_item(p_id uuid, p_item_id uuid, p_qty integer, p_total_cost_minor bigint,
  p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_item public.items; v_p public.stock_purchases; v_old_stock integer; v_cost bigint; v_stock integer;
begin
  if p_id is null then raise exception 'id_required' using errcode = '22023'; end if;
  v_item := public.lock_member_item(p_item_id);
  select * into v_p from public.stock_purchases where id = p_id;
  if found then
    if v_p.item_id <> p_item_id then raise exception 'id_conflict' using errcode = '23505'; end if;
    return jsonb_build_object('purchase_id', v_p.id, 'item_id', v_p.item_id,
      'stock_qty', v_item.stock_qty, 'cost_minor', v_item.cost_minor);
  end if;
  if p_qty is null or p_qty <= 0 or p_qty > 100000 then raise exception 'bad_qty' using errcode = '22023'; end if;
  if p_total_cost_minor is null or p_total_cost_minor < 0 or p_total_cost_minor > 1000000000000 then
    raise exception 'bad_amount' using errcode = '22023';
  end if;
  if length(p_note) > 200 then raise exception 'text_too_long' using errcode = '22023'; end if;

  v_old_stock := case when v_item.track_stock then v_item.stock_qty else 0 end;
  v_cost := public.weighted_average_cost(v_old_stock, v_item.cost_minor, p_qty, p_total_cost_minor);
  v_stock := v_old_stock + p_qty;

  perform set_config('kamrai.stock_reason', 'purchase', true);
  perform set_config('kamrai.cost_source', 'restock', true);
  update public.items set stock_qty = v_stock, track_stock = true, cost_minor = v_cost where id = p_item_id;
  perform set_config('kamrai.stock_reason', '', true);
  perform set_config('kamrai.cost_source', '', true);

  insert into public.stock_purchases (id, shop_id, item_id, qty, total_cost_minor, currency, unit_cost_after_minor,
                                      stock_after, note, created_by)
  values (p_id, v_item.shop_id, p_item_id, p_qty, p_total_cost_minor, v_item.currency, v_cost, v_stock,
          nullif(btrim(p_note), ''), auth.uid());
  return jsonb_build_object('purchase_id', p_id, 'item_id', p_item_id, 'stock_qty', v_stock, 'cost_minor', v_cost);
end $$;

-- Set (or clear to unknown = NULL) the cost used for FUTURE sales. Past sales keep their snapshot.
create function public.set_item_cost(p_item_id uuid, p_cost_minor bigint, p_reason text default null)
returns public.items
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_item public.items;
begin
  v_item := public.lock_member_item(p_item_id);
  if p_cost_minor is not null and (p_cost_minor < 0 or p_cost_minor > 1000000000000) then
    raise exception 'bad_amount' using errcode = '22023';
  end if;
  if length(p_reason) > 200 then raise exception 'text_too_long' using errcode = '22023'; end if;
  perform set_config('kamrai.cost_source', 'manual', true);
  perform set_config('kamrai.cost_reason', coalesce(p_reason, ''), true);
  update public.items set cost_minor = p_cost_minor where id = p_item_id returning * into v_item;
  perform set_config('kamrai.cost_source', '', true);
  perform set_config('kamrai.cost_reason', '', true);
  return v_item;
end $$;

-- Stock count correction: set the counted quantity (logged as 'adjustment'); starts tracking stock.
create function public.adjust_stock(p_item_id uuid, p_new_qty integer) returns public.items
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_item public.items;
begin
  v_item := public.lock_member_item(p_item_id);
  if p_new_qty is null or p_new_qty < 0 or p_new_qty > 1000000 then raise exception 'bad_qty' using errcode = '22023'; end if;
  perform set_config('kamrai.stock_reason', 'adjustment', true);
  update public.items set stock_qty = p_new_qty, track_stock = true where id = p_item_id returning * into v_item;
  perform set_config('kamrai.stock_reason', '', true);
  return v_item;
end $$;

-- Fill an UNKNOWN cost on past sale lines the owner selected. p_cost_minor is in the item's currency and is
-- converted at each sale's saved rate. A known cost is never overwritten. Owner only.
create function public.backfill_sale_costs(p_item_id uuid, p_cost_minor bigint, p_sale_item_ids uuid[])
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_item public.items; v_n integer;
begin
  select * into v_item from public.items where id = p_item_id;
  if not found then raise exception 'item_not_found' using errcode = '23503'; end if;
  perform public.assert_owner(v_item.shop_id);
  if p_cost_minor is null or p_cost_minor < 0 or p_cost_minor > 1000000000000 then
    raise exception 'bad_amount' using errcode = '22023';
  end if;
  if p_sale_item_ids is null or cardinality(p_sale_item_ids) = 0 then raise exception 'no_lines' using errcode = '22023'; end if;
  if cardinality(p_sale_item_ids) > 1000 then raise exception 'too_many_lines' using errcode = '22023'; end if;

  update public.sale_items si
     set unit_cost_minor = public.convert_minor(p_cost_minor, v_item.currency, s.currency, s.exchange_rate)
    from public.sales s
   where s.id = si.sale_id and si.shop_id = v_item.shop_id and si.item_id = p_item_id
     and si.unit_cost_minor is null and si.id = any (p_sale_item_ids);
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into public.item_cost_log (shop_id, item_id, old_cost_minor, new_cost_minor, source, sale_item_count, created_by)
    values (v_item.shop_id, p_item_id, null, p_cost_minor, 'backfill', v_n, auth.uid());
  end if;
  return jsonb_build_object('updated', v_n);
end $$;

-- ---------------------------------------------------------------- review, dismissals, digest settings

create function public.confirm_day(p_shop_id uuid, p_date date, p_no_missing_expenses boolean)
returns public.day_reviews
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_member(p_shop_id); v_row public.day_reviews;
begin
  if p_date is null or p_date > public.pp_today() then raise exception 'future_date' using errcode = '22023'; end if;
  if p_no_missing_expenses is null then raise exception 'bad_input' using errcode = '22023'; end if;
  insert into public.day_reviews (shop_id, business_date, confirmed_by, no_missing_expenses)
  values (p_shop_id, p_date, v_uid, p_no_missing_expenses)
  on conflict (shop_id, business_date) do update
    set confirmed_at = now(), confirmed_by = excluded.confirmed_by, no_missing_expenses = excluded.no_missing_expenses
  returning * into v_row;
  return v_row;
end $$;

-- 7-day dismissal. 'missing_cost' is not dismissable (it decides whether profit is complete).
create function public.dismiss_action(p_shop_id uuid, p_kind text, p_subject_id text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_member(p_shop_id);
begin
  if p_kind is null or p_kind not in ('price_below_cost', 'loss_sales', 'negative_stock', 'day_unreviewed') then
    raise exception 'not_dismissable' using errcode = '22023';
  end if;
  if p_subject_id is null or length(p_subject_id) > 64 then raise exception 'bad_input' using errcode = '22023'; end if;
  insert into public.action_dismissals (shop_id, kind, subject_id, dismissed_until, dismissed_by)
  values (p_shop_id, p_kind, p_subject_id, now() + interval '7 days', v_uid)
  on conflict (shop_id, kind, subject_id) do update
    set dismissed_until = excluded.dismissed_until, dismissed_by = excluded.dismissed_by;
end $$;

create function public.set_digest(p_shop_id uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner(p_shop_id);
  if p_enabled is null then raise exception 'bad_input' using errcode = '22023'; end if;
  update public.shops set digest_enabled = p_enabled where id = p_shop_id;
end $$;

-- ---------------------------------------------------------------- onboarding items: optional cost + opening stock

-- p_items: [{"id": uuid, "name": text, "price_minor": int, "cost_minor": int|null?, "stock_qty": int?}]
-- cost_minor omitted/null = unknown. stock_qty given = the item tracks stock from that opening quantity.
create or replace function public.save_onboarding_items(p_shop_id uuid, p_items jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_owner(p_shop_id); v_cur text; v_row jsonb; v_ids uuid[] := '{}'; v_id uuid;
        v_name text; v_price bigint; v_cost bigint; v_stock integer;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'bad_items' using errcode = '22023'; end if;
  if jsonb_array_length(p_items) < 3 then raise exception 'min_3_items' using errcode = '22023'; end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'too_many_items' using errcode = '22023'; end if;
  select base_currency into v_cur from public.shops where id = p_shop_id;
  perform set_config('kamrai.cost_source', 'setup', true);

  for v_row in select * from jsonb_array_elements(p_items) loop
    v_id := (v_row ->> 'id')::uuid;
    v_name := btrim(coalesce(v_row ->> 'name', ''));
    v_price := (v_row ->> 'price_minor')::bigint;
    v_cost := (v_row ->> 'cost_minor')::bigint;
    v_stock := (v_row ->> 'stock_qty')::integer;
    if length(v_name) < 1 or length(v_name) > 80 then raise exception 'bad_item_name' using errcode = '22023'; end if;
    if v_price is null or v_price < 0 or v_price > 1000000000 then raise exception 'bad_item_price' using errcode = '22023'; end if;
    if v_cost is not null and (v_cost < 0 or v_cost > 1000000000) then raise exception 'bad_item_cost' using errcode = '22023'; end if;
    if v_stock is not null and (v_stock < 0 or v_stock > 1000000) then raise exception 'bad_item_stock' using errcode = '22023'; end if;
    if exists (select 1 from public.items where id = v_id and shop_id <> p_shop_id) then
      raise exception 'item_id_conflict' using errcode = '23505';
    end if;
    insert into public.items (id, shop_id, name, currency, price_minor, cost_minor, stock_qty, track_stock, active)
    values (v_id, p_shop_id, v_name, v_cur, v_price, v_cost, coalesce(v_stock, 0), v_stock is not null, true)
    on conflict (id) do update set name = excluded.name, price_minor = excluded.price_minor,
      cost_minor = excluded.cost_minor,
      stock_qty = case when v_stock is null then public.items.stock_qty else excluded.stock_qty end,
      track_stock = public.items.track_stock or excluded.track_stock,
      active = true, updated_at = now();
    v_ids := v_ids || v_id;
  end loop;
  perform set_config('kamrai.cost_source', '', true);
  update public.items set active = false, updated_at = now() where shop_id = p_shop_id and active and id <> all (v_ids);
  return cardinality(v_ids);
end $$;

-- ---------------------------------------------------------------- grants

do $$ declare f text; begin
  foreach f in array array[
    'public.create_sale(uuid,uuid,text,integer,text,jsonb,text,bigint,text,bigint,timestamptz,text,bigint)',
    'public.add_expense(uuid,uuid,bigint,text,text,date,text)', 'public.void_expense(uuid)',
    'public.restock_item(uuid,uuid,integer,bigint,text)', 'public.set_item_cost(uuid,bigint,text)',
    'public.adjust_stock(uuid,integer)', 'public.backfill_sale_costs(uuid,bigint,uuid[])',
    'public.confirm_day(uuid,date,boolean)', 'public.dismiss_action(uuid,text,text)',
    'public.set_digest(uuid,boolean)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke execute on function public.allocate_discount(bigint[], bigint), public.weighted_average_cost(integer, bigint, integer, bigint),
  public.pp_today(), public.log_cost_change(), public.sale_items_guard_update() from public, anon;
