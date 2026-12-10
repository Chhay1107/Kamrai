// Fixed message templates for the nightly report. No generated text: every sentence below is a
// hand-written template and only numbers / shop+item names are filled in.
// !! Khmer strings were written by a developer, not a native-speaker reviewer: have one check them. !!

export type Lang = 'km' | 'en';
export type Currency = 'USD' | 'KHR';

export interface SummaryRow {
  currency: Currency; sales_count: number; gross_minor: number; refunds_minor: number;
  cost_minor: number; profit_minor: number;
}
export interface ShopReport {
  shop_id: string;
  shop_name: string;
  date: string; // YYYY-MM-DD, Asia/Phnom_Penh
  summary: SummaryRow[];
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
    sales: 'Sales', cost: 'Cost', profit: 'Profit', refunds: 'Refunds',
    count: (n: number) => `${n} sale${n === 1 ? '' : 's'}`,
    top: 'Top 3 items',
    item: (i: number, name: string, qty: number) => `${i}. ${name} × ${qty}`,
    low: 'Low stock',
    lowLine: (name: string, qty: number) => `- ${name}: ${qty} left`,
    cash: 'Cash difference',
    cashNotClosed: 'Cash: the day has not been closed yet',
    cashDetail: 'counted vs expected',
    noSales: 'No sales today',
  },
  km: {
    title: (shop: string) => `📊 របាយការណ៍ប្រចាំថ្ងៃ — ${shop}`,
    date: (d: string) => `កាលបរិច្ឆេទ៖ ${d}`,
    sales: 'ការលក់', cost: 'ថ្លៃដើម', profit: 'ប្រាក់ចំណេញ', refunds: 'ប្រាក់សងវិញ',
    count: (n: number) => `${n} ដង`,
    top: 'ទំនិញលក់ដាច់ជាងគេ ៣',
    item: (i: number, name: string, qty: number) => `${i}. ${name} × ${qty}`,
    low: 'ស្តុកជិតអស់',
    lowLine: (name: string, qty: number) => `- ${name}៖ នៅសល់ ${qty}`,
    cash: 'ភាពខុសគ្នានៃសាច់ប្រាក់',
    cashNotClosed: 'សាច់ប្រាក់៖ មិនទាន់បិទបញ្ជីថ្ងៃនេះទេ',
    cashDetail: 'រាប់បាន និង ត្រូវមាន',
    noSales: 'គ្មានការលក់ថ្ងៃនេះ',
  },
} as const;

export function formatReport(r: ShopReport, lang: Lang): string {
  const t = T[lang] ?? T.en;
  const colon = lang === 'km' ? '៖' : ':';
  const active = r.summary.filter((s) => s.sales_count > 0 || s.refunds_minor > 0);
  const lines: string[] = [t.title(r.shop_name), t.date(r.date), ''];

  if (active.length === 0) lines.push(t.noSales);
  for (const s of active) {
    const cur = s.currency;
    lines.push(`${t.sales}${colon} ${formatMoney(cur, s.gross_minor)} (${t.count(s.sales_count)})`);
    if (s.refunds_minor > 0) lines.push(`${t.refunds}${colon} ${formatMoney(cur, -s.refunds_minor)}`);
    lines.push(`${t.cost}${colon} ${formatMoney(cur, s.cost_minor)}`);
    lines.push(`${t.profit}${colon} ${formatMoney(cur, s.profit_minor)}`);
    lines.push('');
  }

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
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
