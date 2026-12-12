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
    assert.equal(h.store.db.prepare('select count(*) n from sessions').get().n,0);
    assert.equal(h.calls[0].headers.apikey,'test-anon-key'); assert.match(h.calls[0].headers.authorization,/^Bearer /);
  } finally { await h.close(); }
});
