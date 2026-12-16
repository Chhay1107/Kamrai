import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankRow, draftRows, pageDate, draftStatus, draftTotals, matchItem, pageTotalCheck, rowAmount, rowProblems, saveEntries, type DraftRow, type ExtractedEntry } from './captureDraft.ts';
import { parseLaunchTarget } from './launchTarget.ts';

const TODAY = '2026-12-16';
const ITEMS = [
  { id: 'tea', name: 'Tea', name_km: 'តែ', currency: 'USD', active: true },
  { id: 'noodle', name: 'Noodles', name_km: 'មី', currency: 'KHR', active: true },
  { id: 'old', name: 'Coffee', name_km: '', currency: 'USD', active: false },
];
const entry = (o: Partial<ExtractedEntry> = {}): ExtractedEntry => ({ id: 'e1', row: 1, type: 'sale', date: '2026-12-15', item: 'Tea', qty: 2,
  unit_price_minor: 150, amount_minor: 300, currency: 'USD', category: null, needs_review: [], ...o });
const row = (o: Partial<DraftRow> = {}): DraftRow => ({ ...draftRows([entry()], ITEMS)[0], ...o });

test('products match by exact name or Khmer name in the same currency only', () => {
  assert.equal(matchItem(' tea ', 'USD', ITEMS)?.id, 'tea');
  assert.equal(matchItem('តែ', 'USD', ITEMS)?.id, 'tea');
  assert.equal(matchItem('Tea', 'KHR', ITEMS), null, 'other currency');
  assert.equal(matchItem('Teas', 'USD', ITEMS), null, 'no fuzzy matching');
  assert.equal(matchItem('Coffee', 'USD', ITEMS), null, 'archived products are not matched');
  assert.equal(matchItem('មី', 'KHR', ITEMS)?.id, 'noodle');
});

test('AI rows become editable rows; unsure rows start unchecked', () => {
  const [a, b, c] = draftRows([
    entry(),
    entry({ id: 'e2', item: 'Ice', qty: 1, unit_price_minor: 5000, amount_minor: 5000, currency: 'KHR', needs_review: ['amount'] }),
    entry({ id: 'e3', type: 'expense', item: 'Taxi', qty: null, unit_price_minor: null, amount_minor: 1250, category: 'transportation' }),
  ], ITEMS);
  assert.deepEqual([a.itemId, a.name, a.qty, a.unitPrice, a.amount, a.checked], ['tea', 'Tea', '2', '1.50', '3', true]);
  assert.deepEqual([b.itemId, b.unitPrice, b.flags, b.checked], [null, '5000', ['amount'], false]);
  assert.deepEqual([c.type, c.amount, c.category, c.itemId], ['expense', '12.50', 'transportation', null]);
  const d = draftRows([entry({ currency: null, date: null, qty: null, unit_price_minor: null, category: 'bribes' })], ITEMS)[0];
  assert.deepEqual([d.currency, d.date, d.qty, d.unitPrice, d.category], [null, '', '', '', 'other']);
});

test('each row is checked like capture_save checks it', () => {
  assert.deepEqual(rowProblems(row(), TODAY), []);
  assert.deepEqual(rowProblems(row({ date: '2026-12-17' }), TODAY), ['date'], 'future');
  assert.deepEqual(rowProblems(row({ date: '1999-12-31' }), TODAY), ['date']);
  assert.deepEqual(rowProblems(row({ date: '2026-02-30' }), TODAY), ['date']);
  assert.deepEqual(rowProblems(row({ type: null }), TODAY), ['type']);
  assert.deepEqual(rowProblems(row({ currency: null }), TODAY).sort(), ['currency', 'unit_price']);
  assert.deepEqual(rowProblems(row({ name: ' ' }), TODAY), ['item'], 'sales need a name even when matched');
  assert.deepEqual(rowProblems(row({ qty: '1.5' }), TODAY), ['qty']);
  assert.deepEqual(rowProblems(row({ qty: '0' }), TODAY), ['qty']);
  assert.deepEqual(rowProblems(row({ unitPrice: '0' }), TODAY), ['unit_price']);
  assert.deepEqual(rowProblems(row({ unitPrice: '1.505' }), TODAY), ['unit_price']);
  assert.deepEqual(rowProblems(row({ type: 'expense', amount: '', name: '' }), TODAY), ['amount'], 'expense name optional');
  assert.deepEqual(rowProblems(row({ currency: 'KHR', unitPrice: '1500.5' }), TODAY), ['unit_price'], 'no fractions of a riel');
  assert.deepEqual(rowProblems(row({ currency: 'KHR', unitPrice: '5000' }), TODAY, 'USD'), ['currency'], 'riel row in a dollar shop');
  assert.deepEqual(rowProblems(row({ currency: 'KHR', unitPrice: '5000' }), TODAY, 'KHR'), []);
  assert.equal(draftStatus([row({ currency: 'KHR', unitPrice: '5000' })], TODAY, 'USD').ready, false);
  assert.throws(() => saveEntries([row({ currency: 'KHR', unitPrice: '5000' })], TODAY, 'USD'), /draft_not_ready/);
});

test('save is blocked until every problem is fixed and every unsure row is confirmed', () => {
  assert.deepEqual(draftStatus([row(), row({ checked: false })], TODAY), { problems: 0, unchecked: 1, ready: false });
  assert.deepEqual(draftStatus([row(), row({ qty: '' })], TODAY), { problems: 1, unchecked: 0, ready: false });
  assert.deepEqual(draftStatus([row()], TODAY).ready, true);
  assert.equal(draftStatus([], TODAY).ready, false);
});

test('totals stay separate per type and currency', () => {
  const t = draftTotals([row(), row({ qty: '1', unitPrice: '2' }), row({ currency: 'KHR', unitPrice: '5000', qty: '3' }),
    row({ type: 'expense', amount: '1.25' }), row({ qty: '' })]);
  assert.deepEqual(t, { sale: { USD: 500, KHR: 15000 }, expense: { USD: 125 } });
  assert.equal(rowAmount(row({ type: 'expense', amount: 'abc' })), null);
});

test('the page total is compared with the rows in its currency', () => {
  const page = { total_minor: 1700, total_currency: 'USD' as const };
  assert.deepEqual(pageTotalCheck(page, [row(), row({ qty: '1', unitPrice: '14' })]), null);
  assert.deepEqual(pageTotalCheck(page, [row()]), { written: 1700, currency: 'USD', rows: 300 });
  assert.equal(pageTotalCheck({ total_minor: null, total_currency: null }, [row()]), null);
});

test('confirmed rows become capture_save entries', () => {
  const entries = saveEntries([row({ name: ' Tea ' }), row({ itemId: null, name: 'Ice', currency: 'KHR', unitPrice: '5,000', qty: '1' }),
    row({ type: 'expense', name: 'Taxi', amount: '2.5', category: 'transportation', itemId: null })], TODAY);
  assert.deepEqual(entries, [
    { type: 'sale', date: '2026-12-15', currency: 'USD', name: 'Tea', qty: 2, unit_price_minor: 150, item_id: 'tea' },
    { type: 'sale', date: '2026-12-15', currency: 'KHR', name: 'Ice', qty: 1, unit_price_minor: 5000 },
    { type: 'expense', date: '2026-12-15', currency: 'USD', name: 'Taxi', amount_minor: 250, category: 'transportation' },
  ]);
  assert.throws(() => saveEntries([row({ qty: '' })], TODAY), /draft_not_ready/);
  assert.deepEqual(rowProblems(blankRow('k', TODAY, 'USD'), TODAY), ['item', 'unit_price'], 'a new row starts empty');
});

test('new rows take the page date', () => {
  assert.equal(pageDate([row({ date: '2026-12-01' }), row({ date: '2026-12-03' }), row({ date: '2027-01-01' })], TODAY), '2026-12-03');
  assert.equal(pageDate([row({ date: '' })], TODAY), TODAY);
});

test('the bot link opens the review screen for that import', () => {
  assert.deepEqual(parseLaunchTarget('capture:22222222-2222-4222-8222-222222222222'), { screen: 'capture-review', captureId: '22222222-2222-4222-8222-222222222222' });
  assert.deepEqual(parseLaunchTarget('capture:nope'), { screen: 'home' });
});
