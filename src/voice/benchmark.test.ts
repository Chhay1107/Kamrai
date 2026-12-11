import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, scoreSale, summarize, transcriptErrors, type ExpectedSale, type ProviderRun } from './benchmark.ts';
import type { ParsedSale } from './parse.ts';

const exp = (lines: [string, number][], payment: ExpectedSale['payment'] = null): ExpectedSale => ({ lines: new Map(lines), payment });
const got = (lines: [string, number][], payment: ParsedSale['payment'] = null, unmatched: string[] = []): ParsedSale =>
  ({ lines: lines.map(([itemId, qty]) => ({ itemId, name: itemId, qty, confidence: 1 })), payment, unmatched });

test('scoreSale: exact / one-tap / fail', () => {
  assert.equal(scoreSale(exp([['a', 2], ['b', 1]], 'cash'), got([['a', 2], ['b', 1]], 'cash')).outcome, 'exact');
  assert.equal(scoreSale(exp([['a', 2]], 'cash'), got([['a', 2]], null)).outcome, 'exact', 'missing payment = assumed cash');
  assert.equal(scoreSale(exp([['a', 2], ['b', 1]]), got([['a', 3], ['b', 1]])).outcome, 'one_tap');        // one wrong qty
  assert.equal(scoreSale(exp([['a', 2], ['b', 1]]), got([['a', 2]])).outcome, 'one_tap');                  // one missing line
  assert.equal(scoreSale(exp([['a', 2]]), got([['a', 2], ['z', 1]])).outcome, 'one_tap');                  // one extra line
  assert.equal(scoreSale(exp([['a', 2]], 'khqr'), got([['a', 2]], 'cash')).outcome, 'one_tap');            // wrong payment
  assert.equal(scoreSale(exp([['a', 2]]), got([['a', 2]], null, ['latte'])).outcome, 'one_tap');           // all right but noise shown
  assert.equal(scoreSale(exp([['a', 2], ['b', 1]]), got([['a', 3], ['b', 2]])).outcome, 'fail');           // two fixes
  assert.equal(scoreSale(exp([['a', 2]]), got([])).edits, 1);
  assert.equal(scoreSale(exp([['a', 2], ['b', 1]]), got([])).outcome, 'fail');
});

test('transcriptErrors: word and character edits (Khmer-safe)', () => {
  const e = transcriptErrors('two iced coffee one croissant', 'two ice coffee one croissant');
  assert.deepEqual([e.wordEdits, e.words], [1, 5]);
  assert.ok(e.charEdits === 1 && e.chars > 20);
  const k = transcriptErrors('កាហ្វេទឹកកក ពីរ', 'កាហ្វេទឹកកក ពីរ');
  assert.equal(k.wordEdits + k.charEdits, 0);
});

test('summarize: pass rule at 90%, cost per 100 sales from price per minute', () => {
  const run = (exact: number, oneTap: number, fail: number): ProviderRun => ({
    provider: 'p', sales: exact + oneTap + fail, exact, oneTap, fail, wordEdits: 1, words: 20, charEdits: 4, chars: 100,
    latencyMs: [1000, 3000], audioMs: 5 * 6000,   // 5 clips x 6 s
  });
  assert.equal(summarize(run(6, 3, 1), 0.4).pass, true);          // 90% -> pass (inclusive)
  assert.equal(summarize(run(6, 2, 2), 0.4).pass, false);         // 80%
  const s = summarize(run(3, 1, 1), 0.4);
  assert.equal(s.avgLatencyMs, 2000);
  assert.ok(Math.abs(s.costPer100! - (6000 / 60000) * 100 * 0.4) < 1e-9);   // 6 s avg = 0.1 min x 100 x $0.40 = $4.00
  assert.equal(s.wordAccuracy, 0.95);
  assert.equal(summarize(run(1, 0, 0), undefined).costPer100, null);
});

test('parseCsv handles quotes, Khmer and blank lines', () => {
  assert.deepEqual(parseCsv('file,item,qty\r\ns1,"Iced, Coffee",2\n\ns2,កាហ្វេ,1\n'), [['file', 'item', 'qty'], ['s1', 'Iced, Coffee', '2'], ['s2', 'កាហ្វេ', '1']]);
});
