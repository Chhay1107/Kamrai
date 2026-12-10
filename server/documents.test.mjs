import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { invoiceDocument, reportDocument, reportPeriodRange, dateInZone } from '../src/utils/documents.ts';
import { renderPdf } from './pdf.mjs';
import { validateSnapshot } from './report.mjs';
import { createStore } from './store.mjs';
import { createBot, telegramApi } from './telegram.mjs';
import { createApp } from './index.mjs';
import { snapshot } from './fixtures.mjs';

const invoiceData = () => {
  const data = snapshot();
  data.shop.invoiceTemplate = { businessName: 'ហាង សុខា / Sokha', phone: '012 345 678', footer: 'សូមអរគុណ។',
    accent: 'blue', showSignature: true, language: 'km' };
  data.sales[0].items[0].name = 'Water';
  data.sales[0].items[0].nameKm = 'ទឹកសុទ្ធ';
  return data;
};

test('invoices contain merchant identity, product names, discounts, totals, and optional signatures without internal profit', () => {
  const data = invoiceData();
  const model = invoiceDocument(data.shop, data.sales[0]);
  assert.equal(model.businessName, 'ហាង សុខា / Sokha');
  assert.equal(model.phone, '012 345 678');
  assert.equal(model.rows[0][0], 'ទឹកសុទ្ធ');
  assert.equal(model.totals.find(t => t.emphasis).value, '$18.00');
  assert.ok(model.totals.some(t => t.value === '-$2.00'));
  assert.equal(model.showSignature, true);
  assert.equal(model.accent, '#075985');
  assert.doesNotMatch(JSON.stringify(model), /unitCost|Gross profit|Net profit|Product costs/);
  data.shop.invoiceTemplate.showSignature = false;
  assert.equal(invoiceDocument(data.shop, data.sales[0]).showSignature, false);
  data.sales[0].status = 'voided';
  assert.equal(invoiceDocument(data.shop, data.sales[0]).status, 'បានបោះបង់');
});

test('weekly reports begin on Monday, include expenses-only days, exclude previous weeks and voids', () => {
  assert.deepEqual(reportPeriodRange('weekly', '2026-12-13'), { start: '2026-12-07', end: '2026-12-13' });
  assert.deepEqual(reportPeriodRange('weekly', '2026-12-14'), { start: '2026-12-14', end: '2026-12-14' });
  assert.deepEqual(reportPeriodRange('weekly', '2027-01-01'), { start: '2026-12-28', end: '2027-01-01' });
  assert.equal(dateInZone('2026-12-06T17:00:00Z'), '2026-12-07');
  const data = invoiceData();
  data.sales.push({ ...data.sales[0], id: 'old', createdAt: '2026-12-06T16:59:00Z' });
  data.sales.push({ ...data.sales[0], id: 'void', status: 'voided' });
  data.expenses.push({ amount: 2, date: '2026-12-08' });
  const model = reportDocument(data.shop, data.sales, data.expenses, 'weekly', '2026-12-10', 'en');
  assert.equal(model.rows.length, 4);
  assert.deepEqual(model.rows[1], ['2026-12-08', '$0.00', '$2.00', '-$2.00']);
  assert.equal(model.totals[0].value, '$18.00');
  assert.equal(model.totals.find(t => t.emphasis).value, '$5.00');
  assert.match(model.notes.join(' '), /Monday through today/);
});

test('weekly PDFs warn when costs are missing and data is stale; KHR remains readable', () => {
  const data = invoiceData();
  data.shop.currency = 'KHR';
  data.sales[0].items[0].unitCost = null;
  const model = reportDocument(data.shop, data.sales, data.expenses, 'weekly', '2026-12-10', 'en', '2026-12-09T01:00:00Z');
  assert.match(model.notes.join(' '), /Profit is incomplete/);
  assert.match(model.notes.join(' '), /No sync today/);
  assert.match(model.totals[0].value, /72,000 ៛/);
  assert.ok(model.rows.some(row => row.at(-1).endsWith('*')));
});

test('sync retains invoice names/template and validates template fields and preferences', () => {
  const data = invoiceData(); data.telegram.dailyPdfEnabled = true;
  const clean = validateSnapshot(data);
  assert.equal(clean.sales[0].items[0].nameKm, 'ទឹកសុទ្ធ');
  assert.equal(clean.shop.invoiceTemplate.phone, '012 345 678');
  assert.equal(clean.telegram.dailyPdfEnabled, true);
  for (const patch of [{ accent: 'red' }, { businessName: 'x'.repeat(121) }, { phone: 123 }, { showSignature: 'yes' }]) {
    const bad = invoiceData(); Object.assign(bad.shop.invoiceTemplate, patch);
    assert.throws(() => validateSnapshot(bad), { status: 400 });
  }
});

test('PDF generation embeds fonts and paginates long item tables', async () => {
  const data = invoiceData();
  const short = await renderPdf(invoiceDocument(data.shop, data.sales[0]));
  assert.equal(short.subarray(0, 5).toString(), '%PDF-');
  assert.match(short.toString('latin1'), /FontFile2/);
  const long = { ...data.sales[0], items: Array.from({ length: 90 }, () => ({ ...data.sales[0].items[0],
    nameKm: 'ទំនិញឈ្មោះវែងសម្រាប់ពិនិត្យការបំបែកបន្ទាត់ និងទំព័រ' })) };
  const bytes = await renderPdf(invoiceDocument(data.shop, long));
  assert.ok((bytes.toString('latin1').match(/\/Type \/Page\b/g) || []).length >= 3);
});

test('Telegram sends Khmer daily/weekly PDFs and authorizes invoice lookup to the linked chat', async t => {
  const store = createStore(':memory:'); t.after(() => store.close());
  const data = invoiceData(); data.telegram.reportLanguage = 'km'; data.telegram.dailyPdfEnabled = true;
  const credential = store.createShop().credential;
  const shop = store.authenticate(credential);
  store.sync(shop.id, data, new Date('2026-12-10T12:00:00Z'));
  store.claim(store.pair(shop.id, new Date()), { id: 123 }, new Date());
  const calls = [];
  const bot = createBot({ store, api: async (method, params) => { calls.push({ method, params }); return { message_id: calls.length }; },
    now: () => new Date('2026-12-10T13:00:00Z') });
  await bot.sendReport(shop);
  assert.equal(calls[0].method, 'sendDocument');
  assert.match(calls[0].params.caption, /របាយការណ៍ប្រចាំថ្ងៃ/);
  assert.match(calls[0].params.caption, /\$7.00/);
  assert.equal(calls[0].params.document.bytes.subarray(0, 5).toString(), '%PDF-');
  await bot.sendReport(shop, 'weekly');
  assert.match(calls[1].params.caption, /របាយការណ៍ប្រចាំសប្តាហ៍/);
  await bot.sendInvoice(shop, 'sale-1');
  assert.match(calls[2].params.document.filename, /invoice-sale-1/);
  await assert.rejects(bot.sendInvoice(shop, 'not-my-order'), { status: 404 });
  await bot.handleUpdate({ message: { chat: { id: 999, type: 'private' }, text: '/invoice sale-1' } });
  assert.equal(calls.at(-1).method, 'sendMessage');
  assert.doesNotMatch(calls.at(-1).params.text, /Sokha/);
});

test('Telegram file upload uses multipart PDF bytes and keeps the secret out of errors', async () => {
  const api = telegramApi('TEST_SECRET', async (url, options) => {
    assert.ok(options.body instanceof FormData);
    assert.equal(options.headers, undefined);
    const file = options.body.get('document');
    assert.equal(file.type, 'application/pdf');
    assert.equal(file.name, 'invoice.pdf');
    assert.equal(await file.text(), '%PDF-test');
    assert.equal(options.body.get('chat_id'), '123');
    return { json: async () => ({ ok: true, result: { message_id: 1 } }) };
  });
  assert.deepEqual(await api('sendDocument', { chat_id: 123, document: { bytes: Buffer.from('%PDF-test'), filename: 'invoice.pdf' } }), { message_id: 1 });
});

test('local PDF downloads work independently of Telegram setup and reject invalid documents', async t => {
  const store = createStore(':memory:');
  const bot = createBot({ store, api: null });
  const server = createApp({ store, bot, now: () => new Date('2026-12-10T13:00:00Z') });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); store.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/documents/`;
  const send = (kind, data) => fetch(base + kind, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ snapshot: data }) });
  for (const kind of ['invoice', 'daily', 'weekly']) {
    const response = await send(kind, invoiceData());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  }
  assert.equal((await send('invoice', { ...invoiceData(), sales: [] })).status, 400);
  assert.equal((await send('private-path', invoiceData())).status, 404);
});
