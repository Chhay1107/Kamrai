import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { useConnected, useRead } from '../context/ConnectedContext';
import { getProductProfit, getProfitSummary, listSales, type ProfitSummaryRow } from '../lib/db';
import { fromMinor } from '../data/repositoryMoney';
import { computeFinancialSummary, computeProductStats, getOffsetDateKey, type ProductProfitStat } from '../utils/calculations';
import { shiftDate } from '../utils/documents';
import type { Expense, FinancialSummary, Sale } from '../types/kamrai';

/**
 * The old screens on cloud (Supabase) data. Every money figure comes from the server's own
 * profit functions (profit_summary, product_profit, list_sales); the phone only formats them.
 * Outside a connected shop (legacy local mode) the old on-device calculation is used unchanged.
 */

const EMPTY: FinancialSummary = { totalSales: 0, knownProductCost: 0, grossProfit: 0, businessExpenses: 0, estimatedNetProfit: 0,
  transactionCount: 0, cashTotal: 0, khqrTotal: 0, hasMissingCosts: false, missingCostSaleCount: 0, unknownCostRevenue: 0, profitMarginPct: 0 };

export function summaryFromServer(row: ProfitSummaryRow | undefined, payments: { cash: number; khqr: number }, money: (n: number) => number): FinancialSummary {
  if (!row) return { ...EMPTY, cashTotal: payments.cash, khqrTotal: payments.khqr };
  const totalSales = money(row.net_sales_minor);
  // Incomplete cost: the server gives no profit figure; show what is known and flag it, as the old screens did.
  const grossProfit = money(row.gross_profit_minor ?? row.known_contribution_minor);
  const businessExpenses = money(row.operating_expenses_minor);
  const estimatedNetProfit = row.estimated_profit_minor !== null ? money(row.estimated_profit_minor) : grossProfit - businessExpenses;
  return {
    totalSales, knownProductCost: money(row.known_cost_minor), grossProfit, businessExpenses, estimatedNetProfit,
    transactionCount: row.sales_count, cashTotal: payments.cash, khqrTotal: payments.khqr,
    hasMissingCosts: !row.profit_complete || row.unknown_cost_lines > 0, missingCostSaleCount: row.unknown_cost_lines,
    unknownCostRevenue: money(row.unknown_cost_net_minor), profitMarginPct: totalSales > 0 ? (grossProfit / totalSales) * 100 : 0,
  };
}

/** Ranges are built from the phone's calendar; the server counts business days in Phnom Penh.
 *  Move a range so that the phone's "today" is the server's business date. */
function useServerOffset(): number {
  const businessDate = useConnected()?.businessDate;
  if (!businessDate) return 0;
  return Math.round((Date.parse(`${businessDate}T00:00:00Z`) - Date.parse(`${getOffsetDateKey(0)}T00:00:00Z`)) / 86400000);
}
function useServerRange(from: string, to: string): { from: string; to: string } {
  const offset = useServerOffset();
  return offset ? { from: shiftDate(from, offset), to: shiftDate(to, offset) } : { from, to };
}

function useMoney() {
  const { shop } = useApp();
  return useMemo(() => (n: number) => fromMinor(n, shop.currency, shop.exchangeRate), [shop.currency, shop.exchangeRate]);
}

/** Every sale in a range (list_sales pages of 200, newest first; tie-broken by id). */
async function allSalesIn(shopId: string, from: string, to: string) {
  const out: Awaited<ReturnType<typeof listSales>> = [];
  for (let page = 0; page < 25; page++) {
    const last = out[out.length - 1];
    const rows = await listSales(shopId, from, to, { limit: 200, ...(last ? { before: last.created_at, beforeId: last.id } : {}) });
    out.push(...rows);
    if (rows.length < 200) break;
  }
  return out;
}

/** Period summary: server figures for a connected shop, the old calculation otherwise. */
export function useFinancialSummary(sales: Sale[], expenses: Expense[], localFrom: string, localTo: string): FinancialSummary & { loading: boolean; error?: unknown; reload?: () => void } {
  const connected = useConnected();
  const { from, to } = useServerRange(localFrom, localTo);
  const { shop, sales: allSales } = useApp();
  const money = useMoney();
  const local = useMemo(() => computeFinancialSummary(sales, expenses), [sales, expenses]);
  const shopId = connected?.bootstrap.shop_id;
  const read = useRead(async () => {
    if (!shopId) return null;
    const [rows, list] = await Promise.all([getProfitSummary(shopId, from, to), allSalesIn(shopId, from, to)]);
    const payments = { cash: 0, khqr: 0 };
    for (const s of list) if (s.status === 'completed') payments[s.payment_method === 'khqr' ? 'khqr' : 'cash'] += money(s.total_minor);
    return summaryFromServer(rows.find(r => r.currency === shop.currency), payments, money);
  }, [shopId, from, to, connected?.revision, allSales.length, money, shop.currency]);
  if (!shopId) return { ...local, loading: false };
  return { ...(read.data ?? EMPTY), loading: read.loading, error: read.error, reload: () => { void read.reload(); } };
}

/** One summary per day (old 5-day trend bars). */
export function useDailyFigures(days: string[]): Record<string, FinancialSummary> | null {
  const connected = useConnected();
  const { shop, sales: allSales } = useApp();
  const money = useMoney();
  const shopId = connected?.bootstrap.shop_id;
  const offset = useServerOffset();
  const key = days.join(',');
  const read = useRead(async () => {
    if (!shopId) return null;
    const out: Record<string, FinancialSummary> = {};
    await Promise.all(days.map(async d => {
      const day = offset ? shiftDate(d, offset) : d;
      const rows = await getProfitSummary(shopId, day, day);
      out[d] = summaryFromServer(rows.find(r => r.currency === shop.currency), { cash: 0, khqr: 0 }, money);
    }));
    return out;
  }, [shopId, key, offset, connected?.revision, allSales.length, money, shop.currency]);
  return shopId ? read.data ?? {} : null;
}

/** Profit by product for a period: server product_profit for a connected shop. */
export function useProductStats(sales: Sale[], localFrom: string, localTo: string): ProductProfitStat[] {
  const connected = useConnected();
  const { from, to } = useServerRange(localFrom, localTo);
  const { shop, products, sales: allSales } = useApp();
  const money = useMoney();
  const local = useMemo(() => computeProductStats(sales, products), [sales, products]);
  const shopId = connected?.bootstrap.shop_id;
  const read = useRead(async () => {
    if (!shopId) return [];
    const rows = await getProductProfit(shopId, from, to);
    return rows.filter(r => r.currency === shop.currency).map((r): ProductProfitStat => ({
      productId: r.item_id ?? `custom:${r.name}`, name: r.name, quantitySold: r.qty,
      revenue: money(r.net_minor), cost: money(r.known_cost_minor), grossProfit: money(r.contribution_minor), hasMissingCost: r.unknown_cost_lines > 0,
    })).sort((a, b) => b.grossProfit - a.grossProfit);
  }, [shopId, from, to, connected?.revision, allSales.length, money, shop.currency]);
  return shopId ? read.data ?? [] : local;
}

