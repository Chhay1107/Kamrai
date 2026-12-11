-- Onboarding: consent, shop setup progress, starter items, practice sale cleanup, trial start,
-- staff invites and the activity events used to see where owners get stuck.
-- Rule: no app_users / shops row exists before the owner agreed (complete_consent is the only creator).

alter table public.app_users add column consent_at timestamptz;

alter table public.shops
  add column shop_type text check (shop_type in ('drinks_food', 'accessories_goods', 'general')),
  add column base_currency text not null default 'USD' check (base_currency in ('USD', 'KHR')),
  add column report_hour smallint not null default 21 check (report_hour between 0 and 23),  -- Phnom Penh hour
  add column language text not null default 'km' check (language in ('km', 'en')),
  add column onboarding_completed_at timestamptz;
-- shops that existed before onboarding count as onboarded
update public.shops set onboarding_completed_at = created_at;

alter table public.shop_members drop constraint shop_members_role_check;
alter table public.shop_members add constraint shop_members_role_check check (role in ('owner', 'staff', 'cashier'));

create table public.onboarding_progress (
  user_id uuid primary key references public.app_users (id) on delete cascade,
  flow text not null default 'owner' check (flow in ('owner', 'staff')),
  step text not null check (step in ('welcome', 'consent', 'shop', 'items', 'practice', 'report', 'done', 'join')),
  data jsonb not null default '{}' check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 30000),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.events (
  id bigint generated always as identity primary key,
  user_id uuid references public.app_users (id) on delete set null,   -- NULL for consent_declined (we keep nothing about them)
  shop_id uuid references public.shops (id) on delete set null,
  name text not null,
  props jsonb not null default '{}' check (jsonb_typeof(props) = 'object'),
  created_at timestamptz not null default now()
);
create index events_name_idx on public.events (name, created_at);

create table public.staff_invites (
  token_hash text primary key,                 -- sha256 of the token; the token itself is never stored
  shop_id uuid not null references public.shops (id) on delete cascade,
  created_by uuid not null references public.app_users (id),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.app_users (id)
);

alter table public.onboarding_progress enable row level security;
alter table public.events enable row level security;
alter table public.staff_invites enable row level security;
revoke all on public.onboarding_progress, public.events, public.staff_invites from public, anon, authenticated;

-- ------------------------------------------------------------ service-role: consent (Edge Function)

-- Creates (or finds) the app user AFTER the owner tapped Agree. Idempotent; consent_at is set once.
create function public.complete_consent(
  p_telegram_id bigint, p_first_name text, p_username text, p_language_code text, p_user_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_new boolean := false;
begin
  select id into v_id from public.app_users where telegram_id = p_telegram_id;
  if v_id is null then
    if p_user_id is null then raise exception 'user_id_required_for_new_user' using errcode = '22023'; end if;
    insert into public.app_users (id, telegram_id, first_name, username, language, consent_at)
    values (p_user_id, p_telegram_id, p_first_name, p_username,
            case when lower(coalesce(p_language_code, '')) like 'km%' then 'km' else 'en' end, now())
    on conflict (telegram_id) do nothing
    returning id into v_id;
    v_new := v_id is not null;
    if v_id is null then select id into v_id from public.app_users where telegram_id = p_telegram_id; end if;
  end if;
  update public.app_users set consent_at = coalesce(consent_at, now()) where id = v_id;
  return jsonb_build_object('user_id', v_id, 'is_new', v_new,
    'language', (select language from public.app_users where id = v_id),
    'consented', true,
    'shop_ids', coalesce((select jsonb_agg(shop_id order by joined_at) from public.shop_members where user_id = v_id), '[]'::jsonb));
end $$;
revoke execute on function public.complete_consent(bigint, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.complete_consent(bigint, text, text, text, uuid) to service_role;

-- "Not now": the only thing we record is that someone declined. No user id, no telegram id.
create function public.log_anonymous_event(p_name text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_name is distinct from 'consent_declined' then raise exception 'bad_event' using errcode = '22023'; end if;
  insert into public.events (name) values (p_name);
end $$;
revoke execute on function public.log_anonymous_event(text) from public, anon, authenticated;
grant execute on function public.log_anonymous_event(text) to service_role;

-- login now also reports whether the user already consented
create or replace function public.telegram_login(
  p_telegram_id bigint, p_first_name text, p_username text, p_language_code text,
  p_user_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  select id into v_id from public.app_users where telegram_id = p_telegram_id;
  if v_id is null then
    -- creating accounts is complete_consent's job (after the owner agreed); never here
    raise exception 'consent_required' using errcode = '42501';
  end if;
  update public.app_users set first_name = coalesce(p_first_name, first_name), username = p_username where id = v_id;
  return jsonb_build_object(
    'user_id', v_id, 'is_new', false,
    'language', (select language from public.app_users where id = v_id),
    'consented', (select consent_at is not null from public.app_users where id = v_id),
    'shop_ids', coalesce((select jsonb_agg(shop_id order by joined_at) from public.shop_members where user_id = v_id), '[]'::jsonb));
end $$;

-- ------------------------------------------------------------ signed-in user functions

create function public.assert_consented() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.app_users where id = v_uid and consent_at is not null) then
    raise exception 'consent_required' using errcode = '42501';
  end if;
  return v_uid;
end $$;
revoke execute on function public.assert_consented() from public, anon;
grant execute on function public.assert_consented() to authenticated;

create function public.get_onboarding_progress() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select jsonb_build_object(
    'consented', u.consent_at is not null,
    'flow', coalesce(p.flow, 'owner'),
    'step', p.step,
    'data', coalesce(p.data, '{}'::jsonb),
    'shop', (select jsonb_build_object('id', s.id, 'name', s.name, 'type', s.shop_type, 'currency', s.base_currency,
                                       'language', s.language, 'report_hour', s.report_hour,
                                       'role', m.role, 'completed', s.onboarding_completed_at is not null,
                                       'trial_ends_at', case when s.onboarding_completed_at is not null then s.plan_expires_at end)
             from public.shop_members m join public.shops s on s.id = m.shop_id
             where m.user_id = v_uid order by m.joined_at limit 1))
  into v
  from public.app_users u left join public.onboarding_progress p on p.user_id = u.id
  where u.id = v_uid;
  return v;     -- NULL when the user has no app_users row yet
end $$;

create function public.save_onboarding_progress(p_step text, p_data jsonb default null, p_flow text default 'owner')
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_consented();
begin
  insert into public.onboarding_progress (user_id, flow, step, data)
  values (v_uid, p_flow, p_step, coalesce(p_data, '{}'::jsonb))
  on conflict (user_id) do update
    set flow = excluded.flow, step = excluded.step,
        data = case when p_data is null then public.onboarding_progress.data else excluded.data end,
        updated_at = now();
end $$;

-- Idempotent: the same user always gets the same (single) shop back. After onboarding finished it is not edited.
create function public.create_shop(p_name text, p_type text, p_currency text, p_language text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_consented(); v_shop uuid; v_name text := btrim(coalesce(p_name, ''));
begin
  if length(v_name) < 1 or length(v_name) > 60 then raise exception 'bad_shop_name' using errcode = '22023'; end if;
  if p_type not in ('drinks_food', 'accessories_goods', 'general') then raise exception 'bad_shop_type' using errcode = '22023'; end if;
  if p_currency not in ('USD', 'KHR') then raise exception 'bad_currency' using errcode = '22023'; end if;
  if p_language not in ('km', 'en') then raise exception 'bad_language' using errcode = '22023'; end if;

  select id into v_shop from public.shops where owner_id = v_uid order by created_at limit 1 for update;
  if v_shop is not null then
    update public.shops set name = v_name, shop_type = p_type, base_currency = p_currency, language = p_language
      where id = v_shop and onboarding_completed_at is null;
    return v_shop;
  end if;
  -- the trial starts when onboarding finishes, so the shop begins on Free (expired Plus)
  insert into public.shops (name, owner_id, default_exchange_rate, plan, plan_expires_at, shop_type, base_currency, language)
  values (v_name, v_uid, 4000, 'free', now(), p_type, p_currency, p_language)
  returning id into v_shop;
  insert into public.shop_members (shop_id, user_id, role) values (v_shop, v_uid, 'owner');
  return v_shop;
end $$;

create function public.assert_owner(p_shop_id uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.shops where id = p_shop_id and owner_id = v_uid) then
    raise exception 'not_the_owner' using errcode = '42501';
  end if;
  return v_uid;
end $$;
revoke execute on function public.assert_owner(uuid) from public, anon;
grant execute on function public.assert_owner(uuid) to authenticated;

-- p_items: [{"id": uuid, "name": text, "price_minor": int}]   (client-generated ids make a retry safe)
-- Saves exactly this list as the shop's active items: new ones are inserted, edited ones updated,
-- ones no longer listed are switched off (items are never deleted: sales may refer to them).
create function public.save_onboarding_items(p_shop_id uuid, p_items jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_owner(p_shop_id); v_cur text; v_row jsonb; v_ids uuid[] := '{}'; v_id uuid;
        v_name text; v_price bigint;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'bad_items' using errcode = '22023'; end if;
  if jsonb_array_length(p_items) < 3 then raise exception 'min_3_items' using errcode = '22023'; end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'too_many_items' using errcode = '22023'; end if;
  select base_currency into v_cur from public.shops where id = p_shop_id;

  for v_row in select * from jsonb_array_elements(p_items) loop
    v_id := (v_row ->> 'id')::uuid;
    v_name := btrim(coalesce(v_row ->> 'name', ''));
    v_price := (v_row ->> 'price_minor')::bigint;
    if length(v_name) < 1 or length(v_name) > 80 then raise exception 'bad_item_name' using errcode = '22023'; end if;
    if v_price is null or v_price < 0 or v_price > 1000000000 then raise exception 'bad_item_price' using errcode = '22023'; end if;
    if exists (select 1 from public.items where id = v_id and shop_id <> p_shop_id) then
      raise exception 'item_id_conflict' using errcode = '23505';
    end if;
    insert into public.items (id, shop_id, name, currency, price_minor, cost_minor, stock_qty, track_stock, active)
    values (v_id, p_shop_id, v_name, v_cur, v_price, 0, 0, false, true)
    on conflict (id) do update set name = excluded.name, price_minor = excluded.price_minor, active = true,
      updated_at = now();
    v_ids := v_ids || v_id;
  end loop;
  update public.items set active = false, updated_at = now() where shop_id = p_shop_id and active and id <> all (v_ids);
  return cardinality(v_ids);
end $$;

create function public.set_report_hour(p_shop_id uuid, p_hour integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner(p_shop_id);
  if p_hour is null or p_hour < 0 or p_hour > 23 then raise exception 'bad_hour' using errcode = '22023'; end if;
  update public.shops set report_hour = p_hour where id = p_shop_id;
end $$;

-- Finishes onboarding: removes any leftover practice sale from the books and starts the 30-day Plus trial.
-- Idempotent: calling it again never extends the trial.
create function public.complete_onboarding(p_shop_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_owner(p_shop_id); v_shop public.shops; v_sale record;
begin
  select * into v_shop from public.shops where id = p_shop_id for update;
  if v_shop.onboarding_completed_at is not null then
    return jsonb_build_object('trial_ends_at', v_shop.plan_expires_at, 'already', true);
  end if;
  if (select count(*) from public.items where shop_id = p_shop_id and active) < 3 then
    raise exception 'min_3_items' using errcode = '22023';
  end if;
  for v_sale in select id from public.sales where shop_id = p_shop_id and status = 'completed' and note = 'practice' loop
    begin
      perform public.void_sale(v_sale.id, 'practice');
    exception when others then
      perform public.refund_sale(v_sale.id, 'practice', false);   -- practice carried over to another day
    end;
  end loop;
  update public.shops set plan = 'plus', plan_expires_at = now() + interval '30 days', onboarding_completed_at = now()
    where id = p_shop_id returning * into v_shop;
  insert into public.onboarding_progress (user_id, flow, step) values (v_uid, 'owner', 'done')
    on conflict (user_id) do update set step = 'done', updated_at = now();
  return jsonb_build_object('trial_ends_at', v_shop.plan_expires_at, 'already', false);
end $$;

-- ------------------------------------------------------------ staff invites

create function public.create_staff_invite(p_shop_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_owner(p_shop_id); v_token text := replace(gen_random_uuid()::text, '-', '');
        v_exp timestamptz := now() + interval '7 days';
begin
  insert into public.staff_invites (token_hash, shop_id, created_by, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_shop_id, v_uid, v_exp);
  return jsonb_build_object('token', v_token, 'expires_at', v_exp);
end $$;

create function public.staff_invite_preview(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_name text;
begin
  perform public.assert_consented();
  select s.name into v_name from public.staff_invites i join public.shops s on s.id = i.shop_id
   where i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and i.used_at is null and i.expires_at > now();
  if v_name is null then raise exception 'invite_invalid' using errcode = 'P0002'; end if;
  return jsonb_build_object('shop_name', v_name);
end $$;

create function public.accept_staff_invite(p_token text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.assert_consented(); v_shop uuid;
begin
  update public.staff_invites set used_at = now(), used_by = v_uid        -- single use, atomically
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and used_at is null and expires_at > now()
  returning shop_id into v_shop;
  if v_shop is null then raise exception 'invite_invalid' using errcode = 'P0002'; end if;
  insert into public.shop_members (shop_id, user_id, role) values (v_shop, v_uid, 'cashier') on conflict do nothing;
  insert into public.onboarding_progress (user_id, flow, step) values (v_uid, 'staff', 'done')
    on conflict (user_id) do update set flow = 'staff', step = 'done', updated_at = now();
  return v_shop;
end $$;

-- ------------------------------------------------------------ events (no customer data, ever)

-- p_events: [{"name": text, "props": {..}, "shop_id": uuid?}]. Unknown names are dropped; props are cut down to a fixed
-- list of keys with short scalar values, so names, phones or message text cannot end up here.
create function public.log_events(p_events jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.assert_consented();
  v_ev jsonb; v_name text; v_props jsonb; v_key text; v_val jsonb; v_shop uuid; v_n integer := 0;
  v_names constant text[] := array['onboarding_started', 'language_chosen', 'consented', 'shop_created', 'items_added',
    'practice_sale_done', 'report_hour_set', 'onboarding_completed', 'staff_invited', 'staff_joined', 'error_shown', 'screen_shown'];
  v_keys constant text[] := array['count', 'seconds_total', 'step', 'message', 'language', 'shop_type', 'currency', 'hour', 'flow'];
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' then raise exception 'bad_events' using errcode = '22023'; end if;
  for v_ev in select * from jsonb_array_elements(p_events) limit 30 loop
    v_name := v_ev ->> 'name';
    continue when v_name is null or v_name <> all (v_names);
    v_props := '{}'::jsonb;
    if jsonb_typeof(v_ev -> 'props') = 'object' then
      for v_key, v_val in select * from jsonb_each(v_ev -> 'props') loop
        continue when v_key <> all (v_keys);
        if jsonb_typeof(v_val) = 'string' then
          v_props := v_props || jsonb_build_object(v_key, left(v_val #>> '{}', 120));
        elsif jsonb_typeof(v_val) in ('number', 'boolean') then
          v_props := v_props || jsonb_build_object(v_key, v_val);
        end if;
      end loop;
    end if;
    v_shop := null;
    begin v_shop := (v_ev ->> 'shop_id')::uuid; exception when others then v_shop := null; end;
    if v_shop is not null and not public.is_shop_member(v_shop) then v_shop := null; end if;
    insert into public.events (user_id, shop_id, name, props) values (v_uid, v_shop, v_name, v_props);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke execute on function
  public.get_onboarding_progress(), public.save_onboarding_progress(text, jsonb, text),
  public.create_shop(text, text, text, text), public.save_onboarding_items(uuid, jsonb),
  public.set_report_hour(uuid, integer), public.complete_onboarding(uuid),
  public.create_staff_invite(uuid), public.staff_invite_preview(text), public.accept_staff_invite(text),
  public.log_events(jsonb) from public, anon;
grant execute on function
  public.get_onboarding_progress(), public.save_onboarding_progress(text, jsonb, text),
  public.create_shop(text, text, text, text), public.save_onboarding_items(uuid, jsonb),
  public.set_report_hour(uuid, integer), public.complete_onboarding(uuid),
  public.create_staff_invite(uuid), public.staff_invite_preview(text), public.accept_staff_invite(text),
  public.log_events(jsonb) to authenticated;
