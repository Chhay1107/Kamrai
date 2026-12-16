// Capture to Entries: the owner's editable copy of an AI-read notebook page. Pure functions, no I/O.
// The AI draft is only a starting point: every row is re-checked here and again in SQL (capture_save).
import { parsePrice, priceToInput, type Currency } from '../onboarding/money.ts';

export type Field = 'date' | 'item' | 'qty' | 'unit_price' | 'amount' | 'currency' | 'type';
export type EntryType = 'sale' | 'expense';
export type CaptureCategory = 'transportation' | 'rent' | 'electricity' | 'packaging' | 'other';
export const CAPTURE_CATEGORIES: CaptureCategory[] = ['transportation', 'rent', 'electricity', 'packaging', 'other'];

/** One row as stored by the bot (server/capture-normalize.mjs). */
export interface ExtractedEntry {
  id: string; row: number; type: EntryType | null; date: string | null; item: string | null; qty: number | null;
  unit_price_minor: number | null; amount_minor: number | null; currency: Currency | null; category: string | null;
  written?: { date: string | null; qty: string | null; unit_price: string | null; amount: string | null };
  note?: string | null; needs_review: Field[]; reasons?: string[];
}
export interface ExtractedPage {
  quality?: string; kind?: string; total_minor: number | null; total_currency: Currency | null; total_written?: string | null;
  total_check?: 'match' | 'mismatch' | null;
}
export interface MatchableItem { id: string; name: string; name_km: string; currency: string; active: boolean }

/** What the owner edits. Text fields keep what is typed; numbers are parsed when checked. */
export interface DraftRow {
  key: string; type: EntryType | null; date: string; name: string; itemId: string | null; currency: Currency | null;
  qty: string; unitPrice: string; amount: string; category: CaptureCategory;
  /** Fields the reader was unsure about. Cleared when the owner confirms the row. */
  flags: Field[]; checked: boolean; written?: ExtractedEntry['written'];
}

const clean = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** Exact name (or Khmer name) in the same currency. No guessing: anything else stays a custom line. */
export function matchItem(name: string | null, currency: Currency | null, items: MatchableItem[]): MatchableItem | null {
  if (!name || !currency) return null;
  const n = clean(name);
  const hits = items.filter(i => i.active && i.currency === currency && (clean(i.name) === n || (i.name_km && clean(i.name_km) === n)));
  return hits.length === 1 ? hits[0] : null;
}

export function draftRows(entries: ExtractedEntry[], items: MatchableItem[]): DraftRow[] {
  return entries.map(e => {
    const currency = e.currency === 'USD' || e.currency === 'KHR' ? e.currency : null;
    const item = e.type === 'sale' ? matchItem(e.item, currency, items) : null;
    const money = (minor: number | null) => minor !== null && currency ? priceToInput(minor, currency) : '';
    return {
      key: e.id, type: e.type, date: e.date ?? '', name: e.item ?? '', itemId: item?.id ?? null, currency,
      qty: e.qty !== null ? String(e.qty) : '', unitPrice: money(e.unit_price_minor), amount: money(e.amount_minor),
      category: CAPTURE_CATEGORIES.includes(e.category as CaptureCategory) ? e.category as CaptureCategory : 'other',
      flags: [...e.needs_review], checked: e.needs_review.length === 0, written: e.written,
    };
  });
}

export function blankRow(key: string, date: string, currency: Currency): DraftRow {
  return { key, type: 'sale', date, name: '', itemId: null, currency, qty: '1', unitPrice: '', amount: '', category: 'other', flags: [], checked: true };
}

/** Date for a row the owner adds: the page's latest valid date (rows on one page usually share it), else today. */
export function pageDate(rows: DraftRow[], businessDate: string): string {
  const dates = rows.map(r => r.date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= '2000-01-01' && d <= businessDate).sort();
  return dates.at(-1) ?? businessDate;
}

const qtyOf = (row: DraftRow) => /^\d{1,6}$/.test(row.qty.trim()) ? Number(row.qty.trim()) : null;
const priceOf = (text: string, currency: Currency | null) => currency ? parsePrice(text, currency) : null;

/** The row's money in minor units, or null when it cannot be worked out yet. */
export function rowAmount(row: DraftRow): number | null {
  if (row.type === 'expense') return priceOf(row.amount, row.currency);
  const qty = qtyOf(row), unit = priceOf(row.unitPrice, row.currency);
  return qty !== null && unit !== null ? qty * unit : null;
}

/** Fields that would make the save fail. Empty = the row can be saved. */
/** What stops this row from saving. shopCurrency: every record stays in the shop's own currency (as in capture_save). */
export function rowProblems(row: DraftRow, businessDate: string, shopCurrency?: Currency): Field[] {
  const p = new Set<Field>();
  if (row.type !== 'sale' && row.type !== 'expense') p.add('type');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || Number.isNaN(Date.parse(`${row.date}T00:00:00Z`))
    || new Date(`${row.date}T00:00:00Z`).toISOString().slice(0, 10) !== row.date
    || row.date < '2000-01-01' || row.date > businessDate) p.add('date');
  if (!row.currency || (shopCurrency && row.currency !== shopCurrency)) p.add('currency');
  // capture_save needs a name on every sale line (a matched product keeps the notebook's wording).
  if (row.name.trim().length > 120 || (row.type === 'sale' && !row.name.trim())) p.add('item');
  if (row.type === 'sale') {
    const qty = qtyOf(row);
    if (qty === null || qty < 1 || qty > 100000) p.add('qty');
    const unit = priceOf(row.unitPrice, row.currency);
    if (unit === null || unit < 1) p.add('unit_price');
    else if (qty !== null && qty * unit > 1e12) p.add('amount');
  } else if (row.type === 'expense') {
    const amount = priceOf(row.amount, row.currency);
    if (amount === null || amount < 1) p.add('amount');
  }
  return [...p];
}

export interface DraftStatus { problems: number; unchecked: number; ready: boolean }
export function draftStatus(rows: DraftRow[], businessDate: string, shopCurrency?: Currency): DraftStatus {
  const problems = rows.filter(r => rowProblems(r, businessDate, shopCurrency).length).length;
  const unchecked = rows.filter(r => !r.checked).length;
  return { problems, unchecked, ready: rows.length > 0 && problems === 0 && unchecked === 0 };
}

export interface Totals { sale: Partial<Record<Currency, number>>; expense: Partial<Record<Currency, number>> }
/** Separate sums per type and currency (USD and riel are never added together). */
export function draftTotals(rows: DraftRow[]): Totals {
  const t: Totals = { sale: {}, expense: {} };
  for (const r of rows) {
    const amount = rowAmount(r);
    if (!r.type || !r.currency || amount === null) continue;
    t[r.type][r.currency] = (t[r.type][r.currency] ?? 0) + amount;
  }
  return t;
}

/** Page total written on the paper vs the rows in that currency (a hint, never a block). */
export function pageTotalCheck(page: ExtractedPage | null | undefined, rows: DraftRow[]): { written: number; currency: Currency; rows: number } | null {
  if (!page?.total_minor || !page.total_currency) return null;
  const sum = rows.filter(r => r.currency === page.total_currency).reduce((n, r) => n + (rowAmount(r) ?? 0), 0);
  return sum === page.total_minor ? null : { written: page.total_minor, currency: page.total_currency, rows: sum };
}

export type SaveEntry =
  | { type: 'sale'; date: string; currency: Currency; name: string; qty: number; unit_price_minor: number; item_id?: string }
  | { type: 'expense'; date: string; currency: Currency; name: string; amount_minor: number; category: CaptureCategory };

/** The confirmed rows in capture_save's format. Throws if any row still has a problem. */
export function saveEntries(rows: DraftRow[], businessDate: string, shopCurrency?: Currency): SaveEntry[] {
  return rows.map(r => {
    if (rowProblems(r, businessDate, shopCurrency).length) throw new Error('draft_not_ready');
    const currency = r.currency!;
    if (r.type === 'sale') return { type: 'sale', date: r.date, currency, name: r.name.trim(), qty: qtyOf(r)!,
      unit_price_minor: priceOf(r.unitPrice, currency)!, ...(r.itemId ? { item_id: r.itemId } : {}) };
    return { type: 'expense', date: r.date, currency, name: r.name.trim(), amount_minor: priceOf(r.amount, currency)!, category: r.category };
  });
}
