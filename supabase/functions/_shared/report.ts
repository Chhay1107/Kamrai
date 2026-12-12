// Fixed message templates for the nightly report. No generated text: every sentence below is a
// hand-written template and only numbers / shop+item names are filled in.
// !! Khmer strings were written by a developer, not a native-speaker reviewer: have one check them. !!

export type Lang = 'km' | 'en';
export type Currency = 'USD' | 'KHR';

/** One row of profit_summary (migration 0012). Profit fields are null when any sale line has unknown cost. */
export interface SummaryRow {
  currency: Currency; sales_count: number; net_sales_minor: number; refunds_minor: number; known_cost_minor: number;
  unknown_cost_net_minor: number; unknown_cost_lines: number; operating_expenses_minor: number;
  known_contribution_minor: number; profit_complete: boolean;
  gross_profit_minor: number | null; estimated_profit_minor: number | null;
}
export interface TopAction { kind: string; subject_id: string; subject_name: string; currency: Currency | null; impact_minor: number; line_count: number }
export interface ShopReport {
  shop_id: string;
  shop_name: string;
  date: string; // YYYY-MM-DD, Asia/Phnom_Penh
  summary: SummaryRow[];
  top_action?: TopAction | null;
  reviewed?: boolean;
  top_items: { name: string; qty: number }[];
  low_stock: { name: string; stock_qty: number }[];
  cash_closing: null | {
    expected_usd_minor: number; expected_khr_minor: number;
    counted_usd_minor: number; counted_khr_minor: number;
    diff_usd_minor: number; diff_khr_minor: number;
  };
  recipients: { telegram_id: number; language: Lang }[];
}

/** USD minor = cents -> "$12.50"; KHR minor = riel -> "40,000៛". Negative: "-$0.50". */
export function formatMoney(currency: Currency, minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  if (currency === 'USD') {
    const dollars = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
  }
  return `${sign}${abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}៛`;
}

const T = {
  en: {
    title: (shop: string) => `📊 Daily report — ${shop}`,
    date: (d: string) => `Date: ${d}`,
    sales: 'Sales', refunds: 'Refunds', cost: 'Goods cost', gross: 'Gross profit', expenses: 'Expenses',
    estimate: 'Estimated profit',
    count: (n: number) => `${n} sale${n === 1 ? '' : 's'}`,
    incomplete: (n: number) => `⚠️ Profit incomplete: ${n} sold item line${n === 1 ? ' has' : 's have'} no cost. Add the cost in Kamrai.`,
    review: 'Please review today\'s sales and expenses in Kamrai.',
    action: 'To fix first',
    actions: {
      missing_cost: (n: string) => `add the cost of ${n}`, price_below_cost: (n: string) => `${n} is priced below its cost`,
      loss_sales: (n: string) => `${n} was sold below cost`, negative_stock: (n: string) => `count the stock of ${n}`,
      day_unreviewed: () => 'review yesterday\'s records',
    } as Record<string, (n: string) => string>,
    top: 'Top 3 items',
    item: (i: number, name: string, qty: number) => `${i}. ${name} × ${qty}`,
    low: 'Low stock',
    lowLine: (name: string, qty: number) => `- ${name}: ${qty} left`,
    cash: 'Cash difference',
    cashNotClosed: 'Cash: the day has not been closed yet',
    noSales: 'No sales recorded today',
    note: 'Estimate from the sales and expenses you recorded; it is not the cash in hand.',
    open: 'Open Kamrai',
  },
  km: {
    title: (shop: string) => `📊 របាយការណ៍ប្រចាំថ្ងៃ — ${shop}`,
    date: (d: string) => `កាលបរិច្ឆេទ៖ ${d}`,
    sales: 'ការលក់', refunds: 'ប្រាក់សងវិញ', cost: 'ថ្លៃដើមទំនិញ', gross: 'ចំណេញដុល', expenses: 'ចំណាយ',
    estimate: 'ចំណេញប៉ាន់ស្មាន',
    count: (n: number) => `${n} ដង`,
    incomplete: (n: number) => `⚠️ ចំណេញមិនទាន់ពេញលេញ៖ ទំនិញដែលបានលក់ ${n} មុខ មិនទាន់មានថ្លៃដើម។ សូមបញ្ចូលថ្លៃដើមក្នុង កម្រៃ។`,
    review: 'សូមពិនិត្យការលក់ និងចំណាយថ្ងៃនេះក្នុង កម្រៃ។',
    action: 'ត្រូវកែមុនគេ',
    actions: {
      missing_cost: (n: string) => `បញ្ចូលថ្លៃដើមរបស់ ${n}`, price_below_cost: (n: string) => `${n} មានតម្លៃលក់ទាបជាងថ្លៃដើម`,
      loss_sales: (n: string) => `${n} ត្រូវបានលក់ខាតថ្លៃដើម`, negative_stock: (n: string) => `រាប់ស្តុក ${n} ឡើងវិញ`,
      day_unreviewed: () => 'ពិនិត្យកំណត់ត្រាម្សិលមិញ',
    } as Record<string, (n: string) => string>,
    top: 'ទំនិញលក់ដាច់ជាងគេ ៣',
    item: (i: number, name: string, qty: number) => `${i}. ${name} × ${qty}`,
    low: 'ស្តុកជិតអស់',
    lowLine: (name: string, qty: number) => `- ${name}៖ នៅសល់ ${qty}`,
    cash: 'ភាពខុសគ្នានៃសាច់ប្រាក់',
    cashNotClosed: 'សាច់ប្រាក់៖ មិនទាន់បិទបញ្ជីថ្ងៃនេះទេ',
    noSales: 'មិនទាន់មានការលក់ថ្ងៃនេះ',
    note: 'ជាការប៉ាន់ស្មានពីការលក់ និងចំណាយដែលអ្នកបានកត់ត្រា មិនមែនសាច់ប្រាក់ក្នុងដៃទេ។',
    open: 'បើក កម្រៃ',
  },
} as const;

export const openLabel = (lang: Lang) => (T[lang] ?? T.en).open;

/** Deep-link target for the Mini App button (validated by the app against home|review|actions|item:<uuid>). */
export function digestTarget(r: ShopReport): string {
  const a = r.top_action;
  if (!a) return r.reviewed ? 'home' : 'review';
  if (a.kind === 'day_unreviewed') return 'review';
  return /^[0-9a-f-]{36}$/.test(a.subject_id) ? `item:${a.subject_id}` : 'actions';
}

export function formatReport(r: ShopReport, lang: Lang): string {
  const t = T[lang] ?? T.en;
  const colon = lang === 'km' ? '៖' : ':';
  const active = r.summary.filter((s) => s.sales_count > 0 || s.refunds_minor > 0 || s.operating_expenses_minor > 0);
  const lines: string[] = [t.title(r.shop_name), t.date(r.date), ''];

  if (!r.summary.some((s) => s.sales_count > 0)) lines.push(t.noSales, '');
  let incomplete = false;
  for (const s of active) {
    const cur = s.currency;
    const m = (v: number) => formatMoney(cur, v);
    lines.push(`${t.sales}${colon} ${m(s.net_sales_minor)} (${t.count(s.sales_count)})`);
    if (s.refunds_minor > 0) lines.push(`${t.refunds}${colon} ${m(-s.refunds_minor)}`);
    if (s.profit_complete && s.gross_profit_minor !== null && s.estimated_profit_minor !== null) {
      lines.push(`${t.cost}${colon} ${m(s.known_cost_minor)}`);
      lines.push(`${t.gross}${colon} ${m(s.gross_profit_minor)}`);
      lines.push(`${t.expenses}${colon} ${m(s.operating_expenses_minor)}`);
      lines.push(`${t.estimate}${colon} ${m(s.estimated_profit_minor)}`);
    } else {
      // Never print a profit figure that treats unknown cost as zero.
      incomplete = true;
      lines.push(`${t.expenses}${colon} ${m(s.operating_expenses_minor)}`);
      lines.push(t.incomplete(s.unknown_cost_lines));
    }
    lines.push('');
  }
  if (!incomplete && active.length && !r.reviewed) lines.push(t.review, '');
  const a = r.top_action;
  if (a && t.actions[a.kind]) lines.push(`👉 ${t.action}${colon} ${t.actions[a.kind](a.subject_name)}`, '');

  if (r.top_items.length) {
    lines.push(`${t.top}${colon}`);
    r.top_items.slice(0, 3).forEach((it, i) => lines.push(t.item(i + 1, it.name, it.qty)));
    lines.push('');
  }
  if (r.low_stock.length) {
    lines.push(`${t.low}${colon}`);
    r.low_stock.slice(0, 5).forEach((it) => lines.push(t.lowLine(it.name, it.stock_qty)));
    lines.push('');
  }

  const c = r.cash_closing;
  if (!c) {
    lines.push(t.cashNotClosed);
  } else {
    const parts: string[] = [];
    if (c.expected_usd_minor !== 0 || c.counted_usd_minor !== 0) parts.push(formatMoney('USD', c.diff_usd_minor));
    if (c.expected_khr_minor !== 0 || c.counted_khr_minor !== 0) parts.push(formatMoney('KHR', c.diff_khr_minor));
    lines.push(`${t.cash}${colon} ${parts.length ? parts.join(' · ') : formatMoney('USD', 0)}`);
  }
  if (active.length) lines.push('', t.note);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
