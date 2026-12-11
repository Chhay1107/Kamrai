// Money is always an integer in the smallest unit: USD cents, KHR riel.
export type Currency = 'USD' | 'KHR';
export const MAX_MINOR = 1_000_000_000;

/** "2.5" -> 250 (USD). "2000" -> 2000 (KHR). Returns null for anything that is not a clean, non-negative amount. */
export function parsePrice(text: string, currency: Currency): number | null {
  const t = text.trim().replace(/,/g, '');
  if (currency === 'KHR') {
    if (!/^\d{1,10}$/.test(t)) return null;
    const n = Number(t);
    return n <= MAX_MINOR ? n : null;
  }
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
  return n <= MAX_MINOR ? n : null;
}

/** 250 -> "2.50" (USD), 2000 -> "2000" (KHR): what an input field shows for a stored price. */
export function priceToInput(minor: number, currency: Currency): string {
  return currency === 'KHR' ? String(minor) : (minor / 100).toFixed(2).replace(/\.00$/, '');
}

/** For display: $2.50 / 2,000 ៛ */
export function formatMoney(minor: number, currency: Currency): string {
  return currency === 'KHR' ? `${minor.toLocaleString('en-US')} ៛` : `$${(minor / 100).toFixed(2)}`;
}
