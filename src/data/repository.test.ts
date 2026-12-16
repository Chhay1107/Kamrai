import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPostgresRepository, productFromRow, type RepositoryApi } from './repository.ts';
import { fromMinor, parseMinorInput, toMinor } from './repositoryMoney.ts';
import { checkoutWarnings } from '../lib/profit.ts';
import type { ShopProfile, CartItem } from '../types/kamrai.ts';

const profile: ShopProfile = { name: 'Test shop', businessType: 'grocery', currency: 'KHR', exchangeRate: 4000, language: 'en', onboardingComplete: true };
const cart: CartItem[] = [{ productId: 'item-1', name: 'Water', unitPrice: 5000 / 4000, unitCost: 3000 / 4000, quantity: 1 }, { productId: null, name: 'Custom', unitPrice: 1 / 4000, unitCost: null, quantity: 1 }];
const api = (override: Partial<RepositoryApi>): RepositoryApi => ({ listItems: async () => [], listExpenses: async () => [], listQueuedExpenses: async () => [], listQueuedSales: async () => [], flushQueue: async () => ({ synced: 0, rejected: 0, pending: 0 }), ...override }) as RepositoryApi;

test('pending checkout inspection finishes without an online catalogue request', async () => {
  let reads = 0;
  const repo = createPostgresRepository('s', profile, api({
    listItems: async () => { reads++; throw new Error('offline'); },
    listQueuedSales: async () => [{ id: 'pending', status: 'pending', input: { shopId: 's' } }] as any,
  }));
  assert.deepEqual(await repo.failedDrafts(), []);
  assert.equal(reads, 0);
});
test('rejected drafts remain inspectable when catalogue enrichment fails', async () => {
  const repo = createPostgresRepository('s', profile, api({
    listItems: async () => { throw new Error('offline'); },
    listQueuedSales: async () => [{ id: 'rejected', status: 'failed', lastError: 'item_not_found', input: { shopId: 's', lines: [{ itemId: 'gone', qty: 1 }] } }] as any,
  }));
  assert.deepEqual(await repo.failedDrafts(), [{ id: 'rejected', kind: 'sale', description: '1 × —', error: 'item_not_found' }]);
});

test('presentation bridge preserves each riel and USD cent; invalid inputs never become zero', () => {
  for (const n of [1, 2, 37, 501, 5000]) assert.equal(toMinor(fromMinor(n, 'KHR', 4000), 'KHR', 4000), n);
  assert.equal(parseMinorInput('0.01', 'USD'), 1);
  assert.equal(parseMinorInput('1', 'KHR'), 1);
  for (const raw of ['', '-1', 'NaN', 'Infinity', '1e3', '0.001']) assert.equal(parseMinorInput(raw, 'USD'), null);
  assert.equal(parseMinorInput('1.5', 'KHR'), null);
  assert.throws(() => toMinor(Infinity, 'USD', 4000));
});
test('repository sends original prices and one cart discount, and omits unknown custom cost', async () => {
  let payload: any;
  const repo = createPostgresRepository('shop-1', profile, api({ createSale: async input => {
    payload = input;
    return { status: 'synced', sale: { id: input.id, total_minor: 2501, created_at: '2026-12-12T10:00:00Z' } } as any;
  } }));
  const result = await repo.saveSale(cart, 2500 / 4000, { paymentMethod: 'cash', cashReceived: 1 }, 'stable-id');
  assert.equal(payload.id, 'stable-id');
  assert.equal(payload.discountMinor, 2500);
  assert.equal(payload.lines[0].unitPriceMinor, 5000);
  assert.equal(payload.lines[1].unitPriceMinor, 1);
  assert.equal(Object.hasOwn(payload.lines[1], 'unitCostMinor'), false);
  assert.equal(Object.hasOwn(payload.lines[0], 'unitCostMinor'), false);
  assert.equal(result.sale.total, 2501 / 4000); // server result, not a client-computed total
});
test('the approved helper produces the 500 riel warning from the exact payload values', () => {
  assert.deepEqual(checkoutWarnings([{ qty: 1, unitPriceMinor: 5000, unitCostMinor: 3000 }], 2500), [{ index: 0, kind: 'below_cost', lossMinor: 500 }]);
});
test('queued sale remains explicitly provisional; rejected sale never becomes a success', async () => {
  const queued = createPostgresRepository('s', profile, api({ createSale: async input => ({ status: 'queued', id: input.id!, error: 'network' }) }));
  assert.equal((await queued.saveSale(cart, 0, { paymentMethod: 'cash' }, 'same-id')).status, 'queued');
  const rejected = createPostgresRepository('s', profile, api({ createSale: async input => ({ status: 'rejected', id: input.id!, error: 'item_not_found' }) }));
  await assert.rejects(rejected.saveSale(cart, 0, { paymentMethod: 'cash' }, 'same-id'), /item_not_found/);
});
test('expense uses whole riel, keeps withdrawal category and reports API rejection', async () => {
  let payload: any;
  const repo = createPostgresRepository('s', profile, api({ addExpense: async input => { payload = input; return { status: 'queued', id: input.id!, error: 'network' }; } }));
  const expense = { amount: 1 / 4000, category: 'owner_withdrawal' as const, date: '2026-12-12' };
  assert.equal((await repo.addExpense(expense, 'expense-id')).status, 'queued');
  assert.equal(payload.amountMinor, 1);
  assert.equal(payload.category, 'owner_withdrawal');
  const rejected = createPostgresRepository('s', profile, api({ addExpense: async input => ({ status: 'rejected', id: input.id!, error: 'future_date' }) }));
  await assert.rejects(rejected.addExpense(expense, 'expense-id'), /future_date/);
});
test('mixed currencies fail visibly instead of being silently added together', () => {
  assert.throws(() => productFromRow({ currency: 'USD' } as any, profile), /bad_currency/);
});
test('sync status is scoped to this shop, including definitive rejections', async () => {
  const repo = createPostgresRepository('s', profile, api({ listQueuedSales: async () => [
    { input: { shopId: 's' }, status: 'pending' }, { input: { shopId: 's' }, status: 'failed' }, { input: { shopId: 'other' }, status: 'failed' },
  ] as any }));
  assert.deepEqual(await repo.sync(), { pending: 1, failed: 1 });
});

test('malformed product money is rejected before it can reach checkout', () => {
  for (const price_minor of [undefined, NaN, Infinity, -1, 1.5]) {
    assert.throws(() => productFromRow({ id: 'i', name: 'Item', currency: 'KHR', price_minor, cost_minor: null } as any, profile), /bad_input/);
  }
});

test('reload merges pending expenses and previews unsynced stock without importing failed drafts', async () => {
  const repo = createPostgresRepository('s', profile, api({
    listItems: async () => [{ id: 'i', name: 'Item', currency: 'KHR', price_minor: 1000, cost_minor: null, stock_qty: 10, track_stock: true, active: true, created_at: '2026-12-12T00:00:00Z' }] as any,
    listQueuedSales: async () => [{ id: 'sale', status: 'pending', input: { shopId: 's', lines: [{ itemId: 'i', qty: 2 }] } }] as any,
    listQueuedExpenses: async () => [
      { id: 'expense', queuedAt: Date.now(), status: 'pending', input: { shopId: 's', amountMinor: 1, currency: 'KHR', category: 'other', expenseDate: '2026-12-12' } },
      { id: 'failed', queuedAt: Date.now(), status: 'failed', input: { shopId: 's', amountMinor: 2, currency: 'KHR', category: 'other', expenseDate: '2026-12-12' } },
    ] as any,
  }));
  const loaded = await repo.load();
  assert.equal(loaded.products[0].stock, 8);
  assert.equal(loaded.products[0].cost, null);
  assert.equal(loaded.expenses.length, 1);
  assert.equal(loaded.expenses[0].id, 'expense');
  assert.equal(toMinor(loaded.expenses[0].amount, 'KHR', 4000), 1);
});

test('rejected USD expense drafts display dollars rather than raw cents', async () => {
  const repo = createPostgresRepository('s', { ...profile, currency: 'USD' }, api({ listQueuedExpenses: async () => [
    { id: 'e', status: 'failed', input: { shopId: 's', amountMinor: 125, currency: 'USD', expenseDate: '2026-12-12' }, lastError: 'future_date' },
  ] as any }));
  assert.match((await repo.failedDrafts())[0].description, /\$1\.25/);
});

test('default expense date is populated for queued entries and server fields win after sync', async () => {
  const input = { amount: 1 / 4000, category: 'other' as const, date: '' };
  const queued = createPostgresRepository('s', profile, api({ addExpense: async e => ({ status: 'queued', id: e.id!, error: 'network' }) }));
  assert.match((await queued.addExpense(input, 'e')).expense.date, /^\d{4}-\d{2}-\d{2}$/);
  const synced = createPostgresRepository('s', profile, api({ addExpense: async () => ({ status: 'synced', expense: { amount_minor: 1, category: 'other', expense_date: '2026-12-12', created_at: '2026-12-12T00:00:00Z', note: null } as any }) }));
  assert.equal((await synced.addExpense(input, 'e')).expense.date, '2026-12-12');
});
test('saved customization is mapped from the server row (category, icon, photo, flags)', () => {
  const row = { id: 'i', name: 'Tea', currency: profile.currency, price_minor: 100, cost_minor: null, track_stock: false, stock_qty: 0, active: true, created_at: '2026-12-13T00:00:00Z',
    name_km: 'តែ', category: 'Drinks', visual: 'coffee', photo_url: 'data:image/jpeg;base64,AA==', frequently_sold: true, verified: false };
  assert.deepEqual((({ nameKm, category, visual, photoUrl, frequentlySold, verified }) => ({ nameKm, category, visual, photoUrl, frequentlySold, verified }))(productFromRow(row as any, profile)),
    { nameKm: 'តែ', category: 'Drinks', visual: 'coffee', photoUrl: 'data:image/jpeg;base64,AA==', frequentlySold: true, verified: false });
  const plain = productFromRow({ ...row, name_km: '', category: '', visual: '', photo_url: null, frequently_sold: undefined, verified: undefined } as any, profile);
  assert.deepEqual([plain.visual, plain.photoUrl, plain.verified], ['package', undefined, true]);
});
test('after the business day changes, reloading lists sales up to the new day', async () => {
  const ranges: string[] = [];
  const repo = createPostgresRepository('s', profile, api({ listSales: async (_shop, _from, to) => { ranges.push(to); return []; } }), '2026-12-15');
  await repo.load();
  repo.businessDate = '2026-12-16';
  await repo.load();
  assert.deepEqual(ranges, ['2026-12-15', '2026-12-16']);
});
