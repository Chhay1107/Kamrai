-- Kamrai core schema. Money = integer minor units (USD cents, KHR riel).
-- exchange_rate = riel per 1 USD (integer).

create table public.plans (
  id text primary key check (id in ('free', 'plus', 'pro')),
  name text not null,
  price_usd_cents integer not null check (price_usd_cents >= 0)
);
insert into public.plans (id, name, price_usd_cents) values
  ('free', 'Free', 0), ('plus', 'Plus', 500), ('pro', 'Pro', 1200);

create table public.app_users (
  id uuid primary key references auth.users (id) on delete cascade,
  telegram_id bigint not null unique,
  first_name text,
  username text,
  language text not null default 'km' check (language in ('km', 'en')),
  created_at timestamptz not null default now()
);

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  owner_id uuid not null references public.app_users (id),
  join_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  plan text not null default 'plus' references public.plans (id),
  -- New shops start on a 30-day Plus trial; after plan_expires_at they are Free.
  plan_expires_at timestamptz not null default (now() + interval '30 days'),
  default_exchange_rate integer not null default 4100 check (default_exchange_rate > 0),
  created_at timestamptz not null default now()
);

create table public.shop_members (
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid not null references public.app_users (id) on delete cascade,
  role text not null default 'staff' check (role in ('owner', 'staff')),
  joined_at timestamptz not null default now(),
  primary key (shop_id, user_id)
);
create index shop_members_user_idx on public.shop_members (user_id);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  currency text not null default 'USD' check (currency in ('USD', 'KHR')),
  price_minor bigint not null check (price_minor >= 0),
  cost_minor bigint not null default 0 check (cost_minor >= 0),
  stock_qty integer not null default 0,
  track_stock boolean not null default true,
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, id)
);
create index items_shop_idx on public.items (shop_id) where active;

create table public.sales (
  id uuid primary key,                      -- client-generated: retries are idempotent
  shop_id uuid not null references public.shops (id),
  created_by uuid references public.app_users (id),
  created_at timestamptz not null default now(),
  business_date date generated always as ((created_at at time zone 'Asia/Phnom_Penh')::date) stored,
  currency text not null check (currency in ('USD', 'KHR')),
  exchange_rate integer not null check (exchange_rate > 0),
  total_minor bigint not null check (total_minor >= 0),
  payment_method text not null default 'cash' check (payment_method in ('cash', 'khqr', 'other')),
  -- Cash tendered / change given (either currency; change may be in a different currency than paid).
  currency_paid text check (currency_paid in ('USD', 'KHR')),
  paid_minor bigint check (paid_minor >= 0),
  change_currency text check (change_currency in ('USD', 'KHR')),
  change_minor bigint not null default 0 check (change_minor >= 0),
  status text not null default 'completed' check (status in ('completed', 'voided', 'refunded')),
  voided_at timestamptz,
  void_reason text,
  refunded_at timestamptz,
  refund_reason text,
  refund_restocked boolean,
  refund_business_date date generated always as ((refunded_at at time zone 'Asia/Phnom_Penh')::date) stored,
  note text,
  unique (shop_id, id),
  check (payment_method <> 'cash' or (currency_paid is not null and paid_minor is not null and change_currency is not null)),
  check ((status = 'voided') = (voided_at is not null)),
  check ((status = 'refunded') = (refunded_at is not null))
);
create index sales_shop_day_idx on public.sales (shop_id, business_date);
create index sales_shop_refund_day_idx on public.sales (shop_id, refund_business_date) where refunded_at is not null;

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null,
  shop_id uuid not null,
  item_id uuid,                              -- null = custom line
  name text not null,                        -- snapshot
  qty integer not null check (qty > 0),
  unit_price_minor bigint not null check (unit_price_minor >= 0),  -- snapshot, in sale currency
  unit_cost_minor bigint not null default 0 check (unit_cost_minor >= 0), -- snapshot, in sale currency
  line_total_minor bigint generated always as (qty * unit_price_minor) stored,
  line_cost_minor bigint generated always as (qty * unit_cost_minor) stored,
  foreign key (shop_id, sale_id) references public.sales (shop_id, id),
  foreign key (shop_id, item_id) references public.items (shop_id, id)
);
create index sale_items_sale_idx on public.sale_items (sale_id);

create table public.stock_movements (
  id bigint generated always as identity primary key,
  shop_id uuid not null,
  item_id uuid not null,
  delta integer not null check (delta <> 0),
  reason text not null check (reason in ('initial', 'sale', 'void', 'refund', 'adjustment')),
  sale_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (shop_id, item_id) references public.items (shop_id, id),
  foreign key (shop_id, sale_id) references public.sales (shop_id, id)
);
create index stock_movements_item_idx on public.stock_movements (item_id, created_at);

create table public.cash_closings (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  business_date date not null,
  expected_usd_minor bigint not null,
  expected_khr_minor bigint not null,
  counted_usd_minor bigint not null check (counted_usd_minor >= 0),
  counted_khr_minor bigint not null check (counted_khr_minor >= 0),
  diff_usd_minor bigint generated always as (counted_usd_minor - expected_usd_minor) stored,
  diff_khr_minor bigint generated always as (counted_khr_minor - expected_khr_minor) stored,
  note text,
  closed_by uuid references public.app_users (id),
  closed_at timestamptz not null default now(),
  unique (shop_id, business_date)
);

-- ---------------------------------------------------------------- triggers

create function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger items_touch before update on public.items
  for each row execute function public.touch_updated_at();

-- Every change to items.stock_qty is written to stock_movements, whoever makes it.
-- Our functions set kamrai.stock_reason / kamrai.stock_sale_id (transaction-local) first.
create function public.log_stock_change() returns trigger language plpgsql
  security definer set search_path = public, pg_temp as $$
declare
  v_delta integer;
  v_reason text;
  v_sale uuid;
begin
  if tg_op = 'INSERT' then
    v_delta := new.stock_qty; v_reason := 'initial';
  else
    v_delta := new.stock_qty - old.stock_qty;
    v_reason := coalesce(nullif(current_setting('kamrai.stock_reason', true), ''), 'adjustment');
  end if;
  if v_delta = 0 then return null; end if;
  v_sale := nullif(current_setting('kamrai.stock_sale_id', true), '')::uuid;
  insert into public.stock_movements (shop_id, item_id, delta, reason, sale_id, created_by)
  values (new.shop_id, new.id, v_delta, v_reason,
          case when v_reason in ('sale', 'void', 'refund') then v_sale end, auth.uid());
  return null;
end $$;
create trigger items_stock_log after insert or update of stock_qty on public.items
  for each row execute function public.log_stock_change();

-- Sales are never deleted, and only status fields may change.
create function public.forbid_delete() returns trigger language plpgsql as $$
begin raise exception 'rows in % cannot be deleted; void or refund instead', tg_table_name
  using errcode = '42501'; end $$;
create trigger sales_no_delete before delete on public.sales
  for each row execute function public.forbid_delete();
create trigger sale_items_no_delete before delete on public.sale_items
  for each row execute function public.forbid_delete();
create trigger stock_movements_no_delete before delete on public.stock_movements
  for each row execute function public.forbid_delete();

create function public.sales_guard_update() returns trigger language plpgsql as $$
begin
  if (new.id, new.shop_id, new.created_at, new.created_by, new.currency, new.exchange_rate,
      new.total_minor, new.payment_method, new.currency_paid, new.paid_minor,
      new.change_currency, new.change_minor)
     is distinct from
     (old.id, old.shop_id, old.created_at, old.created_by, old.currency, old.exchange_rate,
      old.total_minor, old.payment_method, old.currency_paid, old.paid_minor,
      old.change_currency, old.change_minor) then
    raise exception 'sale money fields are immutable' using errcode = '42501';
  end if;
  if old.status <> 'completed' and new.status is distinct from old.status then
    raise exception 'sale is already %', old.status using errcode = '23514';
  end if;
  return new;
end $$;
create trigger sales_guard before update on public.sales
  for each row execute function public.sales_guard_update();
