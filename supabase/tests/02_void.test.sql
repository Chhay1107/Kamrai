-- void_sale() restores stock and marks the sale voided; sales are never deleted.
begin;
\ir support/fixtures.sql

select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":4}]');
  perform public.void_sale('10000000-0000-0000-0000-000000000001', 'wrong item');
end $$;
reset role;

select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a3'), 10,
  'stock restored to 10 after void');
select tap.is((select status from public.sales where id = '10000000-0000-0000-0000-000000000001'), 'voided',
  'sale marked voided');
select tap.ok((select voided_at is not null and void_reason = 'wrong item' from public.sales
               where id = '10000000-0000-0000-0000-000000000001'), 'voided_at and reason recorded');
select tap.is((select delta from public.stock_movements where reason = 'void'
               and sale_id = '10000000-0000-0000-0000-000000000001'), 4, 'void movement +4 written');

select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is((public.void_sale('10000000-0000-0000-0000-000000000001')).status, 'voided', 'second void is a no-op (idempotent)');
reset role;
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a3'), 10,
  'second void did not restore stock twice');

-- Sales can never be deleted, even by an admin.
select tap.throws($$delete from public.sales where id = '10000000-0000-0000-0000-000000000001'$$,
  'cannot be deleted', 'DELETE on sales is blocked (superuser too)');
select tap.throws($$update public.sales set total_minor = 1 where id = '10000000-0000-0000-0000-000000000001'$$,
  'immutable', 'sale money fields cannot be edited');

-- A void on another Phnom Penh day is refused (must refund instead).
select tap.login('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.create_sale('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2',
    'USD', null, 'cash', '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]', null, null, null, null,
    now() - interval '2 days');
end $$;
select tap.throws($$select public.void_sale('10000000-0000-0000-0000-000000000002')$$, 'void_only_same_day',
  'cannot void a sale from an earlier day');
reset role;
rollback;
