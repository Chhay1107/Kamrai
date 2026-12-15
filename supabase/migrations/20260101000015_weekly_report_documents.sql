-- Daily and weekly report PDFs for Telegram (founder request 2026-12-15: bring back the old
-- daily + weekly PDF reports on cloud data).
--  * owner_document gains kind 'weekly': the 7 days ending p_date (Phnom Penh business dates).
--  * Report kinds also return the signed-in owner's own Telegram chat id, so the PDF gateway
--    can send the report to that owner only. assert_owner runs first: staff and other shops get nothing.
-- All money still comes from profit_summary; the gateway only formats it.
create or replace function public.owner_document(p_shop_id uuid, p_kind text, p_sale_id uuid default null, p_date date default public.pp_today()) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_sale jsonb; v_summary jsonb; v_rows jsonb; v_uid uuid; v_from date; v_recipient bigint;
begin
  v_uid := public.assert_owner(p_shop_id);
  if p_kind is null or p_kind not in ('invoice','daily','weekly') or p_date is null or p_date > public.pp_today() then
    raise exception 'bad_input' using errcode = '22023'; end if;
  if p_kind = 'invoice' then
    select to_jsonb(s) || jsonb_build_object('discount_minor', (select coalesce(sum(si.discount_minor),0) from public.sale_items si where si.sale_id=s.id),
      'lines', (select coalesce(jsonb_agg(to_jsonb(si) order by si.id),'[]'::jsonb)
      from public.sale_items si where si.sale_id = s.id)) into v_sale from public.sales s where s.id = p_sale_id and s.shop_id = p_shop_id;
    if v_sale is null then raise exception 'sale_not_found' using errcode = '22023'; end if;
  else
    v_from := case when p_kind = 'weekly' then p_date - 6 else p_date end;
    select jsonb_agg(to_jsonb(p)) into v_summary from public.profit_summary(p_shop_id,v_from,p_date) p;
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'business_date',s.business_date,'currency',s.currency,
      'total_minor',s.total_minor,'status',s.status,'payment_method',s.payment_method,'refund_business_date',s.refund_business_date)
      order by s.created_at,s.id),'[]'::jsonb) into v_rows from public.sales s
      where s.shop_id = p_shop_id and (s.business_date between v_from and p_date or s.refund_business_date between v_from and p_date);
    select u.telegram_id into v_recipient from public.app_users u where u.id = v_uid;
  end if;
  return jsonb_build_object('kind',p_kind,'date',p_date,'from',coalesce(v_from,p_date),'generated_at',now(),'shop',public.get_shop_customization(p_shop_id),
    'sale',v_sale,'summary',v_summary,'sales',v_rows,'recipient_telegram_id',v_recipient);
end $$;

-- Nightly job: the owner user ids of a shop, to sign a short-lived owner session for the PDF gateway.
create function public.digest_owner_ids(p_shop_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(m.user_id order by m.user_id), '[]'::jsonb) from public.shop_members m where m.shop_id = p_shop_id and m.role = 'owner'
$$;
revoke execute on function public.digest_owner_ids(uuid) from public, anon, authenticated;
grant execute on function public.digest_owner_ids(uuid) to service_role;
