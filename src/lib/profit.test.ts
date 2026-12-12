// Golden vectors (IMPLEMENTATION_PLAN.md §6). The same numbers are asserted in supabase/tests/11_* and 12_*.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateDiscount, checkoutWarnings, lineLoss, summarize, weightedAverageCost,
  type ProfitExpense, type ProfitSale,
} from './profit.ts';

const D = '2026-12-12';
const khr = (s: ProfitSummary[]) => s.find((r) => r.currency === 'KHR')!;
type ProfitSummary = ReturnType<typeof summarize>[number];

// G1: two items at 5,000៛, cost 3,000៛, 1,000៛ discount, 1,000៛ expense
const g1Sale = (cost: number | null = 3000): ProfitSale => ({
  currency: 'KHR', status: 'completed', businessDate: D,
  lines: [
    { qty: 1, unitPriceMinor: 5000, discountMinor: 500, unitCostMinor: 3000 },
    { qty: 1, unitPriceMinor: 5000, discountMinor: 500, unitCostMinor: cost },
  ],
});
const expense = (over: Partial<ProfitExpense> = {}): ProfitExpense =>
  ({ currency: 'KHR', amountMinor: 1000, category: 'electricity', expenseDate: D, voided: false, ...over });

test('G1: estimated profit 2,000៛; gross profit kept separate', () => {
  const s = khr(summarize([g1Sale()], [expense()], D, D));
  assert.equal(s.netSalesMinor, 9000);
  assert.equal(s.knownCostMinor, 6000);
  assert.equal(s.grossProfitMinor, 3000);
  assert.equal(s.operatingExpensesMinor, 1000);
  assert.equal(s.estimatedProfitMinor, 2000);
  assert.equal(s.profitComplete, true);
});

test('G2: one unknown cost makes profit incomplete (null, never zero)', () => {
  const s = khr(summarize([g1Sale(null)], [expense()], D, D));
  assert.equal(s.profitComplete, false);
  assert.equal(s.estimatedProfitMinor, null);
  assert.equal(s.grossProfitMinor, null);
  assert.equal(s.unknownCostLines, 1);
  assert.equal(s.unknownCostNetMinor, 4500);
  assert.equal(s.knownContributionMinor, 4500 - 3000);
});

test('G3: a voided sale is excluded everywhere', () => {
  const s = khr(summarize([{ ...g1Sale(), status: 'voided' }], [], D, D));
  assert.deepEqual([s.salesCount, s.netSalesMinor, s.knownCostMinor, s.estimatedProfitMinor], [0, 0, 0, 0]);
});

test('G4: 5,000៛ item, cost 3,000៛, 2,500៛ discount warns of a 500៛ loss', () => {
  assert.deepEqual(checkoutWarnings([{ qty: 1, unitPriceMinor: 5000, unitCostMinor: 3000 }], 2500),
    [{ index: 0, kind: 'below_cost', lossMinor: 500 }]);
  assert.equal(lineLoss({ qty: 1, unitPriceMinor: 5000, discountMinor: 2500, unitCostMinor: 3000 }), 500);
  assert.deepEqual(checkoutWarnings([{ qty: 1, unitPriceMinor: 5000, unitCostMinor: 3000 }], 2000), [], 'break-even: no warning');
  assert.deepEqual(checkoutWarnings([{ qty: 1, unitPriceMinor: 5000, unitCostMinor: null }], 0),
    [{ index: 0, kind: 'unknown_cost', lossMinor: null }]);
});

test('G5/G6: weighted-average restock cost', () => {
  assert.equal(weightedAverageCost(0, null, 10, 30000), 3000);
  assert.equal(weightedAverageCost(10, 3000, 10, 40000), 3500);
  assert.equal(weightedAverageCost(5, null, 10, 40000), null, 'G6: unknown stays unknown');
  assert.equal(weightedAverageCost(-2, 9999, 4, 1000), 250, 'negative stock: total/qty');
  assert.equal(weightedAverageCost(1, 0, 2, 1), 0, '1/3 rounds down');
  assert.equal(weightedAverageCost(1, 1, 1, 0), 1, '0.5 rounds up');
  assert.throws(() => weightedAverageCost(0, null, 0, 1), /bad_qty/);
});

test('G7: largest-remainder discount allocation', () => {
  assert.deepEqual(allocateDiscount([1000, 1000, 1000], 100), [34, 33, 33]);
  assert.deepEqual(allocateDiscount([5000, 5000], 1000), [500, 500]);
  assert.deepEqual(allocateDiscount([1, 2], 2), [1, 1]);
  assert.deepEqual(allocateDiscount([300, 700], 0), [0, 0]);
  assert.throws(() => allocateDiscount([100], 101), /discount_exceeds_total/);
  assert.throws(() => allocateDiscount([100], 1.5), /integer/);
  for (const [g, d] of [[[7, 13, 29, 1], 17], [[999999999, 1, 333], 1000]] as [number[], number][]) {
    assert.equal(allocateDiscount(g, d).reduce((a, b) => a + b, 0), d, 'sum is exact');
  }
});

test('G9: refund on a later day leaves the sale day unchanged and returns cost when restocked', () => {
  const sale: ProfitSale = { ...g1Sale(), status: 'refunded', refundBusinessDate: '2026-12-13', refundRestocked: true };
  const day1 = khr(summarize([sale], [], D, D));
  assert.equal(day1.netSalesMinor, 9000);
  assert.equal(day1.refundsMinor, 0);
  const day2 = khr(summarize([sale], [], '2026-12-13', '2026-12-13'));
  assert.deepEqual([day2.salesCount, day2.netSalesMinor, day2.refundsMinor, day2.knownCostMinor, day2.estimatedProfitMinor],
    [0, 0, 9000, -6000, -3000]);
  const noRestock = khr(summarize([{ ...sale, refundRestocked: false }], [], '2026-12-13', '2026-12-13'));
  assert.equal(noRestock.estimatedProfitMinor, -9000, 'goods not returned: cost stays spent');
});

test('G10: owner withdrawals and voided expenses are not operating expenses', () => {
  const s = khr(summarize([], [expense({ category: 'owner_withdrawal', amountMinor: 50000 }),
    expense({ voided: true }), expense({ amountMinor: 300 })], D, D));
  assert.equal(s.operatingExpensesMinor, 300);
});

test('currencies are never mixed', () => {
  const rows = summarize([{ ...g1Sale(), currency: 'USD' }], [expense()], D, D);
  assert.deepEqual(rows.map((r) => r.currency), ['KHR', 'USD']);
  assert.equal(khr(rows).netSalesMinor, 0);
  assert.equal(khr(rows).operatingExpensesMinor, 1000);
  assert.equal(rows[1].operatingExpensesMinor, 0);
});
