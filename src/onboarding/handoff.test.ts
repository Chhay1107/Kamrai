import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyHandoff, clearHandoff, consumeOpenSell, readHandoff, saveHandoff, type Handoff } from './handoff.ts';
import type { ShopState } from '../types/kamrai.ts';

const empty = (): ShopState => ({
  shop: { name: 'ហាងរបស់ខ្ញុំ', businessType: 'grocery', currency: 'USD', exchangeRate: 4000, language: 'km', onboardingComplete: false },
  products: [], sales: [], expenses: [],
  telegram: { connected: false, accountName: '', dailyReportEnabled: true, deliveryTime: '20:00', reportLanguage: 'km', dailyPdfEnabled: true },
} as ShopState);
const h = (over: Partial<Handoff> = {}): Handoff => ({
  shopName: 'Dara Mart', shopType: 'drinks_food', currency: 'USD', language: 'en',
  items: [{ id: 'aaaaaaaa-1111-4111-8111-111111111111', name: 'Iced coffee', priceMinor: 250, visual: 'coffee' },
          { id: 'bbbbbbbb-2222-4222-8222-222222222222', name: 'Water', priceMinor: 50, visual: 'water' }], ...over,
});
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

test('applyHandoff fills shop profile and products (USD cents -> dollars), marks onboarding complete', () => {
  const s = applyHandoff(empty(), h(), new Date('2026-12-11T00:00:00Z'));
  assert.equal(s.shop.name, 'Dara Mart');
  assert.equal(s.shop.businessType, 'food');
  assert.equal(s.shop.language, 'en');
  assert.equal(s.shop.onboardingComplete, true);
  assert.deepEqual(s.products.map((p) => [p.name, p.price, p.cost, p.visual, p.verified]), [['Iced coffee', 2.5, null, 'coffee', true], ['Water', 0.5, null, 'water', true]]);
  assert.notEqual(s.products[0].id, s.products[1].id);
});

test('KHR prices convert to the Mini App\'s USD base using the shop rate', () => {
  const s = applyHandoff(empty(), h({ currency: 'KHR', items: [{ id: 'cccccccc-3333-4333-8333-333333333333', name: 'Noodles', priceMinor: 6000, visual: 'noodles' }] }));
  assert.equal(s.shop.currency, 'KHR');
  assert.equal(s.products[0].price, 1.5);
});

test('shop types map to Mini App business types', () => {
  assert.equal(applyHandoff(empty(), h({ shopType: 'accessories_goods' })).shop.businessType, 'clothing');
  assert.equal(applyHandoff(empty(), h({ shopType: 'general' })).shop.businessType, 'grocery');
});

test('handoff storage round trip; open-sell flag is read once', () => {
  const st = memory();
  assert.equal(readHandoff(st), null);
  saveHandoff(h(), st as any);
  assert.equal(readHandoff(st)?.shopName, 'Dara Mart');
  assert.equal(consumeOpenSell(st), true);
  assert.equal(consumeOpenSell(st), false);
  clearHandoff(st);
  assert.equal(readHandoff(st), null);
  st.setItem('kamrai_onboarding_handoff', '{broken');
  assert.equal(readHandoff(st), null, 'garbage is ignored');
});
