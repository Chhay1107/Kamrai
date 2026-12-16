-- Bot main menu: figures for the Telegram user's own shop only, same numbers as profit_summary (Home),
-- voided sales left out, low stock (out of stock first), report periods and top products, the language
-- switch kept in step with the Mini App, and bot-only access.
begin;
\ir support/fixtures.sql
update public.shops set onboarding_completed_at = now();
insert into public.items (id, shop_id, name, currency, price_minor, cost_minor, stock_qty) values
  ('00000000-0000-0000-0000-0000000017a1', '00000000-0000-0000-0000-0000000000a2', 'Soap', 'USD', 300, 100, 0),
  ('00000000-0000-0000-0000-0000000017a2', '00000000-0000-0000-0000-0000000000a2', 'Gum <b>', 'USD', 150, 50, 3),
  ('00000000-0000-0000-0000-0000000017a3', '00000000-0000-0000-0000-0000000000a2', 'Candle', 'USD', 500, null, 9);

select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('17000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'USD', 4000, 'cash',
    '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":2}]', p_created_at => now() - interval '2 minutes');
  perform public.create_sale('17000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2', 'USD', 4000, 'khqr',
    '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1},{"item_id":"00000000-0000-0000-0000-0000000017a2","qty":1}]',
    p_created_at => now() - interval '1 minute');
  perform public.create_sale('17000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2', 'USD', 4000, 'cash',
    '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":5}]');
  perform public.void_sale('17000000-0000-0000-0000-000000000003', 'test');
  perform public.create_sale('17000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a2', 'USD', 4000, 'cash',
    '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":4}]', p_created_at => now() - interval '20 days');
  perform public.add_expense('17100000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 100, 'USD', 'rent');
end $$;
reset role;

create temp table m (k text primary key, j jsonb);
grant all on m to public;
set local role service_role;
insert into m values ('main', public.bot_menu(1001)), ('sales', public.bot_menu(1001, 'sales')), ('stock', public.bot_menu(1001, 'stock')),
  ('today', public.bot_menu(1001, 'today')), ('week', public.bot_menu(1001, 'week')), ('month', public.bot_menu(1001, 'month')),
  ('b', public.bot_menu(1002, 'sales')), ('nobody', public.bot_menu(555555));

-- ---------------------------------------------------------------- snapshot = Home's figures
select tap.is((select j->'shop' from m where k = 'main'), '{"name":"Shop A","currency":"USD"}', 'the owner''s own shop');
select tap.is((select j->'summary' from m where k = 'main'), '{"sales_count":2,"sales_minor":750,"profit_minor":450}',
  'today: 2 sales (voided left out), $7.50, profit 7.50 - 2.00 cost - 1.00 expense');
select tap.is((select (j->'summary'->>'sales_minor')::bigint from m where k = 'main'),
  (select net_sales_minor from public.profit_summary_internal('00000000-0000-0000-0000-0000000000a2', public.pp_today(), public.pp_today())
   where currency = 'USD'), 'same sales figure as profit_summary (Home)');
select tap.is((select j->>'language' from m where k = 'main'), 'km', 'language is the shop''s language');

-- ---------------------------------------------------------------- today's sales
select tap.is((select j->'payments' from m where k = 'sales'), '{"cash_minor":400,"khqr_minor":350}', 'payments split like Home');
select tap.is((select jsonb_array_length(j->'recent') from m where k = 'sales'), 2, 'recent: today''s completed sales only');
select tap.is((select j->'recent'->0 from m where k = 'sales'), '{"name":"Tea","more":1,"total_minor":350,"currency":"USD"}',
  'newest first, first line name and how many more lines');

-- ---------------------------------------------------------------- stock
select tap.is((select jsonb_path_query_array(j->'low', '$[*].name') from m where k = 'stock'), '["Soap", "Gum <b>", "Tea"]',
  'low stock: out of stock first; then by quantity left; other shops left out');
select tap.is((select (j->'low'->1->>'stock_qty')::int from m where k = 'stock'), 2, 'quantity left after the sale');
select tap.is((select (j->>'low_count')::int from m where k = 'stock'), 3, 'count of low items');
select tap.ok((select j->'low'->0 ? 'item_id' from m where k = 'stock'), 'item id kept for the restock button');

-- ---------------------------------------------------------------- reports
select tap.is((select j->'top' from m where k = 'today'), '[{"name":"Tea","qty":3},{"name":"Gum <b>","qty":1}]',
  'today''s top products by quantity');
select tap.is((select j->>'from' from m where k = 'week'),
  (public.pp_today() - (extract(isodow from public.pp_today())::int - 1))::text, 'week starts on Monday');
select tap.is((select j->>'from' from m where k = 'month'), (public.pp_today() - 29)::text, 'month = last 30 days, as the app');
select tap.is((select j->'summary'->>'sales_minor' from m where k = 'month'), '1550', 'month includes the sale 20 days ago');
select tap.is((select j->'top'->0 from m where k = 'month'), '{"name":"Tea","qty":7}', 'month top product');
select tap.ok((select not (j ? 'top') and not (j ? 'low') from m where k = 'main'), 'main view reads only the snapshot');

-- ---------------------------------------------------------------- isolation
select tap.is((select j->'shop'->>'name' from m where k = 'b'), 'Shop B', 'owner B gets shop B');
select tap.is((select j->'summary' from m where k = 'b'), '{"sales_count":0,"sales_minor":0,"profit_minor":0}', 'no sales of shop A');
select tap.is((select j->'recent' from m where k = 'b'), '[]', 'no recent sales of shop A');
select tap.is((select j from m where k = 'nobody'), '{"shop":null,"account":false}', 'unknown Telegram user: no shop');
select tap.throws($$select public.bot_menu(1001, 'all')$$, 'bad_view', 'unknown view refused');

-- ---------------------------------------------------------------- unknown cost -> profit not available
reset role;
select tap.login('00000000-0000-0000-0000-0000000000a1');
select public.create_sale('17000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000a2', 'USD', 4000, 'khqr',
  '[{"item_id":"00000000-0000-0000-0000-0000000017a3","qty":1}]');
reset role;
set local role service_role;
select tap.is(public.bot_menu(1001)->'summary', '{"sales_count":3,"sales_minor":1250,"profit_minor":null}',
  'a product without cost: profit null, not 0');

-- ---------------------------------------------------------------- language
select tap.is(public.bot_set_language(1001, 'en'), 'en', 'language saved');
select tap.is(public.bot_menu(1001)->>'language', 'en', 'the menu reads the new language');
select tap.is(public.bot_set_language(555555, 'en'), null, 'no shop: nothing saved');
select tap.throws($$select public.bot_set_language(1001, 'fr')$$, 'bad_language', 'only km or en');
reset role;
select tap.is((select language from public.shops where id = '00000000-0000-0000-0000-0000000000a2'), 'en', 'Mini App shop language follows');
select tap.is((select language from public.app_users where telegram_id = 1001), 'en', 'user language follows');
select tap.is((select language from public.shops where id = '00000000-0000-0000-0000-0000000000b2'), 'km', 'other shop unchanged');

-- ---------------------------------------------------------------- shop not set up yet; access
update public.shops set onboarding_completed_at = null where id = '00000000-0000-0000-0000-0000000000b2';
set local role service_role;
select tap.is(public.bot_menu(1002), '{"shop":null,"account":true}', 'set-up not finished: account but no shop');
reset role;
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.throws($$select public.bot_menu(1001)$$, 'permission denied', 'owners cannot call the bot functions from the app');
select tap.throws($$select public.bot_set_language(1001, 'km')$$, 'permission denied', 'nor the language switch');
reset role;
rollback;
