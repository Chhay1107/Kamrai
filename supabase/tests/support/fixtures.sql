-- Two shops with one owner each. Included at the top of every test file (inside its transaction).
-- Users: A = ...a1, B = ...b1.  Shops: A = ...a2, B = ...b2.
-- Shop A items: Tea $2.00 cost $0.50 stock 10 (...a3);  Noodles 4000 KHR cost 1000 KHR stock 20 (...a4).
-- Shop B item: Coffee $3.00 cost $1.00 stock 5 (...b3).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@test'), ('00000000-0000-0000-0000-0000000000b1', 'b@test');
insert into public.app_users (id, telegram_id, first_name, language) values
  ('00000000-0000-0000-0000-0000000000a1', 1001, 'Alice', 'en'),
  ('00000000-0000-0000-0000-0000000000b1', 1002, 'Bora', 'km');
insert into public.shops (id, name, owner_id, default_exchange_rate) values
  ('00000000-0000-0000-0000-0000000000a2', 'Shop A', '00000000-0000-0000-0000-0000000000a1', 4000),
  ('00000000-0000-0000-0000-0000000000b2', 'Shop B', '00000000-0000-0000-0000-0000000000b1', 4100);
insert into public.shop_members (shop_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'owner');
insert into public.items (id, shop_id, name, currency, price_minor, cost_minor, stock_qty) values
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a2', 'Tea', 'USD', 200, 50, 10),
  ('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a2', 'Noodles', 'KHR', 4000, 1000, 20),
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b2', 'Coffee', 'USD', 300, 100, 5);
