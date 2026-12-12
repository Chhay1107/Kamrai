import type { Currency, ShopProfile, CartItem } from '../types/kamrai.ts';

// Presentation bridge only: legacy components use USD display amounts. RPCs always receive integers.
export function toMinor(usd: number, currency: Currency, rate: number): number {
  const n = Math.round(usd * (currency === 'KHR' ? rate : 100));
  if (!Number.isFinite(usd) || usd < 0 || !Number.isSafeInteger(n) || n > 1e12) throw new Error('bad_amount');
  return n;
}
export const fromMinor = (n: number, currency: Currency, rate: number) => n / (currency === 'KHR' ? rate : 100);
export function formatMinor(n: number, currency: Currency): string {
  return currency === 'KHR' ? `${n.toLocaleString('en-US')} ៛` : new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n / 100);
}
export const displayMoney = (usd: number, currency: Currency, rate: number) => formatMinor(Math.round(usd * (currency === 'KHR' ? rate : 100)), currency);
export function cartAmounts(cart: CartItem[], discount: number, shop: ShopProfile) {
  const gross = cart.reduce((sum, line) => sum + toMinor(line.unitPrice, shop.currency, shop.exchangeRate) * line.quantity, 0);
  const d = Math.min(gross, toMinor(discount, shop.currency, shop.exchangeRate));
  return { subtotal: fromMinor(gross, shop.currency, shop.exchangeRate), discount: fromMinor(d, shop.currency, shop.exchangeRate), total: fromMinor(gross - d, shop.currency, shop.exchangeRate) };
}

export function parseMinorInput(raw: string, currency: Currency): number | null {
  const value = raw.trim();
  if (!(currency === 'KHR' ? /^\d+$/ : /^\d+(?:\.\d{1,2})?$/).test(value)) return null;
  const n = Math.round(Number(value) * (currency === 'USD' ? 100 : 1));
  return Number.isSafeInteger(n) && n > 0 && n <= 1e12 ? n : null;
}
