-- Capture to Entries: when the owner sends a page that is already saved, the bot says what was saved
-- (counts and totals) instead of only "already saved". capture_begin is unchanged except that a duplicate of a
-- completed import also returns its stored result, without the internal sale and expense ids.
-- Grants are kept by create or replace (service_role only, from 20260101000016).
create or replace function public.capture_begin(p_user_id uuid, p_shop_id uuid, p_file_unique_id text, p_sha256 text)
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
                            'entry_count', v.entry_count, 'review_count', v.review_count,
                            'result', case when v.status = 'completed' then v.result - 'sale_ids' - 'expense_ids' end);
end $$;

