import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSalesRange } from './salesRead.ts';
import { parseLaunchTarget } from './launchTarget.ts';
import { saleFromRow } from './repository.ts';

test('history traversal passes both cursor parts and retains tied timestamps exactly once', async () => {
  const first = Array.from({ length: 200 }, (_, i) => ({ id: String(300 - i).padStart(4, '0'), created_at: '2026-12-12T01:00:00Z' }));
  const calls: any[] = [];
  const rows = await readSalesRange('s', '2026-12-12', '2026-12-12', async (_s, _f, _t, opts) => {
    calls.push(opts);
    return (calls.length === 1 ? first : [{ id: '0100', created_at: '2026-12-12T01:00:00Z' }]) as any;
  });
  assert.equal(rows.length, 201);
  assert.equal(calls[1].before, first.at(-1)!.created_at);
  assert.equal(calls[1].beforeId, first.at(-1)!.id);
});
test('repeated history rows fail visibly rather than loop or silently drop records', async () => {
  const page = Array.from({ length: 200 }, (_, i) => ({ id: String(i), created_at: '2026-12-12T01:00:00Z' }));
  await assert.rejects(readSalesRange('s', 'f', 't', async () => page as any), /bad_input/);
});
test('only approved Telegram destinations are accepted', () => {
  assert.deepEqual(parseLaunchTarget('review'), { screen: 'daily-review' });
  assert.deepEqual(parseLaunchTarget('reports'), { screen: 'reports' });
  // bot main menu buttons
  assert.deepEqual(parseLaunchTarget('sell'), { screen: 'pos' });
  assert.deepEqual(parseLaunchTarget('products'), { screen: 'products' });
  assert.deepEqual(parseLaunchTarget('settings'), { screen: 'settings' });
  assert.deepEqual(parseLaunchTarget('sales'), { screen: 'sales-history' });
  assert.deepEqual(parseLaunchTarget('telegram'), { screen: 'telegram' });
  assert.deepEqual(parseLaunchTarget('sales'), { screen: 'sales-history' });
  assert.deepEqual(parseLaunchTarget('telegram'), { screen: 'telegram' });
  assert.deepEqual(parseLaunchTarget('item:00000000-0000-4000-8000-000000000001'), { screen: 'product-detail', itemId: '00000000-0000-4000-8000-000000000001' });
  for (const value of ['javascript:alert(1)', 'item:../other-shop', 'unknown', 'item:undefined']) assert.deepEqual(parseLaunchTarget(value), { screen: 'home' });
});
test('receipt mapping uses saved currency/rate, server total and discount allocation', () => {
  const sale = saleFromRow({ id: 's', total_minor: 2501, currency: 'KHR', exchange_rate: 4100, status: 'completed', payment_method: 'cash', paid_minor: 3000,
    currency_paid: 'KHR', business_date: '2026-12-12', created_at: '2026-12-12T01:00:00Z', lines: [{ id: 'l', item_id: 'i', name: 'Item', qty: 1, unit_price_minor: 5000, unit_cost_minor: 3000, discount_minor: 2499, line_net_minor: 2501 }] } as any);
  assert.equal(sale.total, 2501 / 4100);
  assert.equal(sale.items[0].discountMinor, 2499);
  assert.equal(sale.authoritative, true);
  assert.equal(sale.exchangeRate, 4100);
});
