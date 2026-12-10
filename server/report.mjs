import { computeFinancialSummary, formatMoney } from '../src/utils/calculations.ts';
import { DEFAULT_INVOICE_TEMPLATE, reportPeriodRange, dateInZone } from '../src/utils/documents.ts';

export const REPORT_TIME_ZONE = process.env.REPORT_TIME_ZONE || 'Asia/Phnom_Penh';

export function localClock(now = new Date(), timeZone = REPORT_TIME_ZONE) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function dailySummary(snapshot, date, timeZone = REPORT_TIME_ZONE) {
  return computeFinancialSummary(
    snapshot.sales.filter(sale => localClock(new Date(sale.createdAt), timeZone).date === date),
    snapshot.expenses.filter(expense => expense.date === date),
  );
}

export function formatDailyReport(snapshot, date, syncedAt, timeZone = REPORT_TIME_ZONE, period = 'daily') {
  const range = reportPeriodRange(period, date);
  const summary = computeFinancialSummary(
    snapshot.sales.filter(s => { const day = dateInZone(s.createdAt, timeZone); return day >= range.start && day <= range.end; }),
    snapshot.expenses.filter(e => e.date >= range.start && e.date <= range.end),
  );
  const km = snapshot.telegram.reportLanguage === 'km';
  const money = value => formatMoney(value, snapshot.shop.currency, snapshot.shop.exchangeRate);
  const sync = localClock(new Date(syncedAt), timeZone);
  const lines = [
    period === 'weekly' ? (km ? 'កម្រៃ — របាយការណ៍ប្រចាំសប្តាហ៍' : 'Kamrai — Weekly Shop Report')
      : km ? 'កម្រៃ — របាយការណ៍ហាងប្រចាំថ្ងៃ' : 'Kamrai — Daily Shop Report',
    `${snapshot.shop.invoiceTemplate?.businessName || snapshot.shop.name} · ${range.start} - ${range.end}`,
    '',
    `${km ? 'ការលក់សរុប' : 'Sales'}: ${money(summary.totalSales)}`,
    `${km ? 'ថ្លៃដើមទំនិញ' : 'Product costs'}: ${money(summary.knownProductCost)}`,
    `${km ? 'ចំណេញដុល' : 'Gross profit'}: ${money(summary.grossProfit)}`,
    `${km ? 'ចំណាយហាង' : 'Business expenses'}: ${money(summary.businessExpenses)}`,
    `${km ? 'ចំណេញសុទ្ធប៉ាន់ស្មាន' : 'Estimated net profit'}: ${money(summary.estimatedNetProfit)}`,
    '',
    `${km ? 'ចំនួនវិក្កយបត្រ' : 'Transactions'}: ${summary.transactionCount}`,
    `${km ? 'សាច់ប្រាក់' : 'Cash'}: ${money(summary.cashTotal)}`,
    `KHQR: ${money(summary.khqrTotal)}`,
  ];
  if (period === 'weekly') lines.push(km ? 'ចាប់ពីថ្ងៃចន្ទ ដល់ថ្ងៃបច្ចុប្បន្ន។' : 'Monday through today; week to date.');
  if (summary.hasMissingCosts) {
    lines.push('', km
      ? `⚠️ មានការលក់ ${summary.missingCostSaleCount} ដង ដែលមិនមានថ្លៃដើម។ ចំណេញមិនទាន់ពេញលេញ។`
      : `⚠️ ${summary.missingCostSaleCount} sale(s) have missing costs. Profit is incomplete.`);
  }
  lines.push('', km
    ? `ទិន្នន័យចុងក្រោយ៖ ${sync.date} ${sync.time} (${timeZone})`
    : `Last synced: ${sync.date} ${sync.time} (${timeZone})`);
  if (sync.date < date) {
    lines.push(km
      ? '⚠️ មិនទាន់បានធ្វើបច្ចុប្បន្នភាពទិន្នន័យថ្ងៃនេះ។ បើក កម្រៃ ដើម្បីធ្វើបច្ចុប្បន្នភាព។'
      : '⚠️ No sync today. Open Kamrai to sync the latest sales and expenses.');
  }
  return lines.join('\n');
}

export function validateSnapshot(input) {
  const fail = () => { throw Object.assign(new Error('Invalid shop data.'), { status: 400 }); };
  const amount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e9;
  const text = (value, limit = 120) => typeof value === 'string' && value.length <= limit;
  const dateKey = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  const shop = input?.shop;
  const telegram = input?.telegram;
  const template = { ...DEFAULT_INVOICE_TEMPLATE, ...shop?.invoiceTemplate };
  if (!shop || !text(shop.name) || !shop.name.trim() || !['USD', 'KHR'].includes(shop.currency)
    || !amount(shop.exchangeRate) || shop.exchangeRate <= 0 || !telegram
    || typeof telegram.dailyReportEnabled !== 'boolean' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(telegram.deliveryTime)
    || !['en', 'km'].includes(telegram.reportLanguage)
    || !Array.isArray(input.sales) || input.sales.length > 100000
    || !Array.isArray(input.expenses) || input.expenses.length > 100000
    || !text(template.businessName) || !text(template.phone, 60) || !text(template.footer, 500)
    || !['green', 'ink', 'blue'].includes(template.accent) || typeof template.showSignature !== 'boolean'
    || !['en', 'km'].includes(template.language)
    || (telegram.dailyPdfEnabled !== undefined && typeof telegram.dailyPdfEnabled !== 'boolean')) fail();
  const sales = input.sales.map(sale => {
    if (!sale || !text(sale.id) || !['completed', 'voided'].includes(sale.status)
      || !['cash', 'khqr'].includes(sale.paymentMethod) || !amount(sale.subtotal) || !amount(sale.discount)
      || sale.discount > sale.subtotal || !amount(sale.total)
      || Math.abs(sale.total - (sale.subtotal - sale.discount)) > 0.011
      || typeof sale.createdAt !== 'string' || sale.createdAt.length > 40 || Number.isNaN(Date.parse(sale.createdAt))
      || !Array.isArray(sale.items) || !sale.items.length || sale.items.length > 1000) fail();
    const items = sale.items.map(item => {
      if (!item || !amount(item.unitPrice) || (item.unitCost !== null && !amount(item.unitCost))
        || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 1e6) fail();
      if (item.name !== undefined && !text(item.name, 240)) fail();
      if (item.nameKm !== undefined && !text(item.nameKm, 240)) fail();
      return { name: item.name || 'Item', ...(item.nameKm ? { nameKm: item.nameKm } : {}),
        unitPrice: item.unitPrice, unitCost: item.unitCost, quantity: item.quantity };
    });
    const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    if (Math.abs(subtotal - sale.subtotal) > 0.011) fail();
    return { id: sale.id, status: sale.status, paymentMethod: sale.paymentMethod,
      createdAt: sale.createdAt, subtotal: sale.subtotal, discount: sale.discount, total: sale.total, items,
      ...(amount(sale.cashReceived) ? { cashReceived: sale.cashReceived } : {}),
      ...(amount(sale.changeGiven) ? { changeGiven: sale.changeGiven } : {}) };
  });
  const expenses = input.expenses.map(expense => {
    if (!expense || !amount(expense.amount) || !dateKey(expense.date)) fail();
    return { amount: expense.amount, date: expense.date };
  });
  // Store only the fields required for reporting; never product photos or notes.
  return { shop: { name: shop.name.trim(), currency: shop.currency, exchangeRate: shop.exchangeRate,
      invoiceTemplate: { businessName: template.businessName.trim(), phone: template.phone.trim(), footer: template.footer.trim(),
        accent: template.accent, showSignature: template.showSignature, language: template.language } },
    telegram: { dailyReportEnabled: telegram.dailyReportEnabled, deliveryTime: telegram.deliveryTime,
      reportLanguage: telegram.reportLanguage, dailyPdfEnabled: telegram.dailyPdfEnabled !== false }, sales, expenses };
}
