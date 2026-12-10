import type { Expense, InvoiceTemplate, Language, Sale, ShopProfile } from '../types/kamrai';
import { computeFinancialSummary, formatMoney, getDisplayProductName } from './calculations.ts';

export const DEFAULT_INVOICE_TEMPLATE: InvoiceTemplate = {
  businessName: '', phone: '', footer: '', accent: 'green', showSignature: true, language: 'km',
};
export const DOCUMENT_ACCENTS = { green: '#15803D', ink: '#17211B', blue: '#075985' };
export type ReportPeriod = 'daily' | 'weekly';
export interface PaperDocument {
  kind: 'invoice' | ReportPeriod;
  title: string;
  businessName: string;
  phone: string;
  reference: string;
  date: string;
  accent: string;
  footer: string;
  showSignature: boolean;
  signatureLabels: [string, string];
  columns: { label: string; weight: number; align?: 'left' | 'right' }[];
  rows: string[][];
  totals: { label: string; value: string; emphasis?: boolean }[];
  notes: string[];
  language: Language;
  status?: string;
}

export function dateInZone(input: Date | string, timeZone = 'Asia/Phnom_Penh'): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(input)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function reportPeriodRange(period: ReportPeriod, date: string) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return { start: period === 'weekly' ? shiftDate(date, -((weekday + 6) % 7)) : date, end: date };
}
export function templateFor(shop: ShopProfile): InvoiceTemplate {
  return { ...DEFAULT_INVOICE_TEMPLATE, ...shop.invoiceTemplate };
}
function base(shop: ShopProfile, language: Language): Omit<PaperDocument, 'kind' | 'title' | 'reference' | 'date' | 'columns' | 'rows' | 'totals' | 'notes'> {
  const template = templateFor(shop);
  return {
    businessName: template.businessName.trim() || shop.name, phone: template.phone,
    accent: DOCUMENT_ACCENTS[template.accent],
    footer: template.footer || (language === 'km' ? 'សូមអរគុណសម្រាប់ការគាំទ្រ។' : 'Thank you for your business.'),
    showSignature: template.showSignature, language,
    signatureLabels: language === 'km' ? ['ហត្ថលេខាអ្នកលក់', 'ហត្ថលេខាអ្នកទិញ'] : ['Merchant signature', 'Customer signature'],
  };
}

export function invoiceDocument(shop: ShopProfile, sale: Sale, timeZone = 'Asia/Phnom_Penh'): PaperDocument {
  const lang = templateFor(shop).language;
  const km = lang === 'km';
  const fmt = (value: number) => formatMoney(value, shop.currency, shop.exchangeRate);
  return {
    ...base(shop, lang), kind: 'invoice', title: km ? 'វិក្កយបត្រ' : 'Invoice', reference: sale.id,
    date: new Date(sale.createdAt).toLocaleString(km ? 'km-KH' : 'en-GB', { timeZone }),
    status: sale.status === 'voided' ? (km ? 'បានបោះបង់' : 'VOIDED') : (km ? 'បានបង់ប្រាក់' : 'PAID'),
    columns: [
      { label: km ? 'មុខទំនិញ' : 'Item', weight: 5 },
      { label: km ? 'ចំនួន' : 'Qty', weight: 1, align: 'right' },
      { label: km ? 'តម្លៃរាយ' : 'Unit price', weight: 2, align: 'right' },
      { label: km ? 'សរុប' : 'Amount', weight: 2, align: 'right' },
    ],
    rows: sale.items.map(item => [getDisplayProductName(item, lang) || (km ? 'ទំនិញ' : 'Item'), String(item.quantity), fmt(item.unitPrice), fmt(item.unitPrice * item.quantity)]),
    totals: [
      { label: km ? 'សរុបរង' : 'Subtotal', value: fmt(sale.subtotal) },
      ...(sale.discount > 0 ? [{ label: km ? 'បញ្ចុះតម្លៃ' : 'Discount', value: `-${fmt(sale.discount)}` }] : []),
      { label: km ? 'សរុបបង់ប្រាក់' : 'Total paid', value: fmt(sale.total), emphasis: true },
      { label: km ? 'វិធីបង់ប្រាក់' : 'Payment', value: sale.paymentMethod === 'khqr' ? 'KHQR' : km ? 'សាច់ប្រាក់' : 'Cash' },
      ...(sale.paymentMethod === 'cash' && sale.cashReceived !== undefined ? [
        { label: km ? 'ប្រាក់ទទួលបាន' : 'Cash received', value: fmt(sale.cashReceived) },
        { label: km ? 'ប្រាក់អាប់' : 'Change', value: fmt(sale.changeGiven || 0) },
      ] : []),
    ],
    notes: sale.status === 'voided' ? [km ? 'វិក្កយបត្រនេះត្រូវបានបោះបង់។' : 'This invoice has been voided.'] : [],
  };
}

export function reportDocument(shop: ShopProfile, sales: Sale[], expenses: Expense[], period: ReportPeriod,
  date: string, language: Language = 'km', syncedAt?: string, timeZone = 'Asia/Phnom_Penh'): PaperDocument {
  const km = language === 'km';
  const range = reportPeriodRange(period, date);
  const scopedSales = sales.filter(s => {
    const day = dateInZone(s.createdAt, timeZone);
    return day >= range.start && day <= range.end;
  });
  const scopedExpenses = expenses.filter(e => e.date >= range.start && e.date <= range.end);
  const summary = computeFinancialSummary(scopedSales, scopedExpenses);
  const fmt = (value: number) => formatMoney(value, shop.currency, shop.exchangeRate);
  let columns: PaperDocument['columns'];
  let rows: string[][];
  if (period === 'daily') {
    columns = [
      { label: km ? 'វិក្កយបត្រ' : 'Order', weight: 3 },
      { label: km ? 'ម៉ោង' : 'Time', weight: 2 },
      { label: km ? 'ការបង់ប្រាក់' : 'Payment', weight: 2 },
      { label: km ? 'ការលក់' : 'Sales', weight: 3, align: 'right' },
    ];
    rows = [...scopedSales].filter(s => s.status === 'completed').sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(s => [
      s.id, new Date(s.createdAt).toLocaleTimeString(km ? 'km-KH' : 'en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
      s.paymentMethod === 'khqr' ? 'KHQR' : km ? 'សាច់ប្រាក់' : 'Cash', fmt(s.total),
    ]);
  } else {
    columns = [
      { label: km ? 'កាលបរិច្ឆេទ' : 'Date', weight: 3 },
      { label: km ? 'ការលក់' : 'Sales', weight: 2, align: 'right' },
      { label: km ? 'ចំណាយ' : 'Expenses', weight: 2, align: 'right' },
      { label: km ? 'ចំណេញសុទ្ធ' : 'Net profit', weight: 3, align: 'right' },
    ];
    rows = [];
    for (let day = range.start; day <= range.end; day = shiftDate(day, 1)) {
      const daily = computeFinancialSummary(scopedSales.filter(s => dateInZone(s.createdAt, timeZone) === day), scopedExpenses.filter(e => e.date === day));
      rows.push([day, fmt(daily.totalSales), fmt(daily.businessExpenses), `${fmt(daily.estimatedNetProfit)}${daily.hasMissingCosts ? '*' : ''}`]);
    }
  }
  const notes = [km ? 'របាយការណ៍ផ្ទៃក្នុងសម្រាប់ម្ចាស់ហាង។' : 'Internal report for the merchant.'];
  if (period === 'weekly') notes.push(km ? 'សរុបចាប់ពីថ្ងៃចន្ទ ដល់ថ្ងៃបច្ចុប្បន្ន។' : 'Monday through today; week to date.');
  if (summary.hasMissingCosts) notes.push(km ? 'ការលក់ខ្លះមិនមានថ្លៃដើម។ ចំណេញមិនទាន់ពេញលេញ។' : 'Some sales have missing costs. Profit is incomplete.');
  if (syncedAt) {
    notes.push(`${km ? 'សមកាលកម្មចុងក្រោយ' : 'Last synced'}: ${new Date(syncedAt).toLocaleString(km ? 'km-KH' : 'en-GB', { timeZone })} (${timeZone})`);
    if (dateInZone(syncedAt, timeZone) < date) notes.push(km ? 'ទិន្នន័យថ្ងៃនេះមិនទាន់បានធ្វើសមកាលកម្ម។' : 'No sync today. Figures may be incomplete.');
  }
  return {
    ...base(shop, language), kind: period,
    title: period === 'daily' ? (km ? 'របាយការណ៍ប្រចាំថ្ងៃ' : 'Daily sales report') : (km ? 'របាយការណ៍ប្រចាំសប្តាហ៍' : 'Weekly profit report'),
    reference: `${period === 'daily' ? 'DAY' : 'WEEK'}-${range.start}`, date: `${range.start} - ${range.end}`,
    columns, rows, notes,
    signatureLabels: km ? ['អ្នករៀបចំ', 'ហត្ថលេខាម្ចាស់ហាង'] : ['Prepared by', 'Merchant signature'],
    totals: [
      { label: km ? 'ចំណូលពីការលក់' : 'Sales income', value: fmt(summary.totalSales) },
      { label: km ? 'ថ្លៃដើមទំនិញ' : 'Product costs', value: fmt(summary.knownProductCost) },
      { label: km ? 'ចំណេញដុល' : 'Gross profit', value: fmt(summary.grossProfit) },
      { label: km ? 'ចំណាយហាង' : 'Business expenses', value: fmt(summary.businessExpenses) },
      { label: km ? 'ចំណេញសុទ្ធប៉ាន់ស្មាន' : 'Estimated net profit', value: fmt(summary.estimatedNetProfit), emphasis: true },
      { label: km ? 'ចំនួនវិក្កយបត្រ' : 'Transactions', value: String(summary.transactionCount) },
      { label: km ? 'សាច់ប្រាក់ / KHQR' : 'Cash / KHQR', value: `${fmt(summary.cashTotal)} / ${fmt(summary.khqrTotal)}` },
    ],
  };
}
