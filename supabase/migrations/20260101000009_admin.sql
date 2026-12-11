-- Admin dashboard backend. Admins are rows in admin_users (added by hand with SQL / service role).
-- Admins get NO table access: they only call the functions below, each of which checks assert_admin().
-- Nothing here reads or changes money: sales are only summed, never edited.

create table public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from public, anon, authenticated;

create table public.admin_audit (
  id bigint generated always as identity primary key,
  admin_id uuid not null,
  action text not null,
  shop_id uuid,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from public, anon, authenticated;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid())
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

create function public.assert_admin() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return auth.uid();
end $$;
revoke execute on function public.assert_admin() from public, anon;
grant execute on function public.assert_admin() to authenticated, service_role;

-- One row per shop with activity over the last 30 Phnom Penh business days. Money is per currency (never mixed).
create function public.admin_shops()
returns table (
  shop_id uuid, name text, plan text, voice_enabled boolean, created_at timestamptz, members integer,
  sales_30d integer, usd_minor_30d bigint, khr_minor_30d bigint,
  voice_total integer, voice_completed integer, voice_uncorrected integer, voice_accuracy numeric
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  return query
  select s.id, s.name, s.plan, s.voice_enabled, s.created_at,
    (select count(*)::int from public.shop_members m where m.shop_id = s.id),
    coalesce(x.n, 0)::int, coalesce(x.usd, 0)::bigint, coalesce(x.khr, 0)::bigint,
    coalesce(v.total, 0)::int, coalesce(v.completed, 0)::int, coalesce(v.uncorrected, 0)::int,
    round(v.uncorrected::numeric / nullif(v.completed, 0), 4)
  from public.shops s
  left join lateral (
    select count(*) n,
      sum(total_minor) filter (where currency = 'USD') usd,
      sum(total_minor) filter (where currency = 'KHR') khr
    from public.sales
    where shop_id = s.id and status = 'completed'
      and business_date >= (now() at time zone 'Asia/Phnom_Penh')::date - 29
  ) x on true
  left join lateral (
    select count(*) total,
      count(*) filter (where status in ('confirmed', 'edited')) completed,
      count(*) filter (where status in ('confirmed', 'edited') and not was_corrected) uncorrected
    from public.voice_entries where shop_id = s.id
  ) v on true
  order by s.created_at desc;
end $$;

-- The one write: switch voice entry on/off for a shop. Audited.
create function public.admin_set_voice_enabled(p_shop_id uuid, p_enabled boolean) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_admin uuid; v_old boolean;
begin
  v_admin := public.assert_admin();
  select voice_enabled into v_old from public.shops where id = p_shop_id for update;
  if not found then raise exception 'shop_not_found' using errcode = 'P0002'; end if;
  update public.shops set voice_enabled = coalesce(p_enabled, false) where id = p_shop_id;
  insert into public.admin_audit (admin_id, action, shop_id, detail)
    values (v_admin, 'set_voice_enabled', p_shop_id, jsonb_build_object('from', v_old, 'to', coalesce(p_enabled, false)));
  return coalesce(p_enabled, false);
end $$;

-- Recent voice entries (transcript text only; audio is never stored), optionally for one shop.
create function public.admin_voice_entries(p_shop_id uuid default null, p_limit integer default 50)
returns table (
  id uuid, shop_id uuid, shop_name text, status text, was_corrected boolean, transcript text,
  stt_provider text, audio_ms integer, unmatched jsonb, created_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  return query
  select e.id, e.shop_id, s.name, e.status, e.was_corrected, e.transcript, e.stt_provider, e.audio_ms,
    coalesce(e.parsed->'unmatched', '[]'::jsonb), e.created_at
  from public.voice_entries e join public.shops s on s.id = e.shop_id
  where p_shop_id is null or e.shop_id = p_shop_id
  order by e.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

create function public.admin_audit_log(p_limit integer default 50)
returns table (id bigint, admin_id uuid, action text, shop_id uuid, detail jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin();
  return query select a.id, a.admin_id, a.action, a.shop_id, a.detail, a.created_at
    from public.admin_audit a order by a.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

revoke execute on function public.admin_shops(), public.admin_set_voice_enabled(uuid, boolean),
  public.admin_voice_entries(uuid, integer), public.admin_audit_log(integer) from public, anon;
grant execute on function public.admin_shops(), public.admin_set_voice_enabled(uuid, boolean),
  public.admin_voice_entries(uuid, integer), public.admin_audit_log(integer) to authenticated;
