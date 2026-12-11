// Bridges the new (Supabase) onboarding to the Mini App's existing shop store: after onboarding the Mini App opens with
// the shop name, currency, language and the starter items already in place, on its Sell screen.
import type { Product, ProductVisualType, ShopState } from '../types/kamrai';
import type { Currency } from './money';

export type ShopType = 'drinks_food' | 'accessories_goods' | 'general';
export interface Handoff {
  shopName: string; shopType: ShopType; currency: Currency; language: 'km' | 'en';
  items: { id: string; name: string; priceMinor: number; visual: ProductVisualType }[];
}
export const HANDOFF_KEY = 'kamrai_onboarding_handoff';
const OPEN_SELL_KEY = 'kamrai_open_sell';

const BUSINESS_TYPE = { drinks_food: 'food', accessories_goods: 'clothing', general: 'grocery' } as const;

export function applyHandoff(state: ShopState, h: Handoff, now: Date = new Date()): ShopState {
  const rate = state.shop.exchangeRate > 0 ? state.shop.exchangeRate : 4000;
  const products: Product[] = h.items.map((i) => ({
    id: `prod-ob-${i.id.slice(0, 8)}`,
    name: i.name,
    category: h.shopType,
    cost: null,                                           // owner adds costs later; profit shows "missing cost"
    price: h.currency === 'USD' ? i.priceMinor / 100 : Math.round((i.priceMinor / rate) * 10000) / 10000,
    visual: i.visual,
    createdAt: now.toISOString(),
    stock: null,
    archived: false,
    verified: true,
    frequentlySold: false,
  }));
  return {
    ...state,
    shop: { ...state.shop, name: h.shopName, businessType: BUSINESS_TYPE[h.shopType], currency: h.currency,
      language: h.language, onboardingComplete: true },
    products,
  };
}

export function saveHandoff(h: Handoff, storage: Pick<Storage, 'setItem'> = localStorage) {
  storage.setItem(HANDOFF_KEY, JSON.stringify(h));
  storage.setItem(OPEN_SELL_KEY, '1');
}
export function readHandoff(storage: Pick<Storage, 'getItem'> = localStorage): Handoff | null {
  try {
    const v = JSON.parse(storage.getItem(HANDOFF_KEY) || 'null');
    return v && typeof v.shopName === 'string' && Array.isArray(v.items) ? v as Handoff : null;
  } catch { return null; }
}
export function clearHandoff(storage: Pick<Storage, 'removeItem'> = localStorage) { storage.removeItem(HANDOFF_KEY); }
/** True once: the Mini App opens on the Sell screen right after onboarding. */
export function consumeOpenSell(storage: Pick<Storage, 'getItem' | 'removeItem'> = localStorage): boolean {
  const v = storage.getItem(OPEN_SELL_KEY) === '1';
  if (v) storage.removeItem(OPEN_SELL_KEY);
  return v;
}

let openSellCache: boolean | null = null;
/** Same as consumeOpenSell, but gives the same answer for the rest of the page load (React may call initializers twice). */
export function openSellOnce(): boolean {
  if (openSellCache === null) openSellCache = consumeOpenSell();
  return openSellCache;
}
