// Turns a parsed transcript into a draft sale. Prices come ONLY from the shop's items table.
import type { ParsedSale, PaymentMethod } from './parse.ts';

export type Currency = 'USD' | 'KHR';
export interface CatalogItem { id: string; name: string; aliases?: string[]; currency: Currency; price_minor: number }

export interface DraftLine { itemId: string; name: string; qty: number; confidence: number; unitPriceMinor: number; lineTotalMinor: number }
export interface Draft {
  saleId: string;                 // client UUID minted now; reused on every confirm attempt => no duplicate sale
  currency: Currency;
  exchangeRate: number;           // riel per USD
  lines: DraftLine[];
  totalMinor: number;
  payment: PaymentMethod | null;  // as heard; null = not said (card shows "cash (assumed)")
  unmatched: string[];
}

/** Same rule as SQL convert_minor(): round to the nearest minor unit, riel per USD. */
export function convertMinor(amount: number, from: Currency, to: Currency, rate: number): number {
  if (from === to) return amount;
  return from === 'USD' ? Math.round((amount * rate) / 100) : Math.round((amount * 100) / rate);
}

export function buildDraft(parsed: ParsedSale, catalog: CatalogItem[], exchangeRate: number, saleId: string): Draft | null {
  const byId = new Map(catalog.map((i) => [i.id, i]));
  const known = parsed.lines.filter((l) => byId.has(l.itemId));
  if (known.length === 0) return null;
  const currency = byId.get(known[0].itemId)!.currency;       // the sale is rung up in the first item's currency
  const lines: DraftLine[] = known.map((l) => {
    const item = byId.get(l.itemId)!;
    const unit = convertMinor(item.price_minor, item.currency, currency, exchangeRate);
    return { itemId: l.itemId, name: item.name, qty: l.qty, confidence: l.confidence, unitPriceMinor: unit, lineTotalMinor: unit * l.qty };
  });
  return {
    saleId, currency, exchangeRate, lines,
    totalMinor: lines.reduce((s, l) => s + l.lineTotalMinor, 0),
    payment: parsed.payment, unmatched: parsed.unmatched,
  };
}
