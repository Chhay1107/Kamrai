import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onboardingText, fillText } from './translations.ts';
import templates from './templates.json' with { type: 'json' };

const keys = (o: object) => Object.keys(o).sort();
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('Khmer and English have exactly the same keys', () => {
  assert.deepEqual(keys(onboardingText.km), keys(onboardingText.en));
});

test('no empty strings, and placeholders match between languages', () => {
  for (const k of Object.keys(onboardingText.en) as (keyof typeof onboardingText.en)[]) {
    assert.ok(onboardingText.en[k].trim().length > 0, `en.${k} is empty`);
    assert.ok(onboardingText.km[k].trim().length > 0, `km.${k} is empty`);
    assert.deepEqual(placeholders(onboardingText.km[k]), placeholders(onboardingText.en[k]), `placeholders differ in ${k}`);
  }
});

test('Khmer strings really contain Khmer script (not an untranslated copy), except names/brands', () => {
  const allowSame = new Set(['langEn', 'hourValue']);
  for (const k of Object.keys(onboardingText.en) as (keyof typeof onboardingText.en)[]) {
    if (allowSame.has(k)) continue;
    assert.match(onboardingText.km[k], /[ក-៿]/, `km.${k} has no Khmer letters`);
  }
});

test('fillText replaces placeholders', () => {
  assert.equal(fillText('Step {current} of {total}', { current: 3, total: 7 }), 'Step 3 of 7');
  assert.equal(fillText('Hi {x}', {}), 'Hi {x}');
});

test('templates: 3 shop types, 8 items each, unique keys, integer prices in both currencies, Khmer names', () => {
  for (const type of ['drinks_food', 'accessories_goods', 'general'] as const) {
    const items = (templates as any)[type] as { key: string; en: string; km: string; price: { USD: number; KHR: number } }[];
    assert.equal(items.length, 8, `${type} has 8 items`);
    assert.equal(new Set(items.map((i) => i.key)).size, 8, `${type} keys unique`);
    for (const i of items) {
      assert.ok(Number.isInteger(i.price.USD) && i.price.USD > 0, `${i.key} USD cents`);
      assert.ok(Number.isInteger(i.price.KHR) && i.price.KHR > 0, `${i.key} KHR riel`);
      assert.match(i.km, /[ក-៿]/, `${i.key} has a Khmer name`);
      assert.doesNotMatch(i.km, /[฀-๿]/, `${i.key} Khmer name has no Thai letters`);
    }
  }
});
