-- B1 only: retained customization and owner-authorized document data.
alter table public.shops add column invoice_template jsonb not null default
  '{"businessName":"","phone":"","footer":"","accent":"green","showSignature":true,"language":"km"}'::jsonb;
alter table public.items
  add column name_km text not null default '',
  add column category text not null default 'General',
  add column visual text not null default 'package',
  add column photo_url text,
  add column frequently_sold boolean not null default false,
  add column verified boolean not null default true;

create function public.valid_invoice_template(v jsonb) returns boolean language sql immutable as $$
  select coalesce(jsonb_typeof(v) = 'object' and v ?& array['businessName','phone','footer','accent','showSignature','language']
    and (v - array['businessName','phone','footer','accent','showSignature','language']) = '{}'::jsonb
    and jsonb_typeof(v->'businessName') = 'string' and length(v->>'businessName') <= 120
    and jsonb_typeof(v->'phone') = 'string' and length(v->>'phone') <= 60
    and jsonb_typeof(v->'footer') = 'string' and length(v->>'footer') <= 500
    and v->>'accent' in ('green','ink','blue') and jsonb_typeof(v->'showSignature') = 'boolean'
    and v->>'language' in ('km','en'), false)
$$;
alter table public.shops add constraint valid_invoice_template check (public.valid_invoice_template(invoice_template));
alter table public.items add constraint valid_item_metadata check (
  length(name_km) <= 200 and length(category) between 1 and 120
  and visual in ('water','noodles','soda','coffee','chips','milk','eggs','rice','food','shirt','bag','package')
  and (photo_url is null or (length(photo_url) <= 700000 and photo_url ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$')));

-- INSERT already has a table grant. Non-default customization on insert must also be owner-authorized.
-- UPDATE of these columns has no authenticated grant; only the owner RPC below may write it.
create function public.guard_item_metadata_insert() returns trigger language plpgsql as $$
begin
  if new.name_km <> '' or new.category <> 'General' or new.visual <> 'package' or new.photo_url is not null
      or new.frequently_sold or not new.verified then perform public.assert_owner(new.shop_id); end if;
  return new;
end $$;
create trigger item_metadata_insert before insert on public.items for each row execute function public.guard_item_metadata_insert();

create function public.get_shop_customization(p_shop_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner(p_shop_id);
  return (select jsonb_build_object('shop_id', id, 'name', name, 'shop_type', shop_type,
    'base_currency', base_currency, 'default_exchange_rate', default_exchange_rate,
    'language', language, 'invoice_template', invoice_template) from public.shops where id = p_shop_id);
end $$;

create function public.update_shop_customization(p_shop_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.shops; v jsonb;
begin
  perform public.assert_owner(p_shop_id);
  if p_patch is null or jsonb_typeof(p_patch) <> 'object'
    or (p_patch - array['name','shop_type','language','default_exchange_rate','invoice_template']) <> '{}'::jsonb then
    raise exception 'bad_input' using errcode = '22023'; end if;
  select * into s from public.shops where id = p_shop_id for update;
  v := jsonb_build_object('name',s.name,'shop_type',s.shop_type,'language',s.language,
    'default_exchange_rate',s.default_exchange_rate,'invoice_template',s.invoice_template) || p_patch;
  if jsonb_typeof(v->'name') <> 'string' or length(btrim(v->>'name')) not between 1 and 60
    or (v->>'shop_type' is not null and v->>'shop_type' not in ('drinks_food','accessories_goods','general'))
    or jsonb_typeof(v->'language') <> 'string' or v->>'language' not in ('km','en')
    or jsonb_typeof(v->'default_exchange_rate') <> 'number'
    or (v->>'default_exchange_rate')::numeric not between 1 and 100000
    or trunc((v->>'default_exchange_rate')::numeric) <> (v->>'default_exchange_rate')::numeric
    or not public.valid_invoice_template(v->'invoice_template') then
    raise exception 'bad_input' using errcode = '22023'; end if;
  update public.shops set name = btrim(v->>'name'), shop_type = v->>'shop_type', language = v->>'language',
    default_exchange_rate = (v->>'default_exchange_rate')::numeric, invoice_template = v->'invoice_template' where id = p_shop_id;
  return public.get_shop_customization(p_shop_id);
end $$;

create function public.set_item_metadata(p_item_id uuid, p_patch jsonb) returns public.items
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.items; v jsonb;
begin
  select * into i from public.items where id = p_item_id for update;
  if not found then raise exception 'item_not_found' using errcode = '22023'; end if;
  perform public.assert_owner(i.shop_id);
  if p_patch is null or jsonb_typeof(p_patch) <> 'object'
    or (p_patch - array['name_km','category','visual','photo_url','frequently_sold','verified']) <> '{}'::jsonb then
    raise exception 'bad_input' using errcode = '22023'; end if;
  v := jsonb_build_object('name_km',i.name_km,'category',i.category,'visual',i.visual,'photo_url',i.photo_url,
    'frequently_sold',i.frequently_sold,'verified',i.verified) || p_patch;
  if jsonb_typeof(v->'name_km') <> 'string' or length(v->>'name_km') > 200
    or jsonb_typeof(v->'category') <> 'string' or length(v->>'category') not between 1 and 120
    or jsonb_typeof(v->'visual') <> 'string' or v->>'visual' not in ('water','noodles','soda','coffee','chips','milk','eggs','rice','food','shirt','bag','package')
    or jsonb_typeof(v->'frequently_sold') <> 'boolean' or jsonb_typeof(v->'verified') <> 'boolean'
    or (v->'photo_url' <> 'null'::jsonb and (jsonb_typeof(v->'photo_url') <> 'string'
      or length(v->>'photo_url') > 700000 or v->>'photo_url' !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$')) then
    raise exception 'bad_input' using errcode = '22023'; end if;
  update public.items set name_km = v->>'name_km', category = v->>'category', visual = v->>'visual', photo_url = v->>'photo_url',
    frequently_sold = (v->>'frequently_sold')::boolean, verified = (v->>'verified')::boolean where id = p_item_id returning * into i;
  return i;
end $$;

create function public.owner_document(p_shop_id uuid, p_kind text, p_sale_id uuid default null, p_date date default public.pp_today()) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_sale jsonb; v_summary jsonb; v_rows jsonb;
begin
  perform public.assert_owner(p_shop_id);
  if p_kind is null or p_kind not in ('invoice','daily') or p_date is null or p_date > public.pp_today() then
    raise exception 'bad_input' using errcode = '22023'; end if;
  if p_kind = 'invoice' then
    select to_jsonb(s) || jsonb_build_object('discount_minor', (select coalesce(sum(si.discount_minor),0) from public.sale_items si where si.sale_id=s.id),
      'lines', (select coalesce(jsonb_agg(to_jsonb(si) order by si.id),'[]'::jsonb)
      from public.sale_items si where si.sale_id = s.id)) into v_sale from public.sales s where s.id = p_sale_id and s.shop_id = p_shop_id;
    if v_sale is null then raise exception 'sale_not_found' using errcode = '22023'; end if;
  else
    select jsonb_agg(to_jsonb(p)) into v_summary from public.profit_summary(p_shop_id,p_date,p_date) p;
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'business_date',s.business_date,'currency',s.currency,
      'total_minor',s.total_minor,'status',s.status,'payment_method',s.payment_method,'refund_business_date',s.refund_business_date)
      order by s.created_at,s.id),'[]'::jsonb) into v_rows from public.sales s
      where s.shop_id = p_shop_id and (s.business_date = p_date or s.refund_business_date = p_date);
  end if;
  return jsonb_build_object('kind',p_kind,'date',p_date,'generated_at',now(),'shop',public.get_shop_customization(p_shop_id),
    'sale',v_sale,'summary',v_summary,'sales',v_rows);
end $$;

revoke execute on function public.get_shop_customization(uuid), public.update_shop_customization(uuid,jsonb),
  public.set_item_metadata(uuid,jsonb), public.owner_document(uuid,text,uuid,date) from public, anon;
grant execute on function public.get_shop_customization(uuid), public.update_shop_customization(uuid,jsonb),
  public.set_item_metadata(uuid,jsonb), public.owner_document(uuid,text,uuid,date) to authenticated;
