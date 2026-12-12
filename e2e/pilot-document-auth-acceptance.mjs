// Actual SQL payloads -> actual hosted HTTP route -> existing PDF renderer.
// PostgREST transport/signature verification are isolated simulations; no live sends.
import assert from 'node:assert/strict';
import { documentHarness, sqlFixtures, SHOP, SALE } from './postgres-document-harness.mjs';
const harness = await documentHarness(sqlFixtures());
try {
  const owner = await harness.token();
  const request = (kind, token, input = {}) => fetch(`${harness.base}/api/documents/${kind}`, {
    method: 'POST', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
    body: JSON.stringify({ shopId: SHOP, ...(kind === 'invoice' ? { saleId: SALE } : {}), ...input }),
  });
  for (const kind of ['invoice','daily']) {
    const response = await request(kind, owner);
    assert.equal(response.status, 200, `${kind} authorized`);
    assert.match(response.headers.get('content-type'), /application\/pdf/);
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0,5).toString(), '%PDF-');
    console.log(`PASS ${kind}: authorized PDF 200`);
  }
  for (const [name, token, input, expected] of [
    ['missing token', null, {}, 401], ['forged token', `${owner}tampered`, {}, 401],
    ['expired token', await harness.token({ exp: 1 }), {}, 401],
    ['wrong role', await harness.token({ role: 'service_role' }), {}, 401],
    ['other owner', await harness.token({ sub: '00000000-0000-0000-0000-0000000000b1' }), {}, 403],
    ['foreign shop', owner, { shopId: '00000000-0000-0000-0000-0000000000b2' }, 403],
    ['client snapshot injection', owner, { snapshot: { total: 1 } }, 400],
  ]) {
    const response = await request('daily', token, input);
    assert.equal(response.status, expected, name); await response.arrayBuffer();
    console.log(`PASS ${name}: rejected ${expected}`);
  }
  assert.equal(harness.store.db.prepare('select count(*) n from shop_states').get().n, 0, 'no legacy dual write');
  console.log('PASS no legacy business records created');
} finally { await harness.close(); }
