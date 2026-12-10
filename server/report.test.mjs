import test from 'node:test';
import assert from 'node:assert/strict';
import { dailySummary, formatDailyReport, localClock, validateSnapshot } from './report.mjs';

import { snapshot } from './fixtures.mjs';

test('Phnom Penh clock uses the correct date across the UTC boundary', () => {
  assert.deepEqual(localClock(new Date('2026-12-09T17:05:00Z')), { date: '2026-12-10', time: '00:05' });
  assert.equal(localClock(new Date('2026-12-10T13:00:00Z')).time, '20:00');
});

test('reports reconcile discounts, costs, expenses, voids, and local-day boundaries', () => {
  const data = snapshot();
  data.sales.push({ ...data.sales[0], id: 'void', status: 'voided' });
  data.sales.push({ ...data.sales[0], id: 'previous', createdAt: '2026-12-09T16:59:00Z' });
  data.sales[0].createdAt = '2026-12-09T17:00:00Z';
  const result = dailySummary(data, '2026-12-10');
  assert.equal(result.totalSales, 18);
  assert.equal(result.knownProductCost, 8);
  assert.equal(result.grossProfit, 10);
  assert.equal(result.estimatedNetProfit, 7);
  assert.equal(result.transactionCount, 1);
  assert.equal(result.cashTotal, 18);
});

test('unknown costs remain incomplete rather than being treated as pure profit', () => {
  const data = snapshot();
  data.sales[0].items[0].unitCost = null;
  const result = dailySummary(data, '2026-12-10');
  assert.equal(result.estimatedNetProfit, -3);
  assert.equal(result.hasMissingCosts, true);
  assert.match(formatDailyReport(data, '2026-12-10', '2026-12-09T01:00:00Z'), /Profit is incomplete/);
  assert.match(formatDailyReport(data, '2026-12-10', '2026-12-09T01:00:00Z'), /No sync today/);
});

test('report language and KHR formatting follow shop preferences', () => {
  const data = snapshot();
  data.telegram.reportLanguage = 'km';
  data.shop.currency = 'KHR';
  const report = formatDailyReport(data, '2026-12-10', '2026-12-10T12:00:00Z');
  assert.match(report, /ចំណេញសុទ្ធប៉ាន់ស្មាន: 28,000 ៛/);
  assert.match(report, /Asia\/Phnom_Penh/);
});

test('sync validation rejects malformed financial data and drops unrelated private fields', () => {
  const data = snapshot();
  data.shop.photoUrl = 'private-image';
  data.expenses[0].note = 'private note';
  const result = validateSnapshot(data);
  assert.equal(result.shop.photoUrl, undefined);
  assert.equal(result.expenses[0].note, undefined);
  for (const change of [
    value => { value.sales[0].items[0].unitCost = -1; },
    value => { value.sales[0].items[0].quantity = 0.5; },
    value => { value.sales[0].total = 19; },
    value => { value.sales[0].items[0].unitPrice = Infinity; },
    value => { value.expenses[0].date = '2026-02-30'; },
    value => { value.telegram.deliveryTime = '25:00'; },
    value => { value.shop.exchangeRate = 0; },
  ]) {
    const invalid = snapshot(); change(invalid);
    assert.throws(() => validateSnapshot(invalid), { status: 400 });
  }
});
