import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient, ApiError, errorKey, supabaseConfig } from './api.ts';
import { createEventLog } from './events.ts';

const cfg = { url: 'https://p.supabase.co', anonKey: 'anon' };

function fake(opts: { auth?: any; rpc?: (fn: string, args: any) => any; authStatus?: number; failNetwork?: boolean } = {}) {
  const calls: { url: string; body: any; headers: any }[] = [];
  let logins = 0;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    if (opts.failNetwork) throw new TypeError('fetch failed');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body, headers: init?.headers });
    if (url.endsWith('/functions/v1/telegram-auth')) {
      logins++;
      if (opts.authStatus) return new Response('x', { status: opts.authStatus });
      return Response.json(opts.auth ?? { access_token: `tok${logins}`, expires_in: 3600, consented: true, is_new: false, user: { language: 'km' } });
    }
    const fn = url.split('/rpc/')[1];
    const out = opts.rpc?.(fn, body);
    if (out instanceof Response) return out;
    return Response.json(out ?? null);
  };
  return { fetchImpl, calls, logins: () => logins };
}

test('login of an unknown user: consent_required, no token kept, no rpc possible yet', async () => {
  const f = fake({ auth: { consent_required: true, language: 'km' } });
  const c = createClient(cfg, 'INIT', f.fetchImpl);
  assert.deepEqual(await c.login(), { kind: 'consent_required', language: 'km' });
  assert.deepEqual(f.calls[0].body, { initData: 'INIT', action: 'login' });
});

test('consent -> session; later calls carry the bearer token and never a user id', async () => {
  const f = fake({ rpc: (fn) => (fn === 'create_shop' ? 'shop-1' : null) });
  const c = createClient(cfg, 'INIT', f.fetchImpl);
  const r = await c.consent();
  assert.equal(r.kind, 'session');
  assert.deepEqual(f.calls[0].body, { initData: 'INIT', action: 'consent' });
  assert.equal(await c.createShop('Mart', 'general', 'USD', 'km'), 'shop-1');
  const call = f.calls.at(-1)!;
  assert.equal(call.headers.Authorization, 'Bearer tok1');
  assert.deepEqual(call.body, { p_name: 'Mart', p_type: 'general', p_currency: 'USD', p_language: 'km' });
  assert.ok(!JSON.stringify(call.body).includes('user'), 'no user id sent');
  assert.equal(f.logins(), 1, 'token reused');
});

test('decline sends only the decline action', async () => {
  const f = fake();
  await createClient(cfg, 'INIT', f.fetchImpl).decline();
  assert.deepEqual(f.calls.map((c) => c.body), [{ initData: 'INIT', action: 'decline' }]);
});

test('items go out as integer minor units with client ids', async () => {
  const f = fake({ rpc: () => 3 });
  const c = createClient(cfg, 'I', f.fetchImpl);
  await c.saveItems('s1', [{ id: 'i1', name: 'Tea', priceMinor: 150 }]);
  assert.deepEqual(f.calls.at(-1)!.body, { p_shop_id: 's1', p_items: [{ id: 'i1', name: 'Tea', price_minor: 150, cost_minor: null }] },
    'no cost entered = unknown (null), never 0');
  await c.saveItems('s1', [{ id: 'i2', name: 'Water', priceMinor: 1000, costMinor: 600, stockQty: 24 }]);
  assert.deepEqual(f.calls.at(-1)!.body.p_items, [{ id: 'i2', name: 'Water', price_minor: 1000, cost_minor: 600, stock_qty: 24 }]);
});

test('practice sale: payment "other", marked practice, catalogue lines only', async () => {
  const f = fake();
  await createClient(cfg, 'I', f.fetchImpl).practiceSale('sale-1', 's1', 'USD', [{ itemId: 'i1', qty: 2 }]);
  const b = f.calls.at(-1)!.body;
  assert.equal(b.p_payment_method, 'other'); assert.equal(b.p_note, 'practice'); assert.equal(b.p_id, 'sale-1');
  assert.deepEqual(b.p_lines, [{ item_id: 'i1', qty: 2 }]);
});

test('a 401 from the API triggers one fresh sign-in and a retry', async () => {
  let first = true;
  const f = fake({ rpc: () => { if (first) { first = false; return new Response('{"message":"JWT expired"}', { status: 401 }); } return 'ok'; } });
  const c = createClient(cfg, 'I', f.fetchImpl);
  assert.equal(await c.getProgress() as unknown, 'ok');
  assert.equal(f.logins(), 2);
});

test('server errors become short codes; network failures are flagged', async () => {
  const f = fake({ rpc: () => new Response('{"message":"min_3_items","code":"22023"}', { status: 400 }) });
  const c = createClient(cfg, 'I', f.fetchImpl);
  await assert.rejects(c.saveItems('s', []), (e: ApiError) => e.code === 'min_3_items' && !e.network);
  const down = createClient(cfg, 'I', fake({ failNetwork: true }).fetchImpl);
  await assert.rejects(down.getProgress(), (e: ApiError) => e.network && errorKey(e) === 'errorNetwork');
  assert.equal(errorKey(new ApiError('invite_invalid')), 'errorInviteInvalid');
  assert.equal(errorKey(new ApiError('anything')), 'errorGeneric');
  await assert.rejects(createClient(cfg, 'I', fake({ authStatus: 401 }).fetchImpl).login(), (e: ApiError) => e.code === 'auth_failed');
});

test('supabaseConfig needs both vars', () => {
  assert.equal(supabaseConfig({}), null);
  assert.deepEqual(supabaseConfig({ VITE_SUPABASE_URL: 'https://a.co/', VITE_SUPABASE_ANON_KEY: 'k' }), { url: 'https://a.co', anonKey: 'k' });
});

test('event log: waits before consent, flushes after, keeps a failed batch for retry', async () => {
  const log = createEventLog();
  log.log('onboarding_started'); log.log('screen_shown', { step: 'welcome' });
  assert.equal(log.size(), 2, 'held in memory, nothing sent yet');
  const sent: any[] = [];
  let fail = true;
  await log.attach(async (batch) => { if (fail) throw new Error('offline'); sent.push(...batch); });
  assert.equal(log.size(), 2, 'failed send keeps the events');
  fail = false;
  log.log('consented');
  await log.flush();
  assert.deepEqual(sent.map((e) => e.name), ['onboarding_started', 'screen_shown', 'consented']);
  assert.equal(log.size(), 0);
  assert.deepEqual(sent[1].props, { step: 'welcome' });
});

test('accessToken: reuses the in-memory session, signs in when missing, null before consent', async () => {
  const f = fake();
  const c = createClient(cfg, 'INIT', f.fetchImpl);
  assert.equal(await c.accessToken(), 'tok1');
  assert.equal(await c.accessToken(), 'tok1', 'no second sign-in while the token is fresh');
  assert.equal(f.logins(), 1);
  const g = fake({ auth: { consent_required: true, language: 'en' } });
  assert.equal(await createClient(cfg, 'INIT', g.fetchImpl).accessToken(), null);
});
