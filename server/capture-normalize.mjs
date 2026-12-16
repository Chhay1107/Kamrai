// Capture to Entries: turns the model's raw reading of a notebook page into DRAFT entries.
// Pure code, no I/O. Everything the model returns is treated as untrusted input: re-checked,
// converted to minor units (USD cents, whole riel) and flagged for review when unsure or inconsistent.
// Nothing here creates money: missing amounts are only derived from numbers written on the page.

export const FIELDS = ['date', 'item', 'qty', 'unit_price', 'amount', 'currency', 'type'];
const EXPENSE_CATEGORIES = ['transportation', 'rent', 'electricity', 'packaging', 'other'];
const MAX_ENTRIES = 200;
const MAX_MINOR = 1_000_000_000_000;

const KHMER_DIGITS = '០១២៣៤៥៦៧៨៩';
/** Khmer numerals (០-៩) -> Arabic digits; other characters unchanged. */
export function khmerDigits(text) {
  return String(text).replace(/[០-៩]/g, d => String(KHMER_DIGITS.indexOf(d)));
}

/**
 * Reads a number as written on the page ("១៥០០០៛", "1,500", "1.50", "5-00", "$3").
 * Returns null when the text is not clearly one number. Used only to double-check the model.
 */
export function parseWrittenNumber(text, currency = null) {
  if (typeof text !== 'string') return null;
  let s = khmerDigits(text).toLowerCase().replace(/\s+/g, '')
    .replace(/[$៛]|usd|khr|riel|rieles|r$/g, '');
  if (!s || !/^\d[\d.,-]*$/.test(s)) return null;
  // thousands groups: 1,500 / 15.000 (riel) / 1,500,000
  if (/^\d{1,3}([.,]\d{3})+$/.test(s) && (currency === 'KHR' || /,/.test(s) && !/\./.test(s))) return Number(s.replace(/[.,]/g, ''));
  // handwritten decimal mark: 1.50 / 1,50 / 5-00
  const dec = /^(\d+)[.,-](\d{1,2})$/.exec(s);
  if (dec) return Number(`${dec[1]}.${dec[2]}`);
  if (/^\d+$/.test(s)) return Number(s);
  return null;
}

/** Major units -> minor units, or null if the value cannot be money in that currency. */
export function toMinor(value, currency) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  const minor = currency === 'USD' ? value * 100 : value;
  const rounded = Math.round(minor);
  if (Math.abs(minor - rounded) > 1e-6 || rounded > MAX_MINOR) return null;
  return rounded;
}

const str = (v, max = 120) => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
const oneOf = (v, list) => list.includes(v) ? v : null;
const isoDate = v => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
};
const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);

/**
 * @param raw     the model's JSON (already parsed)
 * @param options businessDate (YYYY-MM-DD, Phnom Penh today), newId () => uuid
 * @returns {status: 'ready'|'empty'|'unreadable', extracted: {page, entries}}
 */
export function normalizeExtraction(raw, { businessDate, newId = () => crypto.randomUUID() }) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.entries)) throw Object.assign(new Error('bad_output'), { code: 'ai_bad_output' });
  const rawPage = raw.page && typeof raw.page === 'object' ? raw.page : {};
  const quality = oneOf(rawPage.quality, ['clear', 'hard_to_read', 'unreadable']) ?? 'hard_to_read';

  const entries = raw.entries.slice(0, MAX_ENTRIES).map((e, index) => normalizeEntry(e && typeof e === 'object' ? e : {}, index, businessDate, newId));

  const total = rawPage.total && typeof rawPage.total === 'object' ? rawPage.total : null;
  const totalCurrency = oneOf(total?.currency, ['KHR', 'USD']);
  const totalMinor = totalCurrency ? toMinor(num(total?.amount), totalCurrency) : null;
  let totalCheck = null;
  if (totalMinor !== null) {
    const same = entries.filter(e => e.currency === totalCurrency);
    if (same.length && same.every(e => e.amount_minor !== null)) {
      const sum = same.reduce((n, e) => n + e.amount_minor, 0);
      totalCheck = sum === totalMinor ? 'match' : 'mismatch';
    }
  }
  const page = {
    quality, kind: oneOf(rawPage.kind, ['notebook', 'receipt', 'other']) ?? 'other',
    total_minor: totalMinor, total_currency: totalMinor === null ? null : totalCurrency, total_written: str(total?.written, 40),
    total_check: totalCheck,
    skipped: Array.isArray(rawPage.skipped) ? rawPage.skipped.slice(0, 50).map(s => ({
      reason: oneOf(s?.reason, ['crossed_out', 'subtotal', 'running_total', 'header', 'other']) ?? 'other', text: str(s?.text, 80) })) : [],
  };
  const status = entries.length ? 'ready' : quality === 'unreadable' ? 'unreadable' : 'empty';
  return { status, extracted: { page, entries } };
}

function normalizeEntry(e, index, businessDate, newId) {
  const review = new Set();
  const reasons = new Set();
  const conf = e.confidence && typeof e.confidence === 'object' ? e.confidence : {};
  for (const f of FIELDS) {
    const c = conf[f];
    if (c === 'low' || (c === 'medium' && ['date', 'qty', 'unit_price', 'amount', 'currency'].includes(f))) { review.add(f); reasons.add(`unsure_${f}`); }
  }
  if (Array.isArray(e.needs_review)) for (const f of e.needs_review) if (FIELDS.includes(f)) { review.add(f); reasons.add(`model_flag_${f}`); }

  const type = oneOf(e.type, ['sale', 'expense']);
  if (!type) { review.add('type'); reasons.add('missing_type'); }
  const currency = oneOf(e.currency, ['KHR', 'USD']);
  if (!currency) { review.add('currency'); reasons.add('missing_currency'); }
  const item = str(e.item);
  if (!item && type !== 'expense') { review.add('item'); reasons.add('missing_item'); }

  let date = e.date_source === 'none' ? null : isoDate(e.date);
  if (!date) { review.add('date'); reasons.add('missing_date'); }
  else if (businessDate && date > businessDate) { review.add('date'); reasons.add('future_date'); }
  else if (businessDate && dayDiff(businessDate, date) > 366) { review.add('date'); reasons.add('old_date'); }

  // Quantity: whole units only. A row with only an amount is one unit (not a guess about money).
  let qty = num(e.qty);
  if (qty !== null && (!Number.isInteger(qty) || qty < 1 || qty > 100000)) { review.add('qty'); reasons.add('bad_qty'); qty = null; }

  // Money: double-check digits the model read against the text as written (Khmer numerals included).
  const checkDigits = (value, written, field) => {
    const parsed = parseWrittenNumber(written, currency);
    if (value !== null && parsed !== null && Math.abs(parsed - value) > 1e-6) { review.add(field); reasons.add(`digit_check_${field}`); }
  };
  const unitValue = num(e.unit_price), amountValue = num(e.amount);
  checkDigits(qty, e.written_qty, 'qty');
  checkDigits(unitValue, e.written_unit_price, 'unit_price');
  checkDigits(amountValue, e.written_amount, 'amount');

  let unit = currency && unitValue !== null ? toMinor(unitValue, currency) : null;
  let amount = currency && amountValue !== null ? toMinor(amountValue, currency) : null;
  if (currency && unitValue !== null && unit === null) { review.add('unit_price'); reasons.add('bad_money'); }
  if (currency && amountValue !== null && amount === null) { review.add('amount'); reasons.add('bad_money'); }

  if (qty === null && num(e.qty) === null && unit === null && amount !== null) { qty = 1; unit = amount; reasons.add('qty_not_written'); }
  if (qty !== null && unit !== null && amount !== null && qty * unit !== amount) {
    review.add('amount'); review.add('unit_price'); reasons.add('math_mismatch');
  }
  if (amount === null && qty !== null && unit !== null) { amount = qty * unit; review.add('amount'); reasons.add('calculated_amount'); }
  if (unit === null && qty !== null && amount !== null && type === 'sale') {
    if (amount % qty === 0) { unit = amount / qty; review.add('unit_price'); reasons.add('calculated_unit_price'); }
    else { review.add('unit_price'); reasons.add('missing_unit_price'); }
  }
  if (amount === null) { review.add('amount'); reasons.add('missing_amount'); }
  if (amount === 0) { review.add('amount'); reasons.add('zero_amount'); }

  return {
    id: newId(), row: Number.isInteger(e.row) ? e.row : index + 1, type, date, item, qty,
    unit_price_minor: unit, amount_minor: amount, currency,
    category: type === 'expense' ? (oneOf(e.expense_category, EXPENSE_CATEGORIES) ?? 'other') : null,
    written: { date: str(e.written_date, 40), qty: str(e.written_qty, 40), unit_price: str(e.written_unit_price, 40), amount: str(e.written_amount, 40) },
    note: str(e.note, 200),
    needs_review: FIELDS.filter(f => review.has(f)),
    reasons: [...reasons],
  };
}
