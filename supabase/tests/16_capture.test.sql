-- Capture to Entries: bot-only drafts, duplicate photos, owner-only save, validation, no stock change,
-- idempotent save, dashboard figures, one-time notice, and create_sale unchanged for normal sales.
begin;
\ir support/fixtures.sql
update public.shops set onboarding_completed_at = now();

create temp table ids (k text primary key, id uuid);
grant all on ids to public;
create temp table r (k text primary key, v jsonb);
grant all on r to public;

-- ---------------------------------------------------------------- bot side (service role)
set local role service_role;
select tap.is(public.capture_context(555555), null::jsonb, 'unknown Telegram user -> null');
select tap.is(public.capture_context(1001)->>'shop_id', '00000000-0000-0000-0000-0000000000a2', 'context finds the owned shop');
select tap.is(jsonb_array_length(public.capture_context(1001)->'items'), 2, 'context lists only this shop''s active products');
select tap.ok(public.capture_context(1001)->>'items' not like '%Coffee%', 'another shop''s products never leak');

insert into r select 'b1', public.capture_begin('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'fu-1', repeat('a', 64));
insert into ids select 'imp1', (v->>'import_id')::uuid from r where k = 'b1';
select tap.is((select v->>'status' from r where k = 'b1'), 'processing', 'new photo -> processing');
select tap.is(public.capture_begin('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'fu-2', repeat('a', 64))->>'duplicate',
  'true', 'same photo bytes again -> duplicate, no second import');
select tap.throws($$select public.capture_begin('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 'fu-3', repeat('b', 64))$$,
  'not_the_owner', 'only the shop owner can start an import');
select tap.throws($$select public.capture_set_photo((select id from ids where k = 'imp1'), '00000000-0000-0000-0000-0000000000b2/x.jpg')$$,
  'bad_photo_path', 'photo path must be <shop>/<import>.<ext>');
select public.capture_set_photo((select id from ids where k = 'imp1'),
  '00000000-0000-0000-0000-0000000000a2/' || (select id from ids where k = 'imp1') || '.jpg');
select tap.throws($$select public.capture_finish((select id from ids where k = 'imp1'), 'ready', '{"entries":[]}', 'm', '{}')$$,
  'ready_needs_entries', 'ready needs at least one entry');
select tap.is(public.capture_finish((select id from ids where k = 'imp1'), 'ready',
  '{"entries":[{"item":"Tea","needs_review":[]},{"item":"Rice","needs_review":["amount"]},{"item":"Taxi","needs_review":[]}]}',
  'claude-opus-5-5', '{"input_tokens":4000}'), 'ready', 'finish -> ready');
select tap.is((select (entry_count, review_count)::text from public.capture_imports where id = (select id from ids where k = 'imp1')),
  '(3,1)', 'entry and needs-review counts stored');
select tap.is(public.capture_finish((select id from ids where k = 'imp1'), 'failed', null, 'm', '{}', 'x'), 'ready',
  'a finished import cannot be finished again');

-- failed import may be retried; an import of shop B for the RLS checks
insert into r select 'b2', public.capture_begin('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'fu-4', repeat('c', 64));
insert into ids select 'imp2', (v->>'import_id')::uuid from r where k = 'b2';
select public.capture_finish((select id from ids where k = 'imp2'), 'failed', null, 'm', null, 'ai_unavailable');
select tap.is(public.capture_begin('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'fu-4', repeat('c', 64))->>'retry',
  'true', 'a failed photo can be sent again (retry)');
select tap.is((select attempts from public.capture_imports where id = (select id from ids where k = 'imp2')), 2, 'retry counted');
insert into r select 'b3', public.capture_begin('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2', 'fu-5', repeat('a', 64));
select tap.is((select v->>'status' from r where k = 'b3'), 'processing', 'the same photo in ANOTHER shop is its own import');
reset role;

-- ---------------------------------------------------------------- what a signed-in user may do
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.throws($$select public.capture_context(1001)$$, 'permission denied', 'users cannot call bot functions (context)');
select tap.throws($$select public.capture_begin('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'f', repeat('d', 64))$$,
  'permission denied', 'users cannot start imports');
select tap.throws($$select public.capture_finish((select id from ids where k = 'imp1'), 'ready', '{"entries":[{}]}', 'm', '{}')$$,
  'permission denied', 'users cannot write AI results');
select tap.throws($$update public.capture_imports set status = 'completed'$$, 'permission denied', 'no direct writes to imports');
select tap.is((select count(*)::int from public.capture_imports), 2, 'owner A sees only shop A imports');
reset role;

select tap.login('00000000-0000-0000-0000-0000000000b1');
select tap.is((select count(*)::int from public.capture_imports where id = (select id from ids where k = 'imp1')), 0, 'owner B cannot read shop A import');
select tap.throws($$select public.capture_save((select id from ids where k = 'imp1'),
  '[{"type":"expense","date":"2026-01-01","currency":"USD","amount_minor":100}]')$$, 'not_the_owner', 'owner B cannot save shop A import');
select tap.throws($$select public.capture_cancel((select id from ids where k = 'imp1'))$$, 'not_the_owner', 'owner B cannot cancel shop A import');
reset role;

-- ---------------------------------------------------------------- validation: nothing is written on any error
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.throws(format($$select public.capture_save('%s', '[]')$$, (select id from ids where k = 'imp1')), 'no_entries', 'empty list refused');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"sale","date":"%s","currency":"USD","name":"Tea","qty":1,"unit_price_minor":100}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today() + 1), 'future_date:1', 'future date refused');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"sale","date":"2026-13-40","currency":"USD","name":"Tea","qty":1,"unit_price_minor":100}]')$$,
  (select id from ids where k = 'imp1')), 'bad_date:1', 'impossible date refused');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"expense","date":"%s","currency":"USD","amount_minor":5},{"type":"sale","date":"%s","currency":"EUR","name":"Tea","qty":1,"unit_price_minor":100}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today(), public.pp_today()), 'bad_currency:2', 'error names the bad row');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"expense","date":"%s","currency":"KHR","amount_minor":5000}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today()), 'wrong_currency:1', 'riel entry refused in a dollar shop');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"sale","date":"%s","currency":"USD","qty":1,"unit_price_minor":100}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today()), 'name_required:1', 'a sale needs an item name');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"sale","date":"%s","currency":"USD","name":"Tea","unit_price_minor":100}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today()), 'bad_amount:1', 'missing quantity refused');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"sale","date":"%s","currency":"USD","name":"Tea","qty":1.5,"unit_price_minor":100}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today()), 'bad_amount:1', 'fractional quantity refused');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"sale","date":"%s","currency":"USD","name":"Tea","qty":1,"unit_price_minor":0}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today()), 'bad_amount:1', 'zero price refused');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"expense","date":"%s","currency":"USD"}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today()), 'bad_amount:1', 'expense needs an amount');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"expense","date":"%s","currency":"USD","amount_minor":100,"category":"owner_withdrawal"}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today()), 'bad_category:1', 'owner withdrawal is not an import category');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"sale","date":"%s","currency":"USD","name":"Coffee","qty":1,"unit_price_minor":100,"item_id":"00000000-0000-0000-0000-0000000000b3"}]')$$,
  (select id from ids where k = 'imp1'), public.pp_today()), 'item_not_found:1', 'another shop''s product refused');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"sale","date":"%s","currency":"USD","name":"Tea","qty":1,"unit_price_minor":100}]')$$,
  (select id from ids where k = 'imp2'), public.pp_today()), 'import_not_ready', 'an import still processing cannot be saved');
select tap.is((select count(*)::int from public.sales) + (select count(*)::int from public.expenses), 0, 'no record written by any refused save');

-- ---------------------------------------------------------------- the real save
-- Row 1: matched Tea x2 at the notebook price 1.50 (catalog says 2.00), 3 days ago.
-- Row 2: unmatched "Rice" 1.25 x3, 3 days ago.   Row 3: expense Taxi 2.00 USD, 2 days ago.
insert into r select 'save1', public.capture_save((select id from ids where k = 'imp1'), format(
  '[{"type":"sale","date":"%1$s","currency":"USD","name":"Tea","qty":2,"unit_price_minor":150,"item_id":"00000000-0000-0000-0000-0000000000a3"},
    {"type":"sale","date":"%1$s","currency":"USD","name":"Rice","qty":3,"unit_price_minor":125},
    {"type":"expense","date":"%2$s","currency":"USD","name":"Taxi","amount_minor":200,"category":"transportation"}]',
  public.pp_today() - 3, public.pp_today() - 2)::jsonb);
select tap.is((select (v->>'saved', v->>'sales', v->>'expenses')::text from r where k = 'save1'), '(3,2,1)', 'save reports 3 rows: 2 sales, 1 expense');
select tap.is((select v->'totals' from r where k = 'save1'),
  '{"USD":{"sales_minor":675,"expenses_minor":200}}'::jsonb, 'totals per currency');
select tap.is((select count(*)::int from public.sales where note = 'Notebook import' and business_date = public.pp_today() - 3), 2,
  'sales saved on the notebook date (business date)');
select tap.is((select (si.item_id::text, si.qty, si.unit_price_minor, si.unit_cost_minor)::text from public.sale_items si join public.sales s on s.id = si.sale_id
                where si.name = 'Tea'), '(00000000-0000-0000-0000-0000000000a3,2,150,50)', 'matched line keeps the product, notebook price and known cost');
select tap.is((select (si.item_id, si.unit_cost_minor)::text from public.sale_items si where si.name = 'Rice'), '(,)', 'unmatched line: no product, cost unknown');
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a3'), 10, 'historical import does not change stock');
select tap.is((select count(*)::int from public.stock_movements where reason = 'sale'), 0, 'no stock movement logged for the import');
select tap.is((select (amount_minor, currency, category, expense_date = public.pp_today() - 2, note)::text from public.expenses),
  '(200,USD,transportation,t,"Notebook import: Taxi")', 'expense saved through add_expense with its date');
select tap.is((select (status, result is not null, completed_at is not null)::text from public.capture_imports where id = (select id from ids where k = 'imp1')),
  '(completed,t,t)', 'import marked completed with its result');
select tap.ok((select (v->'sale_ids') @> to_jsonb(array(select id::text from public.sales)) from r where k = 'save1'), 'result links the created sales');

-- dashboard figures read the same rows
select tap.is((select net_sales_minor from public.profit_summary('00000000-0000-0000-0000-0000000000a2', public.pp_today() - 3, public.pp_today() - 3) where currency = 'USD'),
  675::bigint, 'profit_summary shows the imported sales on their date');
select tap.is((select operating_expenses_minor from public.profit_summary('00000000-0000-0000-0000-0000000000a2', public.pp_today() - 2, public.pp_today() - 2) where currency = 'USD'),
  200::bigint, 'profit_summary shows the imported expense on its date');

-- pressing Save again (or a retried request) creates nothing
select tap.is((public.capture_save((select id from ids where k = 'imp1'), '[{"type":"expense","date":"2026-01-01","currency":"USD","amount_minor":999}]')->>'already_saved'),
  'true', 'second save returns the stored result');
select tap.is((select count(*)::int from public.sales) * 10 + (select count(*)::int from public.expenses), 21, 'still 2 sales and 1 expense');
select tap.is(public.capture_cancel((select id from ids where k = 'imp1')), 'completed', 'a saved import cannot be cancelled');
-- the same page sent again: the bot learns what was saved (0018), still no second import
reset role;
set local role service_role;
insert into r select 'dup', public.capture_begin('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'fu-9', repeat('a', 64));
reset role;
select tap.is((select (v->>'duplicate', v->>'status', v->'result'->>'saved', v->'result'->>'sales')::text from r where k = 'dup'),
  '(true,completed,3,2)', 'saved page again -> duplicate with what was saved');
select tap.ok((select not (v->'result' ? 'sale_ids') and not (v->'result' ? 'expense_ids') from r where k = 'dup'), 'no internal ids');
select tap.login('00000000-0000-0000-0000-0000000000a1');

-- a normal sale later in the same transaction still takes stock (the import flag does not leak)
select public.create_sale('71000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'USD', null, 'cash',
  '[{"item_id":"00000000-0000-0000-0000-0000000000a3","qty":1}]');
select tap.is((select stock_qty from public.items where id = '00000000-0000-0000-0000-0000000000a3'), 9, 'normal sales still reduce stock');

-- one-time Telegram notice
select tap.is((public.capture_notice((select id from ids where k = 'imp1'))->>'recipient_telegram_id'), '1001', 'notice goes to the owner''s own chat');
select tap.is((public.capture_notice((select id from ids where k = 'imp1'))->>'already'), 'true', 'notice is given only once');
select tap.throws(format($$select public.capture_notice('%s')$$, (select id from ids where k = 'imp2')), 'import_not_saved', 'no notice for an unsaved import');
reset role;

-- cancel a ready draft
set local role service_role;
select public.capture_finish((select id from ids where k = 'imp2'), 'ready', '{"entries":[{"needs_review":[]}]}', 'm', '{}');
reset role;
select tap.login('00000000-0000-0000-0000-0000000000a1');
select tap.is(public.capture_cancel((select id from ids where k = 'imp2')), 'cancelled', 'owner can discard a draft');
select tap.throws(format($$select public.capture_save('%s', '[{"type":"expense","date":"%s","currency":"USD","amount_minor":5}]')$$,
  (select id from ids where k = 'imp2'), public.pp_today()), 'import_not_ready', 'a discarded draft cannot be saved');
reset role;
rollback;
