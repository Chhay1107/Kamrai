import { test } from 'node:test';
import assert from 'node:assert/strict';
import { back, next, skip, resume, progressLabel, checkItems, validShopName, FLOWS } from './steps.ts';
import { parsePrice, priceToInput, formatMoney } from './money.ts';

test('opening cost distinguishes unknown from zero; quantities must be whole and bounded', () => {
  const rows = [
    { id: '1', name: 'Unknown', price: '2000', cost: '', stock: '' },
    { id: '2', name: 'Free', price: '2000', cost: '0', stock: '0' },
    { id: '3', name: 'Known', price: '2000', cost: '1000', stock: '5' },
  ];
  const result = checkItems(rows, 'KHR');
  assert.equal(result.ok, true);
  assert.deepEqual(result.valid.map(r => r.costMinor), [null, 0, 1000]);
  assert.deepEqual(result.valid.map(r => r.stockQty), [undefined, 0, 5]);
  for (const stock of ['-1', '1.5', '1000001']) assert.equal(checkItems([{ ...rows[0], stock }, ...rows.slice(1)], 'KHR').ok, false);
  assert.equal(checkItems([{ ...rows[0], cost: '1.5' }, ...rows.slice(1)], 'KHR').ok, false);
});

test('owner flow has 7 steps and the progress label counts them', () => {
  assert.equal(FLOWS.owner.length, 7);
  assert.deepEqual(progressLabel('owner', 'welcome'), { current: 1, total: 7 });
  assert.deepEqual(progressLabel('owner', 'items'), { current: 4, total: 7 });
  assert.deepEqual(progressLabel('staff', 'join'), { current: 3, total: 3 });
});

test('next walks the flow in order and ends after done', () => {
  const seen: string[] = ['welcome'];
  for (let s = next('owner', 'welcome'); s; s = next('owner', s)) seen.push(s);
  assert.deepEqual(seen, ['welcome', 'consent', 'shop', 'items', 'practice', 'report', 'done']);
  assert.equal(next('owner', 'done'), null);
});

test('back: allowed inside setup, never across consent, never from done', () => {
  assert.equal(back('owner', 'welcome'), null);
  assert.equal(back('owner', 'consent'), 'welcome');
  assert.equal(back('owner', 'shop'), null, 'cannot go back to the consent screen after agreeing');
  assert.equal(back('owner', 'items'), 'shop');
  assert.equal(back('owner', 'practice'), 'items');
  assert.equal(back('owner', 'report'), 'practice');
  assert.equal(back('owner', 'done'), null);
  assert.equal(back('staff', 'join'), null);
});

test('skip: only practice and report; shop basics and items are required', () => {
  assert.equal(skip('owner', 'practice'), 'report');
  assert.equal(skip('owner', 'report'), 'done');
  for (const s of ['welcome', 'consent', 'shop', 'items', 'done'] as const) assert.equal(skip('owner', s), null, s);
});

test('resume: never before consent', () => {
  assert.equal(resume({ consented: false, flow: 'owner', step: null, shopCompleted: false }), 'welcome');
  assert.equal(resume({ consented: false, flow: 'owner', step: 'items', shopCompleted: false }), 'welcome');
});

test('resume: returns to the step the owner left (closing at step 4 reopens step 4)', () => {
  assert.equal(resume({ consented: true, flow: 'owner', step: 'items', shopCompleted: false }), 'items');
  assert.equal(resume({ consented: true, flow: 'owner', step: 'practice', shopCompleted: false }), 'practice');
});

test('resume: just consented -> first setup step; saved welcome/consent are not revisited', () => {
  assert.equal(resume({ consented: true, flow: 'owner', step: null, shopCompleted: false }), 'shop');
  assert.equal(resume({ consented: true, flow: 'owner', step: 'consent', shopCompleted: false }), 'shop');
  assert.equal(resume({ consented: true, flow: 'staff', step: null, shopCompleted: false }), 'join');
});

test('resume: finished shop goes to done; a step from the other flow is ignored', () => {
  assert.equal(resume({ consented: true, flow: 'owner', step: 'items', shopCompleted: true }), 'done');
  assert.equal(resume({ consented: true, flow: 'staff', step: 'items', shopCompleted: false }), 'join');
});

test('shop name rules', () => {
  assert.equal(validShopName(''), false);
  assert.equal(validShopName('   '), false);
  assert.equal(validShopName('Sokha Mart'), true);
  assert.equal(validShopName('ហាងសុខា'), true);
  assert.equal(validShopName('x'.repeat(61)), false);
});

test('parsePrice: integers in the smallest unit', () => {
  assert.equal(parsePrice('2.5', 'USD'), 250);
  assert.equal(parsePrice('2.50', 'USD'), 250);
  assert.equal(parsePrice('2', 'USD'), 200);
  assert.equal(parsePrice('0.05', 'USD'), 5);
  assert.equal(parsePrice('1,250.75', 'USD'), 125075);
  assert.equal(parsePrice('2000', 'KHR'), 2000);
  assert.equal(parsePrice('2,000', 'KHR'), 2000);
  for (const bad of ['', 'abc', '-1', '1.234', '2.', '.5']) assert.equal(parsePrice(bad, 'USD'), null, `USD ${bad}`);
  for (const bad of ['', '1.5', '-5', '2e3', '99999999999']) assert.equal(parsePrice(bad, 'KHR'), null, `KHR ${bad}`);
  assert.equal(parsePrice('0.1', 'USD'), 10, 'no floating point drift');
  assert.equal(parsePrice('19.99', 'USD'), 1999);
});

test('price display helpers round-trip', () => {
  assert.equal(priceToInput(250, 'USD'), '2.50');
  assert.equal(priceToInput(200, 'USD'), '2');
  assert.equal(priceToInput(2000, 'KHR'), '2000');
  assert.equal(parsePrice(priceToInput(1999, 'USD'), 'USD'), 1999);
  assert.equal(formatMoney(250, 'USD'), '$2.50');
  assert.equal(formatMoney(12000, 'KHR'), '12,000 ៛');
});

test('checkItems: needs 3 good rows and flags bad ones', () => {
  const row = (id: string, name: string, price: string) => ({ id, name, price });
  assert.equal(checkItems([row('1', 'a', '1'), row('2', 'b', '2')], 'USD').ok, false, 'only 2 rows');
  const three = [row('1', 'a', '1'), row('2', 'b', '2.5'), row('3', 'c', '3')];
  const ok = checkItems(three, 'USD');
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.valid.map((v) => v.priceMinor), [100, 250, 300]);
  const bad = checkItems([...three, row('4', '', '5'), row('5', 'e', 'x')], 'USD');
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.badRows, ['4', '5']);
  assert.equal(checkItems(three, 'KHR').ok, false, '1.5 is not a whole riel amount');
});
