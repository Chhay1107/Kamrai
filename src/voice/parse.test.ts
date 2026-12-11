import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSale, normalizeText, similarity, MAX_QTY, type ShopItem } from './parse.ts';

const items: ShopItem[] = [
  { id: 'coffee', name: 'Iced Coffee', aliases: ['កាហ្វេទឹកកក', 'cafe ice'] },
  { id: 'croissant', name: 'Croissant', aliases: ['ក្រូសង់'] },
  { id: 'water', name: 'Bottled Water', aliases: ['water', 'ទឹកដប'] },
  { id: 'noodle', name: 'Noodle Soup', aliases: ['គុយទាវ'] },
  { id: 'hotcoffee', name: 'Coffee' },
];
const lines = (r: ReturnType<typeof parseSale>) => Object.fromEntries(r.lines.map((l) => [l.itemId, l.qty]));

test('normalizeText: lowercases, Khmer digits, punctuation, zero-width spaces', () => {
  assert.equal(normalizeText('  Two  ICED-coffee,​one! '), 'two iced-coffee one');
  assert.equal(normalizeText('កាហ្វេ ២ ក្រូសង់ ១០'), 'កាហ្វេ 2 ក្រូសង់ 10');
});

test('the canonical example: "two iced coffee, one croissant, cash"', () => {
  const r = parseSale('Two iced coffee, one croissant, cash', items);
  assert.deepEqual(lines(r), { coffee: 2, croissant: 1 });
  assert.equal(r.payment, 'cash');
  assert.deepEqual(r.unmatched, []);
  assert.equal(r.lines[0].confidence, 1);
});

test('digits, plurals, "and", khqr variants', () => {
  const r = parseSale('3 bottled waters and 2 croissants khqr please', items);
  assert.deepEqual(lines(r), { water: 3, croissant: 2 });
  assert.equal(r.payment, 'khqr');
  assert.deepEqual(r.unmatched, []);
  assert.equal(parseSale('one croissant K H Q R', items).payment, 'khqr');
  assert.equal(parseSale('one croissant scan', items).payment, 'khqr');
  assert.equal(parseSale('one croissant by card', items).payment, 'other');
  assert.equal(parseSale('one croissant', items).payment, null);
});

test('English number words incl. compounds, a/an, x3, 3x', () => {
  assert.deepEqual(lines(parseSale('twenty one water', items)), { water: 21 });
  assert.deepEqual(lines(parseSale('fifteen croissant', items)), { croissant: 15 });
  assert.deepEqual(lines(parseSale('a croissant', items)), { croissant: 1 });
  assert.deepEqual(lines(parseSale('croissant x3', items)), { croissant: 3 });
  assert.deepEqual(lines(parseSale('3x croissant', items)), { croissant: 3 });
  assert.deepEqual(lines(parseSale('croissant', items)), { croissant: 1 });   // no number = 1
});

test('quantity after the item (STT / Khmer word order) still attaches', () => {
  assert.deepEqual(lines(parseSale('croissant two, water three', items)), { croissant: 2, water: 3 });
});

test('Khmer numerals', () => {
  const r = parseSale('កាហ្វេទឹកកក ២ ក្រូសង់ ១', items);
  assert.deepEqual(lines(r), { coffee: 2, croissant: 1 });
  assert.deepEqual(r.unmatched, []);
  assert.deepEqual(lines(parseSale('ក្រូសង់ ១០', items)), { croissant: 10 });
});

test('Khmer number words, unit words and payment', () => {
  const r = parseSale('កាហ្វេទឹកកក ពីរ កែវ ក្រូសង់ មួយ សាច់ប្រាក់', items);
  assert.deepEqual(lines(r), { coffee: 2, croissant: 1 });
  assert.equal(r.payment, 'cash');
  assert.deepEqual(r.unmatched, []);
  assert.deepEqual(lines(parseSale('ក្រូសង់ ដប់មួយ', items)), { croissant: 11 });
  assert.deepEqual(lines(parseSale('ទឹកដប ម្ភៃមួយ', items)), { water: 21 });
  assert.deepEqual(lines(parseSale('ក្រូសង់ ប្រាំមួយ', items)), { croissant: 6 });   // 6, not 5 + 1
  assert.equal(parseSale('ក្រូសង់ មួយ ស្កេន', items).payment, 'khqr');
});

test('unspaced Khmer text', () => {
  const r = parseSale('កាហ្វេទឹកកកពីរក្រូសង់មួយ', items);
  assert.deepEqual(lines(r), { coffee: 2, croissant: 1 });
  assert.deepEqual(r.unmatched, []);
});

test('fuzzy matches report confidence below 1', () => {
  const r = parseSale('two icd coffee and one croisant', items);
  assert.deepEqual(lines(r), { coffee: 2, croissant: 1 });
  assert.ok(r.lines.every((l) => l.confidence >= 0.8 && l.confidence < 1), JSON.stringify(r.lines));
  assert.ok(similarity('croissant', 'croisant') > 0.85);
});

test('longest match wins: "iced coffee" is not read as plain "coffee"', () => {
  assert.deepEqual(lines(parseSale('two iced coffee', items)), { coffee: 2 });
  assert.deepEqual(lines(parseSale('two coffee', items)), { hotcoffee: 2 });
});

test('things not in the catalogue are reported, never guessed', () => {
  const r = parseSale('two croissant and three green tea latte', items);
  assert.deepEqual(lines(r), { croissant: 2 });
  assert.ok(r.unmatched.some((u) => u.includes('green tea latte')), JSON.stringify(r.unmatched));
  assert.deepEqual(r.unmatched, ['three green tea latte']);   // the stray "three" is shown with its phrase
  const k = parseSale('ក្រូសង់ មួយ បាយឆា ពីរ', items);
  assert.deepEqual(lines(k), { croissant: 1 });
  assert.ok(k.unmatched.length > 0);
});

test('a low-similarity word is not matched to an item', () => {
  const r = parseSale('two crayons', items);
  assert.deepEqual(r.lines, []);
  assert.ok(r.unmatched.length > 0);
});

test('same item mentioned twice is merged', () => {
  assert.deepEqual(lines(parseSale('two croissant and one croissant', items)), { croissant: 3 });
});

test('implausible quantity is reported instead of sold', () => {
  const r = parseSale('999 croissant', items);
  assert.deepEqual(r.lines, []);
  assert.ok(r.unmatched.join(' ').includes('999'));
  assert.deepEqual(lines(parseSale(`${MAX_QTY} croissant`, items)), { croissant: MAX_QTY });
});

test('conflicting payment words are reported, payment stays null', () => {
  const r = parseSale('one croissant cash khqr', items);
  assert.equal(r.payment, null);
  assert.ok(r.unmatched.join(' ').includes('cash'));
});

test('ambiguous alias (two items, same word) is reported, not guessed', () => {
  const dup: ShopItem[] = [{ id: 'a', name: 'Red Bull' }, { id: 'b', name: 'Red Bull Zero', aliases: ['red bull'] }];
  const r = parseSale('two red bull', dup);
  assert.deepEqual(r.lines, []);
  assert.ok(r.unmatched.join(' ').includes('red bull'), JSON.stringify(r.unmatched));
});

test('empty / whitespace / noise transcripts', () => {
  for (const s of ['', '   ', '\n', 'um uh please', '...', '៕']) {
    assert.deepEqual(parseSale(s, items), { lines: [], payment: null, unmatched: [] }, JSON.stringify(s));
  }
  assert.deepEqual(parseSale('two coffee', []), { lines: [], payment: null, unmatched: ['two coffee'] });
});

test('never invents items: every returned id comes from the catalogue (fuzz)', () => {
  const ids = new Set(items.map((i) => i.id));
  const words = ['two', 'coffee', 'ice', 'cof', 'ក្រូ', 'មួយ', '5', 'water', 'wat', 'cash', 'x2', 'កាហ្វេ', 'soup', 'noodl', 'and', 'ទឹក', 'qr'];
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let n = 0; n < 500; n++) {
    const s = Array.from({ length: 1 + Math.floor(rnd() * 7) }, () => words[Math.floor(rnd() * words.length)]).join(rnd() < 0.3 ? '' : ' ');
    const r = parseSale(s, items);
    for (const l of r.lines) { assert.ok(ids.has(l.itemId), s); assert.ok(l.qty >= 1 && l.qty <= MAX_QTY, s); }
  }
});
