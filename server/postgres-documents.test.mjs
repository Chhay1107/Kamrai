import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostgresDocuments, postgresDocumentModel } from './postgres-documents.mjs';
import { documentHarness, sqlFixtures, SHOP, SALE } from '../e2e/postgres-document-harness.mjs';
const fixtures = sqlFixtures();
test('document service configuration fails closed for partial configuration or insecure remote URLs', () => {
  assert.equal(createPostgresDocuments({}), null);
  assert.throws(() => createPostgresDocuments({url:'https://example.test'}), /both/);
  assert.throws(() => createPostgresDocuments({url:'http://example.test',anonKey:'test-anon'}), /HTTPS/);
});
test('authoritative invoice preserves total, allocated line net/discount, appearance and cost privacy', () => {
  const model = postgresDocumentModel(fixtures.invoice);
  assert.equal(model.businessName, 'Receipt name'); assert.equal(model.accent, '#075985');
  assert.equal(model.showSignature, false); assert.equal(model.rows[0][3], '$1.00'); assert.equal(model.rows[0][4], '$3.00');
  assert.equal(model.totals.find(t => t.emphasis).value, '$3.00');
  assert.doesNotMatch(JSON.stringify(model), /unit_cost|line_cost|Product costs|Gross profit|Net profit|\$0\.50|\$9\.99/);
});
test('complete and incomplete PDF figures come unchanged from per-currency SQL rows', () => {
  const complete = postgresDocumentModel(fixtures.daily_complete);
  assert.equal(complete.totals.find(t => /Estimated operating profit.*USD/.test(t.label)).value, '$2.00');
  const incomplete = postgresDocumentModel(fixtures.daily);
  assert.equal(incomplete.totals.find(t => /Estimated operating profit.*USD/.test(t.label)).value, 'Profit incomplete');
  assert.equal(incomplete.totals.find(t => /Gross profit.*USD/.test(t.label)).value, 'Profit incomplete');
  assert.equal(incomplete.totals.find(t => /Contribution from known costs.*USD/.test(t.label)).value, '$2.00');
  assert.match(incomplete.notes.join(' '), /1 sale lines without cost/);
  assert.ok(incomplete.totals.some(t => /KHR/.test(t.label) && t.value === '0 ៛'));
});
test('cash receipt uses saved tender/change currencies rather than the current shop rate', () => {
  const data = structuredClone(fixtures.invoice);
  Object.assign(data.sale, { payment_method: 'cash', paid_minor: 15000, currency_paid: 'KHR', change_minor: 10, change_currency: 'USD' });
  const model = postgresDocumentModel(data);
  assert.equal(model.totals.find(t => t.label === 'Cash received').value, '15,000 ៛');
  assert.equal(model.totals.find(t => t.label === 'Change').value, '$0.10');
});
test('upstream transport and error text cannot leak bearer credentials', async () => {
  for (const fetchImpl of [async () => { throw new Error('secret-token in URL'); }, async () => new Response('secret-token', { status: 500 })]) {
    const service = createPostgresDocuments({ url: 'https://isolated.supabase.test', anonKey: 'test-anon', fetchImpl });
    await assert.rejects(service('secret-token', 'daily', { shopId: SHOP }), e => e.status === 503 && !e.message.includes('secret-token'));
  }
});
test('unexpected shop/sale payloads fail closed and requests forbid client financial data', async () => {
  const service = createPostgresDocuments({ url: 'https://isolated.supabase.test', anonKey: 'test-anon', fetchImpl: async () => Response.json({ ...fixtures.invoice, shop: { shop_id: 'foreign' } }) });
  await assert.rejects(service('token','invoice',{shopId:SHOP,saleId:SALE}), e => e.status === 503);
  await assert.rejects(service('token','daily',{shopId:SHOP,summary:[]}), e => e.status === 400);
  await assert.rejects(service('token','daily',{shopId:SHOP,nativeDownload:'yes'}), e => e.status === 400);
});
test('native download requires prior owner authorization and creates no legacy session', async () => {
  const h = await documentHarness(fixtures);
  try {
    const response = await fetch(`${h.base}/api/documents/invoice`, { method:'POST', headers:{authorization:`Bearer ${await h.token()}`,'content-type':'application/json'}, body:JSON.stringify({shopId:SHOP,saleId:SALE,nativeDownload:true}) });
    assert.equal(response.status,200); const download=await response.json();
    assert.match(download.url,/^https:\/\/kamrai.example\/api\/documents\/download\/[A-Za-z0-9_-]{43}\.pdf$/);
    const pdf=await fetch(h.base+new URL(download.url).pathname); assert.equal(pdf.status,200); await pdf.arrayBuffer();
    // Telegram's downloadFile on web.telegram.org fetches the file cross-origin.
    assert.equal(pdf.headers.get('access-control-allow-origin'),'https://web.telegram.org');
    assert.match(pdf.headers.get('content-disposition'),/^attachment; filename="kamrai-invoice\.pdf"$/);
    assert.equal(h.store.db.prepare('select count(*) n from sessions').get().n,0);
    assert.equal(h.calls[0].headers.apikey,'test-anon-key'); assert.match(h.calls[0].headers.authorization,/^Bearer /);
  } finally { await h.close(); }
});

test('weekly report: 7-day title and range, delivery to the signed-in owner only, caption from SQL figures', () => {
  const data = { ...structuredClone(fixtures.daily_complete), kind: 'weekly', from: '2026-12-08', date: '2026-12-14', recipient_telegram_id: 1001 };
  const model = postgresDocumentModel(data);
  assert.equal(model.title, 'Weekly sales report');
  assert.equal(model.date, '2026-12-08 – 2026-12-14');
  assert.equal(model.delivery.recipient, 1001);
  assert.match(model.delivery.caption, /Weekly sales report[\s\S]*Estimated operating profit · USD: \$2\.00/);
  assert.equal(postgresDocumentModel({ ...data, recipient_telegram_id: 'x' }).delivery.recipient, null);
});

test('send-to-Telegram route: renders from owner_document with the owner session and sends to the SQL recipient only', async () => {
  const { once } = await import('node:events');
  const { createApp } = await import('./index.mjs');
  const { createStore } = await import('./store.mjs');
  const { mkdtempSync, rmSync } = await import('node:fs'); const { join } = await import('node:path'); const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'kamrai-send-'));
  const store = createStore(join(dir, 'k.sqlite'));
  const calls = [], sent = [];
  const postgresDocuments = async (credential, kind, input) => { calls.push({ credential, kind, input });
    if (!['daily', 'weekly'].includes(kind)) throw Object.assign(new Error('document_not_found'), { status: 404 });
    return postgresDocumentModel({ ...structuredClone(fixtures.daily_complete), kind, from: '2026-12-08', date: '2026-12-14', recipient_telegram_id: 1001 }); };
  const botApi = async (method, params) => { sent.push({ method, params }); return {}; };
  const bot = { status: () => ({ ready: true }), start() {}, stop: async () => {} };
  const server = createApp({ store, bot, miniAppOnly: true, postgresDocuments, botApi });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const post = (path, body, token = 'owner-jwt') => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const res = await post('/api/documents/weekly/telegram', { shopId: SHOP, date: '2026-12-14' });
    assert.equal(res.status, 200);
    assert.equal(calls.at(-1).credential, 'owner-jwt'); assert.equal(calls.at(-1).kind, 'weekly');
    assert.equal(sent.length, 1); assert.equal(sent[0].method, 'sendDocument'); assert.equal(sent[0].params.chat_id, 1001);
    assert.ok(sent[0].params.document.bytes.length > 1000); assert.match(sent[0].params.caption, /Weekly sales report/);
    assert.equal((await post('/api/documents/monthly/telegram', { shopId: SHOP })).status, 404);
  } finally { server.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('the document service never takes a chat id or other extra field from the client', async () => {
  const service = createPostgresDocuments({ url: 'https://isolated.supabase.test', anonKey: 'test-anon', fetchImpl: async () => { throw new Error('not called'); } });
  await assert.rejects(service('owner-jwt', 'weekly', { shopId: SHOP, chatId: 999 }), e => e.status === 400);
  await assert.rejects(service('owner-jwt', 'monthly', { shopId: SHOP }), e => e.status === 404);
});
