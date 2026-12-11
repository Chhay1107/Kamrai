-- TEST DATA ONLY. Not a migration: run it by hand in the Supabase SQL Editor.
-- Creates one owner (you), one shop "Test Cafe" and five sample items, with voice entry turned ON.
-- Safe to run again: nothing is duplicated.
--
-- 1. Put your Telegram user id below (a number, e.g. from @userinfobot).
-- 2. Run the whole file.
-- 3. Reload the admin dashboard: "Test Cafe" appears under Shops.
--
-- Item names match samples/voice/catalog.json, so the voice benchmark recordings work as written.
-- For the Mini App's "Edit" prefill, the products in your Mini App must have these same names.

do $seed$
declare
  v_telegram_id constant bigint := 1039976686;                 -- <<< REPLACE 0 WITH YOUR TELEGRAM USER ID
  v_user uuid;
  v_shop uuid;
begin
  if v_telegram_id <= 0 then
    raise exception 'Edit the file first: set v_telegram_id to your Telegram user id.';
  end if;

  -- the owner: same placeholder email format the telegram-auth function uses
  select id into v_user from public.app_users where telegram_id = v_telegram_id;
  if v_user is null then
    v_user := gen_random_uuid();
    insert into auth.users (id, aud, role, email, email_confirmed_at)
      values (v_user, 'authenticated', 'authenticated', 'tg' || v_telegram_id || '@telegram.kamrai.invalid', now());
    insert into public.app_users (id, telegram_id, first_name, language)
      values (v_user, v_telegram_id, 'Test owner', 'km');
  end if;

  -- the shop (reuse it if this user already has "Test Cafe")
  select id into v_shop from public.shops where owner_id = v_user and name = 'Test Cafe';
  if v_shop is null then
    insert into public.shops (name, owner_id, default_exchange_rate, voice_enabled)
      values ('Test Cafe', v_user, 4000, true) returning id into v_shop;
    insert into public.shop_members (shop_id, user_id, role) values (v_shop, v_user, 'owner');
  end if;

  -- items: price/cost in minor units (USD cents, KHR riel)
  insert into public.items (shop_id, name, currency, price_minor, cost_minor, stock_qty, aliases)
  select v_shop, i.name, i.currency, i.price, i.cost, 50, i.aliases
  from (values
    ('Iced Coffee',   'USD',  250,  100, array['កាហ្វេទឹកកក','coffee']),
    ('Croissant',     'USD',  150,   60, array['ក្រូសង់']),
    ('Bottled Water', 'KHR', 2000, 1000, array['ទឹកដប','water']),
    ('Noodle Soup',   'KHR', 6000, 3000, array['គុយទាវ']),
    ('Fried Rice',    'KHR', 8000, 4000, array['បាយឆា'])
  ) as i(name, currency, price, cost, aliases)
  where not exists (select 1 from public.items x where x.shop_id = v_shop and x.name = i.name);

  raise notice 'Test Cafe ready: shop %, owner user %', v_shop, v_user;
end
$seed$;
