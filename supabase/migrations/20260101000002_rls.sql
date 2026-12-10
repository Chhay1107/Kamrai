-- Row Level Security: a user only sees/changes rows of shops they are a member of.
-- Sales, sale_items, stock_movements, cash_closings are written ONLY through
-- security-definer functions (create_sale, void_sale, refund_sale, close_day).

create function public.is_shop_member(p_shop_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.shop_members m
                 where m.shop_id = p_shop_id and m.user_id = auth.uid())
$$;

alter table public.plans enable row level security;
alter table public.app_users enable row level security;
alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.items enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.cash_closings enable row level security;

-- Supabase grants ALL on new tables to anon/authenticated; take it all back first.
revoke all on public.plans, public.app_users, public.shops, public.shop_members, public.items,
  public.sales, public.sale_items, public.stock_movements, public.cash_closings
  from public, anon, authenticated;

grant select on public.plans to authenticated;
grant select on public.app_users, public.shop_members, public.sales, public.sale_items,
  public.stock_movements, public.cash_closings to authenticated;
grant update (language, first_name) on public.app_users to authenticated;
grant select on public.shops to authenticated;
grant update (name, default_exchange_rate) on public.shops to authenticated;
grant select, insert, update on public.items to authenticated;

create policy plans_read on public.plans for select to authenticated using (true);
create policy app_users_self on public.app_users for select to authenticated using (id = auth.uid());
create policy app_users_self_update on public.app_users for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy shops_member_read on public.shops for select to authenticated
  using (public.is_shop_member(id));
create policy shops_owner_update on public.shops for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy members_read on public.shop_members for select to authenticated
  using (public.is_shop_member(shop_id));
create policy items_read on public.items for select to authenticated
  using (public.is_shop_member(shop_id));
create policy items_insert on public.items for insert to authenticated
  with check (public.is_shop_member(shop_id));
create policy items_update on public.items for update to authenticated
  using (public.is_shop_member(shop_id)) with check (public.is_shop_member(shop_id));
create policy sales_read on public.sales for select to authenticated
  using (public.is_shop_member(shop_id));
create policy sale_items_read on public.sale_items for select to authenticated
  using (public.is_shop_member(shop_id));
create policy stock_movements_read on public.stock_movements for select to authenticated
  using (public.is_shop_member(shop_id));
create policy cash_closings_read on public.cash_closings for select to authenticated
  using (public.is_shop_member(shop_id));
