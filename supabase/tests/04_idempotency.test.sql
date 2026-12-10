-- Inserting the same sale UUID twice does not create a duplicate.
begin;
\ir support/fixtures.sql
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":2}]');
  -- offline retry of the same sale (even with a different payload, the original wins)
  perform public.create_sale('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":2}]');
  perform public.create_sale('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":9}]');
end $$;
select tap.is((public.create_sale('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":2}]')).total_minor, 400::bigint,
  'retry returns the original sale');
reset role;
select tap.is((select count(*)::int from public.sales), 1, 'exactly 1 sale row');
select tap.is((select count(*)::int from public.sale_items), 1, 'exactly 1 sale_items row');
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a3'), 8,
  'stock reduced once (10 - 2), not per retry');
select tap.is((select count(*)::int from public.stock_movements where reason = 'sale'), 1, 'exactly 1 sale movement');

-- Same UUID from a different shop is rejected, not leaked/merged.
select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.throws($$select public.create_sale('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2',
  'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000b3","qty":1}]')$$, 'sale_id_conflict',
  'same UUID in another shop is rejected');
reset role;

-- The primary key itself also blocks a raw duplicate.
select tap.throws($$insert into public.sales (id, shop_id, currency, exchange_rate, total_minor, payment_method)
  values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'USD', 4000, 1, 'khqr')$$,
  'duplicate key', 'primary key rejects a duplicate id');
rollback;
