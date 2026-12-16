-- Capture to Entries (pitch MVP): a photo of a handwritten bookkeeping page becomes DRAFT entries;
-- only the owner's explicit Save in the Mini App turns them into real sales and expenses.
--
-- Rules this migration enforces:
--  * The AI never writes money: the bot (service role) stores its extraction in capture_imports only.
--  * capture_save is the one path to real records, through the existing create_sale / add_expense.
--  * One import is saved at most once: the row is locked, and a completed import returns its stored result.
--  * Historical records never change current stock: capture_save sets a transaction-local flag that
--    create_sale honours. Clients cannot set it (PostgREST exposes no set_config).
--  * The notebook photo lives in a private bucket under <shop_id>/, readable only by that shop's members.

-- ---------------------------------------------------------------- create_sale: same signature, one change

create or replace function public.create_sale(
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
        where id = (v_line ->> 'item_id')::uuid and track_stock
          -- Capture to Entries: historical notebook records never change today's stock (set by capture_save only).
          and coalesce(current_setting('kamrai.capture_no_stock', true), '') <> 'on';
    end if;
  end loop;
  perform set_config('kamrai.stock_reason', '', true);
  perform set_config('kamrai.stock_sale_id', '', true);
  return v_sale;
end $$;


-- ---------------------------------------------------------------- imports

create table public.capture_imports (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  user_id uuid not null references public.app_users (id),
  file_unique_id text not null check (length(file_unique_id) between 1 and 128),
  photo_sha256 text not null check (photo_sha256 ~ '^[0-9a-f]{64}$'),
  photo_path text check (photo_path is null or length(photo_path) <= 200),
  -- processing -> ready | empty | unreadable | failed ;  ready -> completed | cancelled ;  failed/unreadable -> processing (retry)
  status text not null default 'processing'
    check (status in ('processing', 'ready', 'empty', 'unreadable', 'failed', 'completed', 'cancelled')),
  extracted jsonb check (extracted is null or jsonb_typeof(extracted) = 'object'),   -- AI draft; never money of record
  entry_count integer not null default 0 check (entry_count >= 0),
  review_count integer not null default 0 check (review_count >= 0),
  model text check (model is null or length(model) <= 64),
  usage jsonb check (usage is null or jsonb_typeof(usage) = 'object'),
  error_code text check (error_code is null or length(error_code) <= 64),
  attempts integer not null default 1 check (attempts >= 1),
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),            -- what capture_save created
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check ((status = 'completed') = (result is not null and completed_at is not null)),
  unique (shop_id, photo_sha256)
);
create index capture_imports_shop_idx on public.capture_imports (shop_id, created_at desc);
create index capture_imports_file_idx on public.capture_imports (shop_id, file_unique_id);
create trigger capture_imports_touch before update on public.capture_imports
  for each row execute function public.touch_updated_at();

alter table public.capture_imports enable row level security;
revoke all on public.capture_imports from public, anon, authenticated;
grant select on public.capture_imports to authenticated;
create policy capture_imports_read on public.capture_imports for select to authenticated
  using (public.is_shop_member(shop_id));

-- ---------------------------------------------------------------- bot side (service role only)

-- The Telegram user's owned shop and its active products (exact-name matching happens in the app).
-- NULL = unknown Telegram user. shop_id NULL = no shop they own (the pilot is owner-only).
create function public.capture_context(p_telegram_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_user public.app_users; v_shop public.shops;
begin
  select * into v_user from public.app_users where telegram_id = p_telegram_id;
  if not found then return null; end if;
  select s.* into v_shop from public.shop_members m join public.shops s on s.id = m.shop_id
    where m.user_id = v_user.id and m.role = 'owner' and s.onboarding_completed_at is not null
    order by m.joined_at limit 1;
  if not found then
    return jsonb_build_object('user_id', v_user.id, 'language', v_user.language, 'shop_id', null);
  end if;
  return jsonb_build_object(
    'user_id', v_user.id, 'language', v_shop.language, 'shop_id', v_shop.id, 'shop_name', v_shop.name,
    'base_currency', v_shop.base_currency, 'business_date', public.pp_today(),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'name_km', i.name_km, 'currency', i.currency)
                                        order by i.name)
                       from (select * from public.items where shop_id = v_shop.id and active order by name limit 300) i),
                      '[]'::jsonb));
end $$;

-- Starts (or restarts) the import of one photo. The same photo is never imported twice:
--   {import_id, status: 'processing', retry}  -> go ahead and extract
--   {import_id, status: <other>, duplicate: true} -> tell the owner; do not extract again
-- A failed/unreadable import, or one stuck in processing for 5+ minutes, may be retried.
create function public.capture_begin(p_user_id uuid, p_shop_id uuid, p_file_unique_id text, p_sha256 text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.capture_imports;
begin
  if not exists (select 1 from public.shops where id = p_shop_id and owner_id = p_user_id) then
    raise exception 'not_the_owner' using errcode = '42501';
  end if;
  insert into public.capture_imports (shop_id, user_id, file_unique_id, photo_sha256)
  values (p_shop_id, p_user_id, p_file_unique_id, p_sha256)
  on conflict (shop_id, photo_sha256) do nothing
  returning * into v;
  if found then return jsonb_build_object('import_id', v.id, 'status', v.status, 'retry', false); end if;

  select * into v from public.capture_imports where shop_id = p_shop_id and photo_sha256 = p_sha256 for update;
  if v.status in ('failed', 'unreadable') or (v.status = 'processing' and v.updated_at < now() - interval '5 minutes') then
    update public.capture_imports
      set status = 'processing', error_code = null, extracted = null, entry_count = 0, review_count = 0,
          attempts = attempts + 1
      where id = v.id returning * into v;
    return jsonb_build_object('import_id', v.id, 'status', v.status, 'retry', true);
  end if;
  return jsonb_build_object('import_id', v.id, 'status', v.status, 'duplicate', true,
                            'entry_count', v.entry_count, 'review_count', v.review_count);
end $$;

-- Where the private photo was stored (<shop_id>/<import_id>.<ext>).
create function public.capture_set_photo(p_import_id uuid, p_path text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.capture_imports;
begin
  select * into v from public.capture_imports where id = p_import_id for update;
  if not found then raise exception 'import_not_found' using errcode = 'P0002'; end if;
  if p_path is null or p_path !~ ('^' || v.shop_id::text || '/' || v.id::text || '\.(jpg|png|webp)$') then
    raise exception 'bad_photo_path' using errcode = '22023';
  end if;
  update public.capture_imports set photo_path = p_path where id = p_import_id;
end $$;

-- Records the extraction outcome. Only a processing import can finish; anything else is returned unchanged.
create function public.capture_finish(p_import_id uuid, p_status text, p_extracted jsonb, p_model text,
                                      p_usage jsonb, p_error_code text default null)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.capture_imports; v_n integer := 0; v_review integer := 0;
begin
  if p_status not in ('ready', 'empty', 'unreadable', 'failed') then raise exception 'bad_status' using errcode = '22023'; end if;
  select * into v from public.capture_imports where id = p_import_id for update;
  if not found then raise exception 'import_not_found' using errcode = 'P0002'; end if;
  if v.status <> 'processing' then return v.status; end if;
  if p_status = 'ready' then
    if p_extracted is null or jsonb_typeof(p_extracted -> 'entries') <> 'array' or jsonb_array_length(p_extracted -> 'entries') = 0 then
      raise exception 'ready_needs_entries' using errcode = '22023';
    end if;
    if jsonb_array_length(p_extracted -> 'entries') > 200 then raise exception 'too_many_entries' using errcode = '22023'; end if;
    v_n := jsonb_array_length(p_extracted -> 'entries');
    select count(*) into v_review from jsonb_array_elements(p_extracted -> 'entries') e
      where jsonb_array_length(coalesce(e -> 'needs_review', '[]'::jsonb)) > 0;
  end if;
  update public.capture_imports
    set status = p_status, extracted = p_extracted, entry_count = v_n, review_count = v_review,
        model = p_model, usage = p_usage, error_code = p_error_code
    where id = p_import_id;
  return p_status;
end $$;

-- ---------------------------------------------------------------- Mini App side (the signed-in owner)

-- p_entries: the owner-confirmed rows, each
--   {"type":"sale","date":"YYYY-MM-DD","currency":"USD|KHR","name":text,"qty":int,"unit_price_minor":int,"item_id":uuid?}
--   {"type":"expense","date":"YYYY-MM-DD","currency":"USD|KHR","name":text?,"amount_minor":int,"category":text?}
-- Money is in minor units (USD cents, whole riel). One sale (one line) or one expense per row.
-- All rows are checked first; then everything is saved in this one transaction, or nothing is.
-- Safe to call again: a completed import returns its stored result and creates nothing.
create function public.capture_save(p_import_id uuid, p_entries jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v public.capture_imports;
  v_uid uuid;
  v_rate integer;
  v_today date := public.pp_today();
  e jsonb;
  i integer := 0;
  v_base text;
  v_type text; v_date date; v_cur text; v_name text; v_qty bigint; v_price bigint; v_amount bigint; v_cat text; v_item uuid;
  v_id uuid;
  v_sale_ids uuid[] := '{}'; v_expense_ids uuid[] := '{}';
  v_totals jsonb := '{}'::jsonb;
  v_result jsonb;
begin
  select * into v from public.capture_imports where id = p_import_id for update;
  if not found then raise exception 'import_not_found' using errcode = 'P0002'; end if;
  v_uid := public.assert_owner(v.shop_id);
  if v.status = 'completed' then return v.result || jsonb_build_object('already_saved', true); end if;
  if v.status <> 'ready' then raise exception 'import_not_ready' using errcode = '55000'; end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'no_entries' using errcode = '22023';
  end if;
  if jsonb_array_length(p_entries) > 200 then raise exception 'too_many_entries' using errcode = '22023'; end if;
  select default_exchange_rate, base_currency into v_rate, v_base from public.shops where id = v.shop_id;

  -- 1) validate every row before writing anything (errors name the row: "bad_amount:3")
  for e in select * from jsonb_array_elements(p_entries) loop
    i := i + 1;
    if jsonb_typeof(e) <> 'object' then raise exception 'bad_entry:%', i using errcode = '22023'; end if;
    v_type := e ->> 'type';
    if v_type is null or v_type not in ('sale', 'expense') then raise exception 'bad_type:%', i using errcode = '22023'; end if;
    if coalesce(e ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'bad_date:%', i using errcode = '22023'; end if;
    begin v_date := (e ->> 'date')::date;
    exception when others then raise exception 'bad_date:%', i using errcode = '22023'; end;
    if v_date > v_today then raise exception 'future_date:%', i using errcode = '22023'; end if;
    if v_date < date '2000-01-01' then raise exception 'bad_date:%', i using errcode = '22023'; end if;
    v_cur := e ->> 'currency';
    if v_cur is null or v_cur not in ('USD', 'KHR') then raise exception 'bad_currency:%', i using errcode = '22023'; end if;
    -- The app keeps every record in the shop's own currency (its lists and Home figures assume it).
    if v_cur <> v_base then raise exception 'wrong_currency:%', i using errcode = '22023'; end if;
    v_name := nullif(btrim(e ->> 'name'), '');
    if length(v_name) > 120 then raise exception 'name_too_long:%', i using errcode = '22023'; end if;
    if v_type = 'sale' then
      if v_name is null then raise exception 'name_required:%', i using errcode = '22023'; end if;
      if coalesce(jsonb_typeof(e -> 'qty'), '') <> 'number' or coalesce(jsonb_typeof(e -> 'unit_price_minor'), '') <> 'number'
         or (e ->> 'qty') !~ '^\d+$' or (e ->> 'unit_price_minor') !~ '^\d+$' then
        raise exception 'bad_amount:%', i using errcode = '22023';
      end if;
      v_qty := (e ->> 'qty')::bigint; v_price := (e ->> 'unit_price_minor')::bigint;
      if v_qty < 1 or v_qty > 100000 or v_price < 1 or v_price > 1000000000000 or v_qty * v_price > 1000000000000 then
        raise exception 'bad_amount:%', i using errcode = '22023';
      end if;
      if e ? 'item_id' and e ->> 'item_id' is not null then
        if (e ->> 'item_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           or not exists (select 1 from public.items where id = (e ->> 'item_id')::uuid and shop_id = v.shop_id) then
          raise exception 'item_not_found:%', i using errcode = '23503';
        end if;
      end if;
    else
      if coalesce(jsonb_typeof(e -> 'amount_minor'), '') <> 'number' or (e ->> 'amount_minor') !~ '^\d+$' then
        raise exception 'bad_amount:%', i using errcode = '22023';
      end if;
      v_amount := (e ->> 'amount_minor')::bigint;
      if v_amount < 1 or v_amount > 1000000000000 then raise exception 'bad_amount:%', i using errcode = '22023'; end if;
      v_cat := coalesce(nullif(e ->> 'category', ''), 'other');
      if v_cat not in ('transportation', 'rent', 'electricity', 'packaging', 'other') then
        raise exception 'bad_category:%', i using errcode = '22023';
      end if;
    end if;
  end loop;

  -- 2) write through the existing sale and expense functions; stock is left alone
  perform set_config('kamrai.capture_no_stock', 'on', true);
  for e in select * from jsonb_array_elements(p_entries) loop
    v_type := e ->> 'type'; v_date := (e ->> 'date')::date; v_cur := e ->> 'currency';
    v_name := nullif(btrim(e ->> 'name'), '');
    v_id := gen_random_uuid();
    if v_type = 'sale' then
      v_qty := (e ->> 'qty')::bigint; v_price := (e ->> 'unit_price_minor')::bigint;
      v_item := nullif(e ->> 'item_id', '')::uuid;
      perform public.create_sale(
        p_id => v_id, p_shop_id => v.shop_id, p_currency => v_cur, p_exchange_rate => v_rate, p_payment_method => 'cash',
        p_lines => jsonb_build_array(case when v_item is null
          then jsonb_build_object('name', v_name, 'qty', v_qty, 'unit_price_minor', v_price)
          else jsonb_build_object('item_id', v_item, 'qty', v_qty, 'unit_price_minor', v_price) end),
        -- noon in Phnom Penh on the notebook date (create_sale never lets it pass "now")
        p_created_at => (v_date + time '12:00') at time zone 'Asia/Phnom_Penh',
        p_note => 'Notebook import');
      v_sale_ids := v_sale_ids || v_id;
      v_totals := jsonb_set(v_totals, array[v_cur], coalesce(v_totals -> v_cur, '{"sales_minor":0,"expenses_minor":0}'::jsonb));
      v_totals := jsonb_set(v_totals, array[v_cur, 'sales_minor'], to_jsonb((v_totals #>> array[v_cur, 'sales_minor'])::bigint + v_qty * v_price));
    else
      v_amount := (e ->> 'amount_minor')::bigint;
      perform public.add_expense(v_id, v.shop_id, v_amount, v_cur, coalesce(nullif(e ->> 'category', ''), 'other'), v_date,
                                 left(coalesce('Notebook import: ' || v_name, 'Notebook import'), 200));
      v_expense_ids := v_expense_ids || v_id;
      v_totals := jsonb_set(v_totals, array[v_cur], coalesce(v_totals -> v_cur, '{"sales_minor":0,"expenses_minor":0}'::jsonb));
      v_totals := jsonb_set(v_totals, array[v_cur, 'expenses_minor'], to_jsonb((v_totals #>> array[v_cur, 'expenses_minor'])::bigint + v_amount));
    end if;
  end loop;
  perform set_config('kamrai.capture_no_stock', '', true);

  v_result := jsonb_build_object('saved', jsonb_array_length(p_entries),
    'sales', cardinality(v_sale_ids), 'expenses', cardinality(v_expense_ids),
    'sale_ids', to_jsonb(v_sale_ids), 'expense_ids', to_jsonb(v_expense_ids), 'totals', v_totals);
  update public.capture_imports set status = 'completed', result = v_result, completed_at = now() where id = p_import_id;
  return v_result;
end $$;

-- The owner discards a draft import (nothing was saved). Returns the resulting status.
create function public.capture_cancel(p_import_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.capture_imports;
begin
  select * into v from public.capture_imports where id = p_import_id for update;
  if not found then raise exception 'import_not_found' using errcode = 'P0002'; end if;
  perform public.assert_owner(v.shop_id);
  if v.status in ('ready', 'empty', 'unreadable', 'failed') then
    update public.capture_imports set status = 'cancelled' where id = p_import_id;
    return 'cancelled';
  end if;
  return v.status;
end $$;

-- For the "saved" Telegram message, sent by the Railway gateway with the owner's own session.
-- Returns the owner's chat id and the saved totals once; later calls return {"already": true}.
-- At most once by design: if the Telegram send then fails, the Mini App's own success screen still shows the result.
create function public.capture_notice(p_import_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.capture_imports; v_lang text; v_tg bigint;
begin
  select * into v from public.capture_imports where id = p_import_id for update;
  if not found then raise exception 'import_not_found' using errcode = 'P0002'; end if;
  perform public.assert_owner(v.shop_id);
  if v.status <> 'completed' then raise exception 'import_not_saved' using errcode = '55000'; end if;
  if v.notified_at is not null then return jsonb_build_object('already', true); end if;
  update public.capture_imports set notified_at = now() where id = p_import_id;
  select s.language, u.telegram_id into v_lang, v_tg
    from public.shops s join public.app_users u on u.id = s.owner_id where s.id = v.shop_id;
  return jsonb_build_object('already', false, 'recipient_telegram_id', v_tg, 'language', v_lang,
                            'import_id', v.id, 'result', v.result);
end $$;

-- ---------------------------------------------------------------- grants

do $$ declare f text; begin
  foreach f in array array[
    'public.capture_context(bigint)', 'public.capture_begin(uuid,uuid,text,text)',
    'public.capture_set_photo(uuid,text)', 'public.capture_finish(uuid,text,jsonb,text,jsonb,text)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array[
    'public.capture_save(uuid,jsonb)', 'public.capture_cancel(uuid)', 'public.capture_notice(uuid)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- private photo bucket (Supabase Storage)
-- Skipped on a plain Postgres (tests). Uploads use the service role; members read through signed URLs.

do $$ begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not found: capture-photos bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('capture-photos', 'capture-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;
  execute $p$
    create policy capture_photos_member_read on storage.objects for select to authenticated
    using (bucket_id = 'capture-photos'
           and case when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    then public.is_shop_member(((storage.foldername(name))[1])::uuid) else false end)
  $p$;
end $$;
