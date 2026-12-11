-- The Mini App saves sales in its own store, not in public.sales, so an entry resolved from the
-- Edit screen has no Supabase sale to link. Allow status 'edited' without sale_id.
-- 'confirmed' (bot Confirm) still always has one.
alter table public.voice_entries drop constraint voice_entries_check;
alter table public.voice_entries add constraint voice_entries_sale_link_check check (
  (status <> 'confirmed' or sale_id is not null)            -- bot confirm always links its sale
  and (sale_id is null or status in ('confirmed', 'edited'))
);

-- Called by the Mini App (as the signed-in member) after the owner saved the pre-filled sale.
--   p_corrected = the saved sale differs from the draft (items, quantities or payment).
-- Entry becomes 'edited'. voice_accuracy counts it as accurate only when p_corrected = false.
-- p_sale_id is optional: pass it only if the sale also exists in public.sales.
-- Idempotent: an entry that is no longer a draft is returned unchanged (its status tells the caller,
-- e.g. 'confirmed' = the owner also tapped Confirm in the chat => possible duplicate sale).
drop function public.voice_edit_entry(uuid, uuid);
create function public.voice_resolve_in_app(p_entry_id uuid, p_corrected boolean, p_sale_id uuid default null)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.voice_entries;
begin
  select * into v from public.voice_entries where id = p_entry_id for update;
  if not found then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
  perform public.assert_member(v.shop_id);
  if v.status <> 'draft' then return v.status; end if;
  if p_sale_id is not null and not exists (select 1 from public.sales where id = p_sale_id and shop_id = v.shop_id) then
    raise exception 'sale_not_in_shop' using errcode = '23503';
  end if;
  update public.voice_entries
    set status = 'edited', was_corrected = coalesce(p_corrected, true), sale_id = p_sale_id
    where id = p_entry_id;
  return 'edited';
end $$;
revoke execute on function public.voice_resolve_in_app(uuid, boolean, uuid) from public, anon;
grant execute on function public.voice_resolve_in_app(uuid, boolean, uuid) to authenticated, service_role;
