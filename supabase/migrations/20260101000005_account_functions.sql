-- Server-side account functions. Called ONLY with the service role key (Edge Functions),
-- never by the Mini App directly: they take the user id as an argument.

create function public.find_app_user(p_telegram_id bigint) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from public.app_users where telegram_id = p_telegram_id
$$;

-- p_user_id = the auth.users id; required only the first time (new user).
create function public.telegram_login(
  p_telegram_id bigint, p_first_name text, p_username text, p_language_code text,
  p_user_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_new boolean := false;
begin
  select id into v_id from public.app_users where telegram_id = p_telegram_id;
  if v_id is null then
    if p_user_id is null then raise exception 'user_id_required_for_new_user' using errcode = '22023'; end if;
    insert into public.app_users (id, telegram_id, first_name, username, language)
    values (p_user_id, p_telegram_id, p_first_name, p_username,
            case when lower(coalesce(p_language_code, '')) like 'km%' then 'km' else 'en' end)
    on conflict (telegram_id) do nothing
    returning id into v_id;
    v_new := v_id is not null;
    if v_id is null then select id into v_id from public.app_users where telegram_id = p_telegram_id; end if;
  else
    update public.app_users set first_name = coalesce(p_first_name, first_name),
                                username = p_username where id = v_id;
  end if;
  return jsonb_build_object(
    'user_id', v_id, 'is_new', v_new,
    'language', (select language from public.app_users where id = v_id),
    'shop_ids', coalesce((select jsonb_agg(shop_id order by joined_at) from public.shop_members where user_id = v_id), '[]'::jsonb));
end $$;

create function public.create_shop(p_user_id uuid, p_name text, p_exchange_rate integer default 4100)
returns public.shops
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_shop public.shops;
begin
  if not exists (select 1 from public.app_users where id = p_user_id) then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  insert into public.shops (name, owner_id, default_exchange_rate)
  values (btrim(p_name), p_user_id, p_exchange_rate)       -- plan = plus, expires in 30 days (defaults)
  returning * into v_shop;
  insert into public.shop_members (shop_id, user_id, role) values (v_shop.id, p_user_id, 'owner');
  return v_shop;
end $$;

create function public.join_shop(p_user_id uuid, p_join_code text)
returns public.shops
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_shop public.shops;
begin
  if not exists (select 1 from public.app_users where id = p_user_id) then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  select * into v_shop from public.shops where join_code = lower(btrim(p_join_code));
  if not found then raise exception 'invalid_join_code' using errcode = 'P0002'; end if;
  insert into public.shop_members (shop_id, user_id, role) values (v_shop.id, p_user_id, 'staff')
    on conflict do nothing;
  return v_shop;
end $$;

create function public.effective_plan(p_shop_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when plan_expires_at > now() then plan else 'free' end from public.shops where id = p_shop_id
$$;

do $$ declare f text; begin
  foreach f in array array[
    'public.find_app_user(bigint)', 'public.telegram_login(bigint,text,text,text,uuid)',
    'public.create_shop(uuid,text,integer)', 'public.join_shop(uuid,text)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  revoke execute on function public.effective_plan(uuid) from public, anon;
  grant execute on function public.effective_plan(uuid) to authenticated, service_role;
end $$;
