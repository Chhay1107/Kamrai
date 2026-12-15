import type {
  Currency,
  DateRangeKey,
  Expense,
  FinancialSummary,
  Language,
  Product,
  Sale,
} from '../types/kamrai';

/** Get YYYY-MM-DD in local time for an ISO string or Date */
export function toLocalDateKey(input: string | Date): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getOffsetDateKey(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return toLocalDateKey(d);
}

/** Format USD base amount into user's active Currency */
export function formatMoney(
  amountUsd: number,
  currency: Currency = 'USD',
  exchangeRate = 4000,
  options?: { signed?: boolean }
): string {
  const isNeg = amountUsd < -0.0001;
  const absUsd = Math.abs(amountUsd);
  const sign = isNeg ? '-' : options?.signed && amountUsd > 0.0001 ? '+' : '';

  if (currency === 'KHR') {
    const khr = Math.round((absUsd * exchangeRate) / 100) * 100;
    return `${sign}${khr.toLocaleString('en-US')} ៛`;
  }
  return `${sign}$${absUsd.toFixed(2)}`;
}

/** Convert input string from user's display currency back to USD base */
export function parseMoneyInputToUsd(raw: string, currency: Currency, exchangeRate = 4000): number {
  const num = parseFloat(raw);
  if (Number.isNaN(num) || num < 0) return 0;
  return currency === 'KHR' ? Math.round((num / exchangeRate) * 10000) / 10000 : Math.round(num * 100) / 100;
}

/** Convert USD base to display input value */
export function usdToInputValue(usd: number | null, currency: Currency, exchangeRate = 4000): string {
  if (usd === null || usd === undefined) return '';
  if (currency === 'KHR') {
    return String(Math.round((usd * exchangeRate) / 100) * 100);
  }
  return usd.toFixed(2);
}

export function isDateInRange(
  dateKey: string,
  range: DateRangeKey,
  customStart?: string,
  customEnd?: string
): boolean {
  const today = getOffsetDateKey(0);
  const yesterday = getOffsetDateKey(1);

  if (range === 'today') return dateKey === today;
  if (range === 'yesterday') return dateKey === yesterday;
  if (range === 'week') {
    const weekday = new Date().getDay();
    const start = getOffsetDateKey((weekday + 6) % 7);
    return dateKey >= start && dateKey <= today;
  }
  if (range === 'month') {
    const start = getOffsetDateKey(29);
    return dateKey >= start && dateKey <= today;
  }
  if (range === 'custom') {
    const s = customStart || getOffsetDateKey(6);
    const e = customEnd || today;
    return dateKey >= s && dateKey <= e;
  }
  return true;
}

/** First and last day (inclusive) of a range, matching isDateInRange. */
export function rangeBounds(range: DateRangeKey, customStart?: string, customEnd?: string): { from: string; to: string } {
  const today = getOffsetDateKey(0);
  if (range === 'today') return { from: today, to: today };
  if (range === 'yesterday') { const y = getOffsetDateKey(1); return { from: y, to: y }; }
  if (range === 'week') return { from: getOffsetDateKey((new Date().getDay() + 6) % 7), to: today };
  if (range === 'month') return { from: getOffsetDateKey(29), to: today };
  if (range === 'custom') return { from: customStart || getOffsetDateKey(6), to: customEnd || today };
  return { from: getOffsetDateKey(364), to: today };
}

/** Compute exact financial summary for a set of sales and expenses */
export function computeFinancialSummary(sales: Sale[], expenses: Expense[]): FinancialSummary {
  const activeSales = sales.filter((s) => s.status === 'completed');

  let totalSales = 0;
  let knownProductCost = 0;
  let knownGrossRevenue = 0;
  let cashTotal = 0;
  let khqrTotal = 0;
  let hasMissingCosts = false;
  let missingCostSaleCount = 0;
  let unknownCostRevenue = 0;

  for (const sale of activeSales) {
    totalSales += sale.total;
    if (sale.paymentMethod === 'cash') {
      cashTotal += sale.total;
    } else {
      khqrTotal += sale.total;
    }

    const saleSubtotal = sale.items.reduce((acc, it) => acc + it.unitPrice * it.quantity, 0);
    const discountRatio = saleSubtotal > 0 ? Math.max(0, (saleSubtotal - sale.discount) / saleSubtotal) : 1;

    let saleHasMissing = false;
    for (const item of sale.items) {
      const effectiveLineRev = item.unitPrice * item.quantity * discountRatio;
      if (item.unitCost === null || item.unitCost === undefined) {
        saleHasMissing = true;
        unknownCostRevenue += effectiveLineRev;
      } else {
        knownProductCost += item.unitCost * item.quantity;
        knownGrossRevenue += effectiveLineRev;
      }
    }

    if (saleHasMissing) {
      hasMissingCosts = true;
      missingCostSaleCount += 1;
    }
  }

  const businessExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
  const grossProfit = knownGrossRevenue - knownProductCost;
  const estimatedNetProfit = grossProfit - businessExpenses;
  const profitMarginPct = knownGrossRevenue > 0 ? (grossProfit / knownGrossRevenue) * 100 : 0;

  return {
    totalSales: roundCents(totalSales),
    knownProductCost: roundCents(knownProductCost),
    grossProfit: roundCents(grossProfit),
    businessExpenses: roundCents(businessExpenses),
    estimatedNetProfit: roundCents(estimatedNetProfit),
    transactionCount: activeSales.length,
    cashTotal: roundCents(cashTotal),
    khqrTotal: roundCents(khqrTotal),
    hasMissingCosts,
    missingCostSaleCount,
    unknownCostRevenue: roundCents(unknownCostRevenue),
    profitMarginPct,
  };
}

export interface SaleProfitBreakdown {
  knownCost: number | null; // null if ALL items lack cost
  knownGrossProfit: number | null;
  hasMissingCost: boolean;
}

export function computeSaleProfit(sale: Sale): SaleProfitBreakdown {
  const saleSubtotal = sale.items.reduce((acc, it) => acc + it.unitPrice * it.quantity, 0);
  const discountRatio = saleSubtotal > 0 ? Math.max(0, (saleSubtotal - sale.discount) / saleSubtotal) : 1;

  let hasMissingCost = false;
  let hasAnyKnownCost = false;
  let knownCost = 0;
  let knownRevenue = 0;

  for (const item of sale.items) {
    const rev = item.unitPrice * item.quantity * discountRatio;
    if (item.unitCost === null || item.unitCost === undefined) {
      hasMissingCost = true;
    } else {
      hasAnyKnownCost = true;
      knownCost += item.unitCost * item.quantity;
      knownRevenue += rev;
    }
  }

  if (!hasAnyKnownCost) {
    return { knownCost: null, knownGrossProfit: null, hasMissingCost: true };
  }

  return {
    knownCost: roundCents(knownCost),
    knownGrossProfit: roundCents(knownRevenue - knownCost),
    hasMissingCost,
  };
}

export interface ProductProfitStat {
  productId: string;
  name: string;
  nameKm?: string;
  quantitySold: number;
  revenue: number;
  cost: number;
  grossProfit: number;
  hasMissingCost: boolean;
}

export function computeProductStats(sales: Sale[], products: Product[]): ProductProfitStat[] {
  const map = new Map<string, ProductProfitStat>();
  const productLookup = new Map(products.map((p) => [p.id, p]));

  for (const sale of sales) {
    if (sale.status !== 'completed') continue;
    const saleSubtotal = sale.items.reduce((acc, it) => acc + it.unitPrice * it.quantity, 0);
    const discountRatio = saleSubtotal > 0 ? Math.max(0, (saleSubtotal - sale.discount) / saleSubtotal) : 1;

    for (const item of sale.items) {
      const key = item.productId || `quick:${item.name}`;
      const rev = item.unitPrice * item.quantity * discountRatio;
      const existing = map.get(key) || {
        productId: key,
        name: item.name,
        nameKm: item.nameKm || productLookup.get(key)?.nameKm,
        quantitySold: 0,
        revenue: 0,
        cost: 0,
        grossProfit: 0,
        hasMissingCost: false,
      };

      existing.quantitySold += item.quantity;
      existing.revenue += rev;
      if (item.unitCost === null || item.unitCost === undefined) {
        existing.hasMissingCost = true;
      } else {
        existing.cost += item.unitCost * item.quantity;
        existing.grossProfit += rev - item.unitCost * item.quantity;
      }

      map.set(key, existing);
    }
  }

  return Array.from(map.values()).map((r) => ({
    ...r,
    revenue: roundCents(r.revenue),
    cost: roundCents(r.cost),
    grossProfit: roundCents(r.grossProfit),
  }));
}

export function roundCents(val: number): number {
  return Math.round(val * 100) / 100;
}

export function getDisplayProductName(
  item: { name: string; nameKm?: string },
  lang: Language
): string {
  if (lang === 'km' && item.nameKm) return item.nameKm;
  return item.name;
}

export function formatTimeShort(iso: string, lang: Language): string {
  const d = new Date(iso);
  return d.toLocaleTimeString(lang === 'km' ? 'km-KH' : 'en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDateHeading(dateKey: string, lang: Language): string {
  const today = getOffsetDateKey(0);
  const yesterday = getOffsetDateKey(1);
  if (dateKey === today) return lang === 'km' ? 'ថ្ងៃនេះ' : 'Today';
  if (dateKey === yesterday) return lang === 'km' ? 'ម្សិលមិញ' : 'Yesterday';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  return dateObj.toLocaleDateString(lang === 'km' ? 'km-KH' : 'en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}
