-- Experimental voice sale entry. Off by default per shop (shops.voice_enabled).
-- Only TEXT is stored (transcript + parsed draft); audio never reaches the database.

alter table public.shops add column voice_enabled boolean not null default false;
-- Owners may switch the feature on/off for their shop (RLS limits updates to the owner row).
grant update (voice_enabled) on public.shops to authenticated;

-- Spoken alternatives for matching ("kafe", Khmer names). Used by the voice parser only.
alter table public.items add column aliases text[] not null default '{}';

create table public.voice_entries (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  user_id uuid not null references public.app_users (id),
  sale_id uuid references public.sales (id),
  transcript text not null,
  parsed jsonb not null check (jsonb_typeof(parsed) = 'object'),   -- draft: lines, payment, unmatched, sale_id to use on confirm
  status text not null check (status in ('draft', 'confirmed', 'edited', 'cancelled')),
  was_corrected boolean not null default false,
  stt_provider text not null,
  audio_ms integer check (audio_ms >= 0),
  created_at timestamptz not null default now(),
  -- a sale is linked exactly when the entry resulted in one
  check ((status in ('confirmed', 'edited')) = (sale_id is not null))
);
create index voice_entries_shop_idx on public.voice_entries (shop_id, created_at desc);

alter table public.voice_entries enable row level security;
revoke all on public.voice_entries from public, anon, authenticated;
grant select on public.voice_entries to authenticated;
create policy voice_entries_read on public.voice_entries for select to authenticated
  using (public.is_shop_member(shop_id));

-- Accuracy = of the entries that ended in a sale (confirmed or edited), the share saved
-- exactly as the bot drafted them (was_corrected = false). security_invoker => RLS applies.
create view public.voice_accuracy with (security_invoker = true) as
select
  shop_id,
  count(*) as total_entries,
  count(*) filter (where status in ('confirmed', 'edited')) as completed_entries,
  count(*) filter (where status in ('confirmed', 'edited') and not was_corrected) as uncorrected_entries,
  count(*) filter (where status = 'cancelled') as cancelled_entries,
  round(
    count(*) filter (where status in ('confirmed', 'edited') and not was_corrected)::numeric
    / nullif(count(*) filter (where status in ('confirmed', 'edited')), 0), 4) as accuracy
from public.voice_entries
group by shop_id;
revoke all on public.voice_accuracy from public, anon, authenticated;
grant select on public.voice_accuracy to authenticated;

-- ---------------------------------------------------------------- service-role functions (bot)

-- Everything the bot needs about a Telegram user in one call. NULL = unknown user.
-- Items are only returned when the shop has voice enabled.
create function public.voice_context(p_telegram_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user public.app_users;
  v_shop public.shops;
begin
  select * into v_user from public.app_users where telegram_id = p_telegram_id;
  if not found then return null; end if;
  select s.* into v_shop from public.shop_members m join public.shops s on s.id = m.shop_id
    where m.user_id = v_user.id order by m.joined_at limit 1;
  if not found then
    return jsonb_build_object('user_id', v_user.id, 'language', v_user.language, 'shop_id', null);
  end if;
  return jsonb_build_object(
    'user_id', v_user.id, 'language', v_user.language,
    'shop_id', v_shop.id, 'shop_name', v_shop.name,
    'voice_enabled', v_shop.voice_enabled, 'exchange_rate', v_shop.default_exchange_rate,
    'items', case when v_shop.voice_enabled then coalesce((
        select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'aliases', to_jsonb(i.aliases),
                                            'currency', i.currency, 'price_minor', i.price_minor) order by i.name)
        from public.items i where i.shop_id = v_shop.id and i.active), '[]'::jsonb)
      else '[]'::jsonb end);
end $$;

create function public.voice_create_draft(
  p_user_id uuid, p_shop_id uuid, p_transcript text, p_parsed jsonb, p_stt_provider text, p_audio_ms integer)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.shop_members where shop_id = p_shop_id and user_id = p_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if not (select voice_enabled from public.shops where id = p_shop_id) then
    raise exception 'voice_disabled' using errcode = '42501';
  end if;
  insert into public.voice_entries (shop_id, user_id, transcript, parsed, status, stt_provider, audio_ms)
  values (p_shop_id, p_user_id, p_transcript, p_parsed, 'draft', p_stt_provider, p_audio_ms)
  returning id into v_id;
  return v_id;
end $$;

-- Links the sale and marks the entry confirmed. Safe to call twice. Returns the entry's status.
create function public.voice_complete_entry(p_entry_id uuid, p_sale_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.voice_entries;
begin
  select * into v from public.voice_entries where id = p_entry_id for update;
  if not found then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
  if v.status <> 'draft' then return v.status; end if;
  if not exists (select 1 from public.sales where id = p_sale_id and shop_id = v.shop_id) then
    raise exception 'sale_not_in_shop' using errcode = '23503';
  end if;
  update public.voice_entries set status = 'confirmed', sale_id = p_sale_id where id = p_entry_id;
  return 'confirmed';
end $$;

create function public.voice_cancel_entry(p_entry_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.voice_entries;
begin
  select * into v from public.voice_entries where id = p_entry_id for update;
  if not found then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
  if v.status = 'draft' then
    update public.voice_entries set status = 'cancelled' where id = p_entry_id;
    return 'cancelled';
  end if;
  return v.status;
end $$;

-- The Mini App calls this after the owner saved the (edited) sale from the sell screen.
create function public.voice_edit_entry(p_entry_id uuid, p_sale_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.voice_entries;
begin
  select * into v from public.voice_entries where id = p_entry_id for update;
  if not found then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
  perform public.assert_member(v.shop_id);
  if v.status <> 'draft' then return v.status; end if;
  if not exists (select 1 from public.sales where id = p_sale_id and shop_id = v.shop_id) then
    raise exception 'sale_not_in_shop' using errcode = '23503';
  end if;
  update public.voice_entries set status = 'edited', was_corrected = true, sale_id = p_sale_id
    where id = p_entry_id;
  return 'edited';
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'public.voice_context(bigint)', 'public.voice_create_draft(uuid,uuid,text,jsonb,text,integer)',
    'public.voice_complete_entry(uuid,uuid)', 'public.voice_cancel_entry(uuid)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  revoke execute on function public.voice_edit_entry(uuid, uuid) from public, anon;
  grant execute on function public.voice_edit_entry(uuid, uuid) to authenticated, service_role;
end $$;
