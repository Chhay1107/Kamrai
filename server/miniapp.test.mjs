import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateTelegramInitData } from './miniapp-auth.mjs';
import { newShopState, validateShopState } from './shop-state.mjs';
import { createStore } from './store.mjs';
import { createBot } from './telegram.mjs';
import { createApp } from './index.mjs';

const token = 'test-bot-secret';
const invite = 'private-pilot-invite';
const time = new Date('2026-12-10T04:00:00Z');
function signed(id, extras = {}, botToken = token) {
  const params = new URLSearchParams({ auth_date: String(Math.floor(time.getTime() / 1000)),
    user: JSON.stringify({ id, first_name: 'Merchant', username: `merchant${id}` }), ...extras });
  const check = [...params.entries()].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  params.set('hash', createHmac('sha256', secret).update(check).digest('hex'));
  return params.toString();
}
function stateFor(name) {
  const state = newShopState();
  state.shop.name = name; state.shop.onboardingComplete = true;
  state.products = [{ id: 'p1', name: 'Bottled water', nameKm: 'ទឹកសុទ្ធ', category: 'Drinks', cost: .25,
    price: .5, stock: 10, visual: 'water', createdAt: time.toISOString() }];
  state.sales = [{ id: `${name}-sale`, items: [{ productId: 'p1', name: 'Bottled water', unitPrice: .5, unitCost: .25, quantity: 2 }],
    subtotal: 1, discount: 0, total: 1, paymentMethod: 'cash', cashReceived: 5, changeGiven: 4, status: 'completed', createdAt: time.toISOString() }];
  state.expenses = [{ id: 'e1', amount: .1, date: '2026-12-10', category: 'packaging', note: 'Bags', createdAt: time.toISOString() }];
  state.shop.invoiceTemplate = { businessName: name, phone: '012 345 678', footer: 'សូមអរគុណ។', accent: 'ink', showSignature: true, language: 'km' };
  return state;
}

test('Telegram launch data requires a valid HMAC, fresh auth_date, unique keys, and a human user', () => {
  assert.equal(validateTelegramInitData(signed(123), token, time).id, '123');
  assert.equal(validateTelegramInitData(signed(123, { signature: 'telegram-signature' }), token, time).id, '123');
  for (const raw of [signed(123).replace('Merchant','Attacker'), signed(123, {}, 'wrong-token'),
    signed(123) + '&user={}', signed(123, { auth_date: '1' }),
    signed(123, { auth_date: String(time.getTime()/1000 + 1000) }),
    signed(123, { user: JSON.stringify({ id: 123, is_bot: true }) }),
    signed(123, { user: JSON.stringify({ id: '123' }) }), '']) {
    assert.throws(() => validateTelegramInitData(raw, token, time), { status: 401 });
  }
});

test('full shop validation retains customization, product links, expense notes, and payment details', () => {
  const state = validateShopState(stateFor('Owner A'));
  assert.equal(state.products[0].nameKm, 'ទឹកសុទ្ធ');
  assert.equal(state.sales[0].items[0].productId, 'p1');
  assert.equal(state.sales[0].cashReceived, 5);
  assert.equal(state.expenses[0].note, 'Bags');
  assert.equal(state.shop.invoiceTemplate.businessName, 'Owner A');
  assert.equal(state.telegram.connected, false);
  for (const change of [
    s => { s.products.push(s.products[0]); },
    s => { s.products[0].photoUrl = 'https://private.invalid/photo'; },
    s => { s.products[0].photoUrl = 'data:image/svg+xml;base64,PHN2Zz4='; },
    s => { s.shop.businessType = 'invalid'; },
    s => { s.expenses[0].category = 'invalid'; },
    s => { s.sales.push(s.sales[0]); },
  ]) {
    const bad = stateFor('Owner A'); change(bad);
    assert.throws(() => validateShopState(bad), { status: 400 });
  }
});

test('accounts persist across logins and restart, isolate owners, and reject stale writes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'kamrai-owners-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'shop.sqlite');
  let store = createStore(file);
  const user = id => ({ id, firstName: 'Merchant', username: `merchant${id}` });
  const a = store.login(user('123'), time);
  const b = store.login(user('456'), time);
  const aShop = store.authenticate(a.credential, time);
  const bShop = store.authenticate(b.credential, time);
  assert.notEqual(aShop.id, bShop.id);
  assert.deepEqual(a.state.products, []);
  assert.deepEqual(b.state.sales, []);
  const saved = store.saveState(aShop.id, validateShopState(stateFor('Owner A')), 0, time);
  assert.equal(saved.revision, 1);
  assert.throws(() => store.saveState(aShop.id, validateShopState(stateFor('Stale A')), 0, time), { status: 409 });
  assert.equal(store.getState(aShop.id).state.shop.name, 'Owner A');
  assert.equal(store.getState(bShop.id).state.shop.name, 'ហាងរបស់ខ្ញុំ');
  assert.equal(store.authenticate(a.credential, new Date(time.getTime() + 8*86400000)), null);
  store.close();
  store = createStore(file); t.after(() => store.close());
  const reopened = store.login(user('123'), time);
  assert.equal(reopened.state.shop.invoiceTemplate.businessName, 'Owner A');
  assert.equal(reopened.revision, 1);
  assert.equal(store.get(store.authenticate(reopened.credential, time).id).snapshot.includes('Owner A'), true);
});

test('hosted API blocks anonymous access, admits invited owners, and scopes state, PDFs, and feedback', async t => {
  const store = createStore(':memory:');
  const messages = [];
  const bot = createBot({ store, api: async (method, params) => {
    if (method === 'getMe') return { id: 99, username: 'KamraiTestBot' };
    messages.push({ method, params }); return { message_id: messages.length };
  } });
  await bot.initialize();
  const server = createApp({ store, bot, botToken: token, pilotInviteCode: invite, miniAppOnly: true,
    publicAppUrl: 'https://kamrai.example', now: () => time });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); store.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(path, method = 'GET', data, credential) {
    return fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(credential ? { Authorization: `Bearer ${credential}` } : {}) },
      body: data ? JSON.stringify(data) : undefined });
  }
  const login = async (id, code = invite) => request('/api/miniapp/login', 'POST', { initData: signed(id), inviteCode: code });
  assert.equal((await request('/api/health')).status, 200);
  assert.equal((await request('/api/telegram/register', 'POST')).status, 401);
  assert.equal((await request('/api/documents/daily', 'POST', { snapshot: stateFor('Unknown') })).status, 401);
  assert.equal((await request('/api/miniapp/state')).status, 401);
  const denied = await login(123, 'wrong-invite');
  assert.equal(denied.status, 403); assert.equal((await denied.json()).code, 'invite_required');
  const a = await (await login(123)).json();
  const b = await (await login(456)).json();
  assert.equal(a.owner.id, '123'); assert.equal(a.state.shop.language, 'km');
  assert.equal((await login(123, '')).status, 200); // Existing owners can return without an invitation.
  assert.equal((await request('/api/miniapp/state', 'PUT', { state: stateFor('Owner A'), revision: 0 }, a.credential)).status, 200);
  assert.equal((await request('/api/miniapp/state', 'PUT', { state: stateFor('Stale'), revision: 0 }, a.credential)).status, 409);
  assert.equal((await (await request('/api/miniapp/state', 'GET', undefined, b.credential)).json()).state.sales.length, 0);
  assert.equal((await request('/api/telegram/sync', 'PUT', stateFor('Stale'), a.credential)).status, 409);
  const ownPdf = await request('/api/documents/invoice', 'POST', { saleId: 'Owner A-sale' }, a.credential);
  assert.equal(ownPdf.status, 200); assert.equal(ownPdf.headers.get('content-type'), 'application/pdf');
  assert.equal((await request('/api/documents/invoice', 'POST', { saleId: 'Owner A-sale' }, b.credential)).status, 400);
  const native = await (await request('/api/documents/weekly', 'POST', { nativeDownload: true }, a.credential)).json();
  assert.match(native.url, /^https:\/\/kamrai.example\/api\/documents\/download\/[A-Za-z0-9_-]{43}\.pdf$/);
  const downloaded = await fetch(base + new URL(native.url).pathname);
  assert.equal(downloaded.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await downloaded.arrayBuffer()).subarray(0,5).toString(), '%PDF-');
  assert.equal((await fetch(base + '/api/documents/download/not-a-token.pdf')).status, 404);
  assert.equal((await request('/api/miniapp/feedback', 'POST', { message: 'Invoice is easy to find.' }, a.credential)).status, 201);
  assert.equal(store.db.prepare('SELECT shop_id FROM feedback').get().shop_id, store.authenticate(a.credential, time).id);
  assert.equal((await request('/api/telegram/connect', 'POST', { chat_id: 456 }, a.credential)).status, 200);
  assert.equal(messages.at(-1).params.chat_id, '123');
  assert.equal(store.get(store.authenticate(a.credential, time).id).chat_id, '123');
});
