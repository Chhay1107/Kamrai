// The onboarding step state machine: pure functions, no React, no network.
export type Flow = 'owner' | 'staff';
export type StepId = 'welcome' | 'consent' | 'shop' | 'items' | 'practice' | 'report' | 'done' | 'join';

export const FLOWS: Record<Flow, StepId[]> = {
  owner: ['welcome', 'consent', 'shop', 'items', 'practice', 'report', 'done'],
  staff: ['welcome', 'consent', 'join'],
};
/** Steps the owner may skip. Shop basics and items are required (at least 3 items). */
export const OPTIONAL: ReadonlySet<StepId> = new Set<StepId>(['practice', 'report']);
/** Steps before the owner agreed: nothing is stored for them on the server. */
export const PRE_CONSENT: ReadonlySet<StepId> = new Set<StepId>(['welcome', 'consent']);

export const stepsOf = (flow: Flow) => FLOWS[flow];
export const indexOf = (flow: Flow, step: StepId) => FLOWS[flow].indexOf(step);

export function progressLabel(flow: Flow, step: StepId): { current: number; total: number } {
  const i = Math.max(0, indexOf(flow, step));
  return { current: i + 1, total: FLOWS[flow].length };
}

export function next(flow: Flow, step: StepId): StepId | null {
  const list = FLOWS[flow];
  const i = list.indexOf(step);
  return i >= 0 && i < list.length - 1 ? list[i + 1] : null;
}

/**
 * Back never crosses the consent screen (the owner already agreed) and is not offered on the last screen.
 * welcome has nothing before it.
 */
export function back(flow: Flow, step: StepId): StepId | null {
  const list = FLOWS[flow];
  const i = list.indexOf(step);
  if (i <= 0) return null;
  const prev = list[i - 1];
  if (step === 'consent') return 'welcome';
  if (prev === 'consent') return null;
  if (step === 'done') return null;
  return prev;
}

/** Skip is only for optional steps; returns where it leads. */
export function skip(flow: Flow, step: StepId): StepId | null {
  return OPTIONAL.has(step) ? next(flow, step) : null;
}

export interface Saved { consented: boolean; flow: Flow; step: StepId | null; shopCompleted: boolean }

/** Where to land when the app opens: the step the owner left, never before consent, 'done' if the shop is finished. */
export function resume(saved: Saved): StepId {
  const list = FLOWS[saved.flow];
  if (!saved.consented) return 'welcome';
  if (saved.shopCompleted) return saved.flow === 'owner' ? 'done' : list[list.length - 1];
  const afterConsent = next(saved.flow, 'consent')!;
  if (!saved.step || !list.includes(saved.step) || PRE_CONSENT.has(saved.step)) return afterConsent;
  return saved.step;
}

// ---------------------------------------------------------------- validation of what the owner typed

import { parsePrice, type Currency } from './money.ts';

export const MIN_ITEMS = 3;
export interface ItemRow { id: string; name: string; price: string; cost?: string; stock?: string }

export function validShopName(name: string): boolean {
  const t = name.trim();
  return t.length >= 1 && t.length <= 60;
}

/** Rows that count: a name and a valid price. Returns the clean rows and the problems found. */
export function checkItems(rows: ItemRow[], currency: Currency): { ok: boolean; valid: { id: string; name: string; priceMinor: number; costMinor?: number | null; stockQty?: number }[]; badRows: string[] } {
  const valid: { id: string; name: string; priceMinor: number; costMinor?: number | null; stockQty?: number }[] = [];
  const badRows: string[] = [];
  for (const r of rows) {
    const name = r.name.trim();
    const priceMinor = parsePrice(r.price, currency);
    const costMinor = r.cost?.trim() ? parsePrice(r.cost, currency) : null;
    const stockQty = r.stock?.trim() && /^\d+$/.test(r.stock) ? Number(r.stock) : undefined;
    const costOk = !r.cost?.trim() || costMinor !== null;
    const stockOk = !r.stock?.trim() || (stockQty !== undefined && Number.isSafeInteger(stockQty) && stockQty <= 1_000_000);
    if (name.length >= 1 && name.length <= 80 && priceMinor !== null && costOk && stockOk) valid.push({ id: r.id, name, priceMinor, ...(r.cost !== undefined ? { costMinor } : {}), ...(stockQty !== undefined ? { stockQty } : {}) });
    else badRows.push(r.id);
  }
  return { ok: valid.length >= MIN_ITEMS && badRows.length === 0, valid, badRows };
}
