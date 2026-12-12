// Profit rules shared by the Mini App (checkout preview, offline preview) and tests.
// Mirrors the SQL in supabase/migrations/…0011/…0012 exactly (IMPLEMENTATION_PLAN.md §4.4).
// Money is an integer in minor units (KHR riel, USD cents). Unknown cost is null, never 0.
// The server is authoritative: never send these results as the stored totals.

export type Currency = 'USD' | 'KHR';
export const CURRENCIES: readonly Currency[] = ['KHR', 'USD'];

export interface ProfitLine {
  qty: number;
  unitPriceMinor: number;
  discountMinor: number;           // allocated share of the sale discount
  unitCostMinor: number | null;    // null = unknown
}

export interface ProfitSale {
  currency: Currency;
  status: 'completed' | 'voided' | 'refunded';
  businessDate: string;                 // YYYY-MM-DD, Phnom Penh
  refundBusinessDate?: string | null;
  refundRestocked?: boolean | null;
  lines: ProfitLine[];
}

export type ExpenseCategory = 'transportation' | 'rent' | 'electricity' | 'packaging' | 'other' | 'owner_withdrawal';

export interface ProfitExpense {
  currency: Currency;
  amountMinor: number;
  category: ExpenseCategory;
  expenseDate: string;
  voided: boolean;
}

/** Same shape as one row of the `profit_summary` RPC. */
export interface ProfitSummary {
  currency: Currency;
  salesCount: number;
  netSalesMinor: number;
  refundsMinor: number;
  knownCostMinor: number;
  unknownCostNetMinor: number;
  unknownCostLines: number;
  operatingExpensesMinor: number;
  knownContributionMinor: number;
  profitComplete: boolean;
  grossProfitMinor: number | null;        // net sales − refunds − goods cost; null when incomplete
  estimatedProfitMinor: number | null;    // gross profit − operating expenses; null when incomplete
}

function assertMinor(n: number, what: string): void {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} must be an integer in minor units`);
}

/** Largest-remainder split of `discount` over line gross amounts (ties to the earlier line). Σ result = discount. */
export function allocateDiscount(lineGross: number[], discount: number): number[] {
  lineGross.forEach((g, i) => { assertMinor(g, `lineGross[${i}]`); if (g < 0) throw new RangeError('negative line gross'); });
  assertMinor(discount, 'discount');
  const total = lineGross.reduce((a, b) => a + b, 0);
  if (discount < 0 || discount > total) throw new RangeError('discount_exceeds_total');
  if (discount === 0 || total === 0) return lineGross.map(() => 0);
  // Exact rational arithmetic with BigInt: share_i = discount * g_i / total.
  const D = BigInt(discount), T = BigInt(total);
  const base = lineGross.map((g) => (D * BigInt(g)) / T);
  const rem = lineGross.map((g, i) => ({ i, r: D * BigInt(g) - base[i] * T }));
  let left = discount - Number(base.reduce((a, b) => a + b, 0n));
  rem.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  const out = base.map(Number);
  for (const { i } of rem) { if (left <= 0) break; out[i] += 1; left -= 1; }
  return out;
}

export const lineGross = (l: Pick<ProfitLine, 'qty' | 'unitPriceMinor'>) => l.qty * l.unitPriceMinor;
export const lineNet = (l: ProfitLine) => l.qty * l.unitPriceMinor - l.discountMinor;
export const lineCost = (l: ProfitLine): number | null => (l.unitCostMinor === null ? null : l.qty * l.unitCostMinor);

/** Loss on one line after discount: >0 means selling below cost; 0 = no loss; null = cost unknown. */
export function lineLoss(l: ProfitLine): number | null {
  const cost = lineCost(l);
  return cost === null ? null : Math.max(0, cost - lineNet(l));
}

export interface CheckoutLine { qty: number; unitPriceMinor: number; unitCostMinor: number | null }
export interface CheckoutWarning { index: number; kind: 'below_cost' | 'unknown_cost'; lossMinor: number | null }

/** Warnings to show before confirming a sale (works offline). Uses the same discount split as create_sale. */
export function checkoutWarnings(lines: CheckoutLine[], discountMinor: number): CheckoutWarning[] {
  const alloc = allocateDiscount(lines.map(lineGross), discountMinor);
  const out: CheckoutWarning[] = [];
  lines.forEach((l, index) => {
    const loss = lineLoss({ ...l, discountMinor: alloc[index] });
    if (loss === null) out.push({ index, kind: 'unknown_cost', lossMinor: null });
    else if (loss > 0) out.push({ index, kind: 'below_cost', lossMinor: loss });
  });
  return out;
}

/** Weighted-average unit cost after a restock, half-up to the minor unit. null = still unknown. */
export function weightedAverageCost(oldStock: number, oldCost: number | null, qty: number, totalCost: number): number | null {
  if (!Number.isSafeInteger(qty) || qty <= 0) throw new RangeError('bad_qty');
  assertMinor(totalCost, 'totalCost');
  const halfUp = (num: number, den: number) => Math.floor((2 * num + den) / (2 * den));
  if (oldStock <= 0) return halfUp(totalCost, qty);
  if (oldCost === null) return null;
  return halfUp(oldStock * oldCost + totalCost, oldStock + qty);
}

/** Period summary per currency (KHR, USD), exactly as profit_summary computes it. */
export function summarize(sales: ProfitSale[], expenses: ProfitExpense[], from: string, to: string): ProfitSummary[] {
  const inRange = (d: string | null | undefined) => !!d && d >= from && d <= to;
  return CURRENCIES.map((currency) => {
    let salesCount = 0, netSales = 0, refunds = 0, knownCost = 0, unknownNet = 0, unknownLines = 0, refundsKnownNet = 0;
    for (const s of sales) {
      if (s.currency !== currency || s.status === 'voided') continue;
      if (inRange(s.businessDate)) {                                   // made in period (completed or later refunded)
        salesCount += 1;
        for (const l of s.lines) {
          netSales += lineNet(l);
          const c = lineCost(l);
          if (c === null) { unknownNet += lineNet(l); unknownLines += 1; } else knownCost += c;
        }
      }
      if (s.status === 'refunded' && inRange(s.refundBusinessDate)) {  // refunded in period
        for (const l of s.lines) {
          refunds += lineNet(l);
          const c = lineCost(l);
          if (c === null) unknownLines += 1;
          else { refundsKnownNet += lineNet(l); if (s.refundRestocked) knownCost -= c; }
        }
      }
    }
    const opex = expenses
      .filter((e) => e.currency === currency && !e.voided && e.category !== 'owner_withdrawal' && inRange(e.expenseDate))
      .reduce((a, e) => a + e.amountMinor, 0);
    const complete = unknownLines === 0;
    const gross = netSales - refunds - knownCost;
    return {
      currency, salesCount,
      netSalesMinor: netSales, refundsMinor: refunds, knownCostMinor: knownCost,
      unknownCostNetMinor: unknownNet, unknownCostLines: unknownLines, operatingExpensesMinor: opex,
      knownContributionMinor: netSales - unknownNet - refundsKnownNet - knownCost,
      profitComplete: complete,
      grossProfitMinor: complete ? gross : null,
      estimatedProfitMinor: complete ? gross - opex : null,
    };
  });
}
