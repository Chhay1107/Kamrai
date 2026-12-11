// Run: node --test supabase/functions/   (Node >= 22.18 strips TypeScript types natively)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyInitData } from '../_shared/telegram.ts';
import { handleTelegramAuth } from './handler.ts';

const BOT_TOKEN = '123456:TEST-bot-token-not-real';
const NOW = 1_800_000_000_000; // ms
const nowSec = NOW / 1000;

/** Signs initData exactly like Telegram does, independently of the code under test (node:crypto). */
function signedInitData(fields: Record<string, string>, token = BOT_TOKEN): string {
  const check = Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}
const user = { id: 424242, first_name: 'Sokha', username: 'sokha', language_code: 'km' };
const fresh = () => ({ auth_date: String(nowSec - 30), query_id: 'AAH', user: JSON.stringify(user) });

test('valid signature is accepted and user parsed', async () => {
  const r = await verifyInitData(signedInitData(fresh()), BOT_TOKEN, { nowMs: NOW });
  assert.equal(r.ok, true);
  if (r.ok) { assert.equal(r.user.id, 424242); assert.equal(r.user.language_code, 'km'); }
});

test('invalid signature is rejected (tampered payload)', async () => {
  const good = new URLSearchParams(signedInitData(fresh()));
  good.set('user', JSON.stringify({ ...user, id: 1 })); // attacker swaps the user id, keeps old hash
  const r = await verifyInitData(good.toString(), BOT_TOKEN, { nowMs: NOW });
  assert.deepEqual(r, { ok: false, reason: 'bad_signature' });
});

test('signature made with another bot token is rejected', async () => {
  const r = await verifyInitData(signedInitData(fresh(), '999:OTHER'), BOT_TOKEN, { nowMs: NOW });
  assert.equal(r.ok, false);
});

test('garbage / missing / non-hex hash is rejected', async () => {
  assert.equal((await verifyInitData('', BOT_TOKEN, { nowMs: NOW })).ok, false);
  assert.equal((await verifyInitData('user=%7B%7D&auth_date=1', BOT_TOKEN, { nowMs: NOW })).ok, false);
  assert.equal((await verifyInitData('hash=zzzz&auth_date=1', BOT_TOKEN, { nowMs: NOW })).ok, false);
  assert.equal((await verifyInitData('hash=00&auth_date=1', BOT_TOKEN, { nowMs: NOW })).ok, false);
});

test('stale auth_date is rejected even with a valid signature', async () => {
  const old = { ...fresh(), auth_date: String(nowSec - 25 * 3600) };
  assert.deepEqual(await verifyInitData(signedInitData(old), BOT_TOKEN, { nowMs: NOW }), { ok: false, reason: 'expired' });
  // ...but accepted when inside the window
  const ok = { ...fresh(), auth_date: String(nowSec - 23 * 3600) };
  assert.equal((await verifyInitData(signedInitData(ok), BOT_TOKEN, { nowMs: NOW })).ok, true);
});

test('auth_date far in the future is rejected', async () => {
  const f = { ...fresh(), auth_date: String(nowSec + 3600) };
  assert.deepEqual(await verifyInitData(signedInitData(f), BOT_TOKEN, { nowMs: NOW }), { ok: false, reason: 'from_future' });
});

// ---------------------------------------------------------------- handler (fake Supabase)
const env = {
  TELEGRAM_BOT_TOKEN: BOT_TOKEN, JWT_SECRET: 'unit-test-jwt-secret', SUPABASE_URL: 'http://sb.test',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
};

function fakeSupabase(existingUserId: string | null) {
  const calls: { url: string; body: any }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body });
    assert.equal((init?.headers as any).Authorization, 'Bearer service-key');
    if (url.endsWith('/rpc/find_app_user')) return Response.json(existingUserId);
    if (url.endsWith('/auth/v1/admin/users')) return Response.json({ id: 'new-auth-user-id' });
    if (url.endsWith('/rpc/telegram_login')) {
      return Response.json({ user_id: body.p_user_id, is_new: false, language: 'km', consented: true, shop_ids: ['s1'] });
    }
    if (url.endsWith('/rpc/complete_consent')) {
      return Response.json({ user_id: body.p_user_id, is_new: existingUserId === null, language: 'km', consented: true, shop_ids: [] });
    }
    if (url.endsWith('/rpc/log_anonymous_event')) return Response.json(null);
    return new Response('unexpected ' + url, { status: 500 });
  };
  return { fetchImpl, calls };
}
const post = (initData: unknown, action?: string) => new Request('http://fn.test/telegram-auth', { method: 'POST', body: JSON.stringify({ initData, ...(action ? { action } : {}) }) });

function decodeJwt(t: string) {
  const [h, p, s] = t.split('.');
  return { header: JSON.parse(Buffer.from(h, 'base64url').toString()), payload: JSON.parse(Buffer.from(p, 'base64url').toString()), sig: s, signed: `${h}.${p}` };
}

test('handler: NEW user who has not agreed: nothing is created and no token is issued', async () => {
  const sb = fakeSupabase(null);
  const res = await handleTelegramAuth(post(signedInitData(fresh())), env, sb.fetchImpl, NOW);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { consent_required: true, language: 'km' });
  assert.deepEqual(sb.calls.map((c) => c.url.split('/').pop()), ['find_app_user'], 'only a lookup happened');
});

test('handler: after Agree the account is created and a verifiable JWT returned', async () => {
  const sb = fakeSupabase(null);
  const res = await handleTelegramAuth(post(signedInitData(fresh()), 'consent'), env, sb.fetchImpl, NOW);
  assert.equal(res.status, 200);
  const out = await res.json() as any;
  assert.equal(out.is_new, true);
  assert.equal(out.consented, true);
  assert.equal(out.user.id, 'new-auth-user-id');
  assert.ok(sb.calls.some((c) => c.url.endsWith('/auth/v1/admin/users')), 'auth user created');
  assert.equal(sb.calls.find((c) => c.url.endsWith('/rpc/complete_consent'))!.body.p_telegram_id, 424242);
  assert.ok(!sb.calls.some((c) => c.url.endsWith('/rpc/telegram_login')), 'consent does not go through plain login');

  const jwt = decodeJwt(out.access_token);
  assert.equal(jwt.header.alg, 'HS256');
  assert.equal(jwt.payload.sub, 'new-auth-user-id');
  assert.equal(jwt.payload.role, 'authenticated');
  assert.equal(jwt.payload.aud, 'authenticated');
  assert.equal(jwt.payload.exp - jwt.payload.iat, 3600);
  const expected = createHmac('sha256', env.JWT_SECRET).update(jwt.signed).digest('base64url');
  assert.equal(jwt.sig, expected, 'JWT signature verifies with the project secret');
});

test('handler: Not now records one anonymous event and creates nothing', async () => {
  const sb = fakeSupabase(null);
  const res = await handleTelegramAuth(post(signedInitData(fresh()), 'decline'), env, sb.fetchImpl, NOW);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual(sb.calls.map((c) => c.url.split('/').pop()), ['log_anonymous_event']);
  assert.deepEqual(sb.calls[0].body, { p_name: 'consent_declined' }, 'no telegram id or name is sent');
});

test('handler: Agree twice (retry) and unknown actions', async () => {
  const sb = fakeSupabase('existing-user-id');
  const out = await (await handleTelegramAuth(post(signedInitData(fresh()), 'consent'), env, sb.fetchImpl, NOW)).json() as any;
  assert.equal(out.user.id, 'existing-user-id');
  assert.ok(!sb.calls.some((c) => c.url.endsWith('/auth/v1/admin/users')), 'no second auth user');
  assert.equal((await handleTelegramAuth(post(signedInitData(fresh()), 'drop'), env, sb.fetchImpl, NOW)).status, 400);
});

test('handler: existing user is found, no auth user is created', async () => {
  const sb = fakeSupabase('existing-user-id');
  const res = await handleTelegramAuth(post(signedInitData(fresh())), env, sb.fetchImpl, NOW);
  const out = await res.json() as any;
  assert.equal(res.status, 200);
  assert.equal(out.user.id, 'existing-user-id');
  assert.equal(out.is_new, false);
  assert.equal(out.consented, true);
  assert.ok(!sb.calls.some((c) => c.url.endsWith('/auth/v1/admin/users')));
});

test('handler: invalid signature -> 401 and the database is never touched', async () => {
  const sb = fakeSupabase(null);
  const bad = new URLSearchParams(signedInitData(fresh()));
  bad.set('auth_date', String(nowSec - 1));
  const res = await handleTelegramAuth(post(bad.toString()), env, sb.fetchImpl, NOW);
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as any).reason, 'bad_signature');
  assert.equal(sb.calls.length, 0);
});

test('handler: stale initData -> 401 expired', async () => {
  const sb = fakeSupabase(null);
  const old = { ...fresh(), auth_date: String(nowSec - 48 * 3600) };
  const res = await handleTelegramAuth(post(signedInitData(old)), env, sb.fetchImpl, NOW);
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as any).reason, 'expired');
  assert.equal(sb.calls.length, 0);
});

test('handler: bad input and wrong method', async () => {
  const sb = fakeSupabase(null);
  assert.equal((await handleTelegramAuth(new Request('http://x/', { method: 'POST', body: 'nope' }), env, sb.fetchImpl, NOW)).status, 400);
  assert.equal((await handleTelegramAuth(post(123), env, sb.fetchImpl, NOW)).status, 400);
  assert.equal((await handleTelegramAuth(new Request('http://x/', { method: 'GET' }), env, sb.fetchImpl, NOW)).status, 405);
  assert.equal((await handleTelegramAuth(new Request('http://x/', { method: 'OPTIONS' }), env, sb.fetchImpl, NOW)).status, 204);
  assert.equal((await handleTelegramAuth(post('x'), { ...env, TELEGRAM_BOT_TOKEN: '' }, sb.fetchImpl, NOW)).status, 500);
});

test('handler: backend failure does not leak details', async () => {
  const fetchImpl = async () => new Response('boom secret detail', { status: 500 });
  const res = await handleTelegramAuth(post(signedInitData(fresh())), env, fetchImpl, NOW);
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: 'login_failed' });
});
