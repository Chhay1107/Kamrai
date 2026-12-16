import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { khmerDigits, parseWrittenNumber, toMinor, normalizeExtraction } from './capture-normalize.mjs';
import { createExtractor, imageMediaType, CaptureError, EXTRACTION_SCHEMA } from './capture-extract.mjs';

const TODAY = '2026-12-16';
let n = 0;
const newId = () => `id-${++n}`;
const conf = (o = {}) => ({ date: 'high', item: 'high', qty: 'high', unit_price: 'high', amount: 'high', currency: 'high', type: 'high', ...o });
const row = (o = {}) => ({ row: 1, type: 'sale', expense_category: null, date: '2026-12-15', date_source: 'written', written_date: '15/12',
  item: 'Tea', qty: 1, written_qty: '1', unit_price: 2, written_unit_price: '2.00', amount: 2, written_amount: '2.00', currency: 'USD',
  confidence: conf(), needs_review: [], note: null, ...o });
const page = (o = {}) => ({ quality: 'clear', kind: 'notebook', total: null, skipped: [], ...o });
const norm = (entries, p = page()) => normalizeExtraction({ page: p, entries }, { businessDate: TODAY, newId });
const one = (o) => norm([row(o)]).extracted.entries[0];

test('Khmer numerals become Arabic digits', () => {
  assert.equal(khmerDigits('១២៣៤៥៦៧៨៩០'), '1234567890');
  assert.equal(khmerDigits('ទឹក ២ ដប'), 'ទឹក 2 ដប');
});

test('numbers as written are read conservatively', () => {
  assert.equal(parseWrittenNumber('១៥០០០៛'), 15000);
  assert.equal(parseWrittenNumber('15.000', 'KHR'), 15000);
  assert.equal(parseWrittenNumber('1,500'), 1500);
  assert.equal(parseWrittenNumber('1.50'), 1.5);
  assert.equal(parseWrittenNumber('5-00'), 5);
  assert.equal(parseWrittenNumber('$3'), 3);
  assert.equal(parseWrittenNumber('1.500', 'USD'), null, 'ambiguous: 1.5 or 1500');
  assert.equal(parseWrittenNumber('abc'), null);
  assert.equal(parseWrittenNumber(null), null);
});

test('money converts to minor units only when it is real money', () => {
  assert.equal(toMinor(1.5, 'USD'), 150);
  assert.equal(toMinor(0.1 + 0.2, 'USD'), 30);
  assert.equal(toMinor(1.005, 'USD'), null, 'fractions of a cent are not money');
  assert.equal(toMinor(15000, 'KHR'), 15000);
  assert.equal(toMinor(150.5, 'KHR'), null, 'no fractions of a riel');
  assert.equal(toMinor(-1, 'USD'), null);
});

test('a clean row needs no review', () => {
  const e = one();
  assert.deepEqual([e.type, e.date, e.item, e.qty, e.unit_price_minor, e.amount_minor, e.currency, e.category], ['sale', '2026-12-15', 'Tea', 1, 200, 200, 'USD', null]);
  assert.deepEqual(e.needs_review, []);
});

test('inconsistent arithmetic is flagged, not fixed', () => {
  const e = one({ qty: 2, written_qty: '2', unit_price: 1.5, written_unit_price: '1.50', amount: 4, written_amount: '4.00' });
  assert.equal(e.amount_minor, 400, 'amount kept as written');
  assert.ok(e.needs_review.includes('amount') && e.reasons.includes('math_mismatch'));
});

test('a missing amount is derived from qty x price and flagged', () => {
  const e = one({ qty: 3, written_qty: '៣', unit_price: 5000, written_unit_price: '៥០០០', amount: null, written_amount: null, currency: 'KHR' });
  assert.equal(e.amount_minor, 15000);
  assert.ok(e.needs_review.includes('amount') && e.reasons.includes('calculated_amount'));
});

test('a row with only an amount is one unit', () => {
  const e = one({ qty: null, written_qty: null, unit_price: null, written_unit_price: null, amount: 5000, written_amount: '៥០០០', currency: 'KHR' });
  assert.deepEqual([e.qty, e.unit_price_minor, e.amount_minor], [1, 5000, 5000]);
  assert.ok(e.reasons.includes('qty_not_written'));
  assert.deepEqual(e.needs_review, []);
});

test('the model misreading Khmer digits is caught by the written text', () => {
  const e = one({ amount: 1500, written_amount: '១៥០០០', unit_price: null, written_unit_price: null, qty: null, written_qty: null, currency: 'KHR' });
  assert.ok(e.needs_review.includes('amount') && e.reasons.includes('digit_check_amount'));
});

test('unknown fields stay null and are flagged; nothing is invented', () => {
  const e = one({ currency: null, type: null, date: null, date_source: 'none', item: null });
  assert.equal(e.currency, null); assert.equal(e.type, null); assert.equal(e.date, null); assert.equal(e.item, null);
  assert.equal(e.unit_price_minor, null, 'no currency -> no minor units');
  for (const f of ['currency', 'type', 'date', 'item', 'amount']) assert.ok(e.needs_review.includes(f), f);
});

test('uncertain dates and amounts are flagged; dates out of range too', () => {
  assert.ok(one({ confidence: conf({ amount: 'medium' }) }).needs_review.includes('amount'));
  assert.ok(one({ confidence: conf({ date: 'low' }) }).needs_review.includes('date'));
  assert.deepEqual(one({ confidence: conf({ item: 'medium' }) }).needs_review, [], 'medium item spelling is not flagged');
  assert.ok(one({ date: '2026-12-17' }).reasons.includes('future_date'));
  assert.ok(one({ date: '2016-09-09' }).reasons.includes('old_date'));
  assert.ok(one({ date: '2026-02-30' }).reasons.includes('missing_date'), 'impossible date dropped');
  assert.ok(one({ needs_review: ['item'] }).needs_review.includes('item'), 'model flags are kept');
});

test('fractional quantities and riel are refused as values', () => {
  const e = one({ qty: 1.5, written_qty: '1.5' });
  assert.equal(e.qty, null); assert.ok(e.needs_review.includes('qty'));
  const k = one({ currency: 'KHR', unit_price: 100.5, written_unit_price: null, amount: 100.5, written_amount: null });
  assert.equal(k.amount_minor, null); assert.ok(k.reasons.includes('bad_money'));
});

test('expenses keep a category; sales do not', () => {
  const e = one({ type: 'expense', expense_category: 'transportation', item: 'Taxi' });
  assert.equal(e.category, 'transportation');
  assert.equal(one({ type: 'expense', expense_category: 'bribes' }).category, 'other');
  assert.equal(one({ type: 'expense', item: null }).needs_review.includes('item'), false, 'an expense may have no description');
});

test('the sample invoice: page total mismatch is reported', () => {
  const r = norm([
    row({ row: 1, item: 'Fresh sp-R', qty: 1, unit_price: 5, written_unit_price: '5-00', amount: null, written_amount: null, date: '2016-09-09', date_source: 'page' }),
    row({ row: 2, item: 'pumkin soup', qty: 1, unit_price: 8, written_unit_price: '8-00', amount: null, written_amount: null, date: '2016-09-09', date_source: 'page' }),
    row({ row: 3, item: 'coca', qty: 2, written_qty: 'Γ', unit_price: 1.5, written_unit_price: '1-50', amount: 3, written_amount: '3$', date: '2016-09-09', date_source: 'page' }),
  ], page({ kind: 'receipt', total: { amount: 17, currency: 'USD', written: '17$' } }));
  assert.equal(r.status, 'ready');
  assert.deepEqual(r.extracted.entries.map(e => e.amount_minor), [500, 800, 300]);
  assert.equal(r.extracted.page.total_minor, 1700);
  assert.equal(r.extracted.page.total_check, 'mismatch', '5 + 8 + 3 = 16, page says 17');
});

test('empty and unreadable pages', () => {
  assert.equal(norm([], page({ quality: 'clear' })).status, 'empty');
  assert.equal(norm([], page({ quality: 'unreadable' })).status, 'unreadable');
  assert.throws(() => normalizeExtraction({ page: {} }, { businessDate: TODAY }), /bad_output/);
  assert.equal(norm(Array.from({ length: 250 }, () => row())).extracted.entries.length, 200, 'capped at 200 rows');
});

// ------------------------------------------------------------------ extractor (fake Anthropic client)

const JPEG = readFileSync(new URL('../samples/capture/01-restaurant-invoice-usd.jpg', import.meta.url));
const fakeClient = (reply) => {
  const calls = [];
  return { calls, beta: { messages: { create: async (params) => { calls.push(params); return typeof reply === 'function' ? reply(params) : reply; } } } };
};
const ok = (json, extra = {}) => ({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(json) }],
  usage: { input_tokens: 4000, output_tokens: 1200, output_tokens_details: { thinking_tokens: 300 } }, ...extra });

test('image types are recognised from their bytes', () => {
  assert.equal(imageMediaType(JPEG), 'image/jpeg');
  assert.equal(imageMediaType(readFileSync(new URL('../samples/capture/01-restaurant-invoice-usd.webp', import.meta.url))), 'image/webp');
  assert.equal(imageMediaType(Buffer.from('%PDF-1.7')), null);
});

test('extractor sends the photo with the JSON schema and returns a normalized draft', async () => {
  const client = fakeClient(ok({ page: page(), entries: [row()] }));
  const extract = createExtractor({ client, newId });
  const out = await extract({ image: JPEG, businessDate: TODAY, baseCurrency: 'USD' });
  const p = client.calls[0];
  assert.equal(p.model, 'claude-opus-5-5');
  assert.equal(p.fallbacks, 'default');
  assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(p.output_config.format.type, 'json_schema');
  assert.equal(p.output_config.format.schema, EXTRACTION_SCHEMA);
  assert.equal(p.output_config.effort, 'high');
  assert.equal(p.messages[0].content[0].source.media_type, 'image/jpeg');
  assert.equal(p.messages[0].content[0].source.data, JPEG.toString('base64'));
  assert.match(p.messages[0].content[1].text, /2026-12-16/);
  assert.equal(out.status, 'ready');
  assert.equal(out.extracted.entries[0].amount_minor, 200);
  assert.deepEqual([out.usage.input_tokens, out.usage.output_tokens, out.usage.thinking_tokens], [4000, 1200, 300]);
});

test('schema: every object closes additional properties and lists all fields as required', () => {
  const walk = (s) => {
    if (s?.type === 'object') {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s?.items) walk(s.items);
    if (s?.anyOf) s.anyOf.forEach(walk);
  };
  walk(EXTRACTION_SCHEMA);
});

test('extractor failures map to fixed codes; no mock result is ever returned', async () => {
  const run = (reply) => createExtractor({ client: fakeClient(reply) })({ image: JPEG, businessDate: TODAY });
  await assert.rejects(run(ok({}, { stop_reason: 'refusal' })), e => e instanceof CaptureError && e.code === 'ai_refused');
  await assert.rejects(run(ok({}, { stop_reason: 'max_tokens' })), e => e.code === 'ai_bad_output');
  await assert.rejects(run({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] }), e => e.code === 'ai_bad_output');
  await assert.rejects(run(() => { throw new Anthropic.APIConnectionError({ message: 'down' }); }), e => e.code === 'ai_unavailable' && e.detail === 'connection');
  await assert.rejects(run(() => { throw new Anthropic.AuthenticationError(401, { type: 'error' }, 'bad key', new Headers()); }), e => e.code === 'ai_not_configured');
  await assert.rejects(run(() => { throw new Anthropic.BadRequestError(400, { message: 'Your credit balance is too low' }, undefined, new Headers()); }), e => e.code === 'ai_unavailable' && e.detail === 'no_api_credits');
  await assert.rejects(createExtractor({ client: fakeClient(ok({})) })({ image: Buffer.from('%PDF-1.7 hello'), businessDate: TODAY }), e => e.code === 'image_unsupported');
});

test('the extraction schema stays within the API limit of 16 nullable or union parameters', async () => {
  const { EXTRACTION_SCHEMA } = await import('./capture-extract.mjs');
  let unions = 0;
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node.anyOf) || Array.isArray(node.type)) unions++;
    for (const v of Object.values(node)) walk(v);
  };
  walk(EXTRACTION_SCHEMA);
  assert.ok(unions <= 16, `${unions} union parameters`);
});
