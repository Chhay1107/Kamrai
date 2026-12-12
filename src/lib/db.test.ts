// Offline queue tests. Run: node --test src/lib/db.test.ts   (uses fake-indexeddb, no browser)
import 'fake-indexeddb/auto';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { configureDb, createSale, flushQueue, listQueuedSales, isRetryable, phnomPenhToday, addExpense, listQueuedExpenses, createSaleRpcArgs, type CreateSaleInput } from './db.ts';
import { getShopCustomization, updateShopCustomization, setItemMetadata } from './db.ts';

/** Fake Supabase client whose create_sale mimics the SQL function: idempotent on p_id. */
function fakeClient() {
  const sales = new Map<string, any>();
  const expenses = new Map<string, any>();
  const calls: any[] = [];
  const state = { online: true, reject: undefined as undefined | { code: string; message: string } };
  const client = {
    async rpc(fn: string, args: any) {
      calls.push({ fn, args });
      if (!state.online) throw new TypeError('Failed to fetch');
      if (state.reject) return { data: null, error: state.reject };
      if (fn === 'add_expense') {
        if (!expenses.has(args.p_id)) expenses.set(args.p_id, { id: args.p_id, amount_minor: args.p_amount_minor });
        return { data: expenses.get(args.p_id), error: null };
      }
      if (fn !== 'create_sale') return { data: [], error: null };
      if (!sales.has(args.p_id)) sales.set(args.p_id, { id: args.p_id, total_minor: 100 });
      return { data: sales.get(args.p_id), error: null };
    },
  };
  return { client: client as any, sales, expenses, calls, state };
}

const input = (over: Partial<CreateSaleInput> = {}): CreateSaleInput => ({
  shopId: 'shop-1', currency: 'USD', exchangeRate: 4100, paymentMethod: 'cash',
  lines: [{ itemId: 'item-1', qty: 2 }], ...over,
});

let n = 0;
let f: ReturnType<typeof fakeClient>;
beforeEach(() => { f = fakeClient(); configureDb(f.client, { queueName: `test-${++n}` }); });

test('customization uses owner RPCs and preserves explicit photo clearing and false flags', async () => {
  await getShopCustomization('shop-1');
  await updateShopCustomization('shop-1', { name: 'Saved identity', language: 'km' });
  await setItemMetadata('item-1', { photo_url: null, frequently_sold: false, verified: false });
  assert.deepEqual(f.calls, [
    { fn:'get_shop_customization',args:{p_shop_id:'shop-1'} },
    { fn:'update_shop_customization',args:{p_shop_id:'shop-1',p_patch:{name:'Saved identity',language:'km'}} },
    { fn:'set_item_metadata',args:{p_item_id:'item-1',p_patch:{photo_url:null,frequently_sold:false,verified:false}} },
  ]);
});
test('owner denial remains an error for customization reads and writes', async () => {
  f.state.reject = { code:'42501',message:'not_the_owner' };
  await assert.rejects(getShopCustomization('foreign'), /not_the_owner/);
  await assert.rejects(updateShopCustomization('foreign',{name:'Other'}), /not_the_owner/);
  await assert.rejects(setItemMetadata('foreign',{category:'Other'}), /not_the_owner/);
});

test('online: sale is sent once and the queue ends up empty', async () => {
  const r = await createSale(input());
  assert.equal(r.status, 'synced');
  assert.equal(f.sales.size, 1);
  assert.equal((await listQueuedSales()).length, 0);
  const args = f.calls[0].args;
  assert.match(args.p_id, /^[0-9a-f-]{36}$/);
  assert.equal(args.p_exchange_rate, 4100);
  assert.equal(args.p_lines[0].item_id, 'item-1');
});

test('offline: sale is queued with its UUID, then retried with the SAME UUID when back online', async () => {
  f.state.online = false;
  const r = await createSale(input());
  assert.equal(r.status, 'queued');
  const [queued] = await listQueuedSales();
  assert.equal(queued.id, (r as any).id);
  assert.equal(queued.attempts, 1);
  assert.equal(f.sales.size, 0);

  assert.deepEqual(await flushQueue(), { synced: 0, rejected: 0, pending: 1 });   // still offline

  f.state.online = true;
  assert.deepEqual(await flushQueue(), { synced: 1, rejected: 0, pending: 0 });
  assert.equal(f.sales.size, 1);
  assert.ok(f.sales.has(queued.id), 'server received the original UUID');
  assert.ok(f.calls.every((c) => c.args.p_id === queued.id), 'every attempt used the same UUID');
  assert.equal(f.calls.at(-1).args.p_created_at, queued.input.createdAt, 'original device time is preserved');
});

test('retrying the same UUID (e.g. response lost) never creates a second sale', async () => {
  const id = crypto.randomUUID();
  await createSale(input({ id }));
  await createSale(input({ id }));
  await createSale(input({ id }));
  assert.equal(f.sales.size, 1);
  assert.equal(f.calls.length, 3);
});

test('queue is flushed oldest-first and stops at the first network failure', async () => {
  f.state.online = false;
  const a = await createSale(input({ id: '00000000-0000-4000-8000-00000000000a' }));
  await new Promise((r) => setTimeout(r, 3));
  const b = await createSale(input({ id: '00000000-0000-4000-8000-00000000000b' }));
  f.calls.length = 0;
  await flushQueue();
  assert.equal(f.calls.length, 1, 'stopped after the first failure');
  assert.equal(f.calls[0].args.p_id, (a as any).id);
  f.state.online = true;
  f.calls.length = 0;
  await flushQueue();
  assert.deepEqual(f.calls.map((c) => c.args.p_id), [(a as any).id, (b as any).id]);
});

test('a server rejection is not retried forever and does not block the queue', async () => {
  f.state.reject = { code: '23503', message: 'item_not_found' };
  const r = await createSale(input());
  assert.equal(r.status, 'rejected');
  const [row] = await listQueuedSales();
  assert.equal(row.status, 'failed');
  assert.equal(row.lastError, 'item_not_found');
  f.calls.length = 0;
  f.state.reject = undefined;
  assert.deepEqual(await flushQueue(), { synced: 0, rejected: 0, pending: 0 });
  assert.equal(f.calls.length, 0, 'failed rows are not resent automatically');
});

test('concurrent flushes share one run (no double send)', async () => {
  f.state.online = false;
  await createSale(input());
  f.state.online = true;
  f.calls.length = 0;
  await Promise.all([flushQueue(), flushQueue(), flushQueue()]);
  assert.equal(f.calls.length, 1);
});

test('isRetryable', () => {
  assert.equal(isRetryable({ message: 'Failed to fetch' }), true);
  assert.equal(isRetryable({ code: '', message: 'x' }), true);
  assert.equal(isRetryable({ code: 'PGRST301' }), true);   // JWT expired
  assert.equal(isRetryable({ code: '08006' }), true);
  assert.equal(isRetryable({ code: '23503' }), false);
  assert.equal(isRetryable({ code: '42501' }), false);
  assert.equal(isRetryable({ code: '22023' }), false);
});

test('phnomPenhToday uses the +07:00 day', () => {
  assert.equal(phnomPenhToday(new Date('2026-03-10T16:30:00Z')), '2026-03-10');
  assert.equal(phnomPenhToday(new Date('2026-03-10T17:30:00Z')), '2026-03-11');
});

test('sale discount is passed to create_sale; custom line without cost sends no cost (unknown)', () => {
  const args = createSaleRpcArgs({ ...input({ discountMinor: 1000, lines: [{ name: 'Bag', qty: 1, unitPriceMinor: 500 }] }), id: 'x' });
  assert.equal(args.p_discount_minor, 1000);
  assert.equal(args.p_lines[0].unit_cost_minor, undefined);
});

test('expense: queued offline with its UUID, sent once when back online (shares the sale queue flush)', async () => {
  f.state.online = false;
  const r = await addExpense({ shopId: 'shop-1', amountMinor: 1000, currency: 'KHR', category: 'electricity' });
  assert.equal(r.status, 'queued');
  const [queued] = await listQueuedExpenses();
  assert.match(queued.input.expenseDate!, /^\d{4}-\d{2}-\d{2}$/, 'date fixed at entry time (Phnom Penh)');
  await createSale(input());                                   // a queued sale too
  f.state.online = true;
  assert.deepEqual(await flushQueue(), { synced: 2, rejected: 0, pending: 0 });
  assert.equal(f.expenses.size, 1);
  assert.ok(f.calls.filter((c) => c.fn === 'add_expense').every((c) => c.args.p_id === queued.id));
  await addExpense({ id: queued.id, shopId: 'shop-1', amountMinor: 1000, currency: 'KHR', category: 'electricity' });
  assert.equal(f.expenses.size, 1, 'retrying the same id never creates a second expense');
});

test('expense rejection is not retried and does not block the queue', async () => {
  f.state.reject = { code: '22023', message: 'bad_category' };
  const r = await addExpense({ shopId: 'shop-1', amountMinor: 1, currency: 'KHR', category: 'rent' });
  assert.equal(r.status, 'rejected');
  f.state.reject = undefined;
  assert.deepEqual(await flushQueue(), { synced: 0, rejected: 0, pending: 0 });
  assert.equal((await listQueuedExpenses())[0].status, 'failed');
});
