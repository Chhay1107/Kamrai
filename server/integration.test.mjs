import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createStore } from './store.mjs';
import { createBot, telegramApi, TelegramError } from './telegram.mjs';
import { createApp } from './index.mjs';
import { snapshot } from './fixtures.mjs';

function fixture(path = ':memory:') {
  const store = createStore(path);
  const messages = [];
  let fail = false;
  let time = new Date('2026-12-10T12:59:00Z');
  const api = async (method, params) => {
    if (method === 'getMe') return { id: 42, username: 'KamraiTestBot' };
    if (method === 'getWebhookInfo') return { url: '' };
    if (method === 'sendMessage') {
      if (fail) { fail = false; throw new TelegramError(502); }
      messages.push(params);
      return { message_id: messages.length };
    }
    throw new Error(`Unexpected method: ${method}`);
  };
  const bot = createBot({ store, api, now: () => time });
  const credential = store.createShop().credential;
  const shop = store.authenticate(credential);
  store.sync(shop.id, snapshot(), time);
  return { store, bot, credential, shop, messages, setTime: next => { time = new Date(next); },
    failNext: () => { fail = true; }, now: () => time };
}

function startUpdate(token, chatId = 123) {
  return { update_id: 1, message: { chat: { id: chatId, type: 'private', username: 'merchant' }, text: `/start ${token}` } };
}

test('pair links are private, expiring, single-use, and scoped to one shop', async t => {
  const f = fixture(); t.after(() => f.store.close());
  const another = f.store.createShop();
  assert.equal(f.store.authenticate(another.credential).chat_id, null);
  assert.equal(f.store.authenticate('invalid'), null);
  assert.equal(f.store.authenticate(f.credential.slice(0, -1) + '!'), null);
  const expired = f.store.pair(f.shop.id, f.now());
  f.setTime('2026-12-10T13:10:00Z');
  assert.equal(f.store.claim(expired, { id: 123 }, f.now()), null);
  const token = f.store.pair(f.shop.id, f.now());
  assert.ok(token.length <= 64);
  const group = startUpdate(token); group.message.chat.type = 'group';
  await f.bot.handleUpdate(group);
  assert.equal(f.store.get(f.shop.id).chat_id, null);
  await f.bot.handleUpdate(startUpdate(token));
  assert.equal(f.store.get(f.shop.id).chat_id, '123');
  assert.equal(f.store.claim(token, { id: 456 }, f.now()), null);
  assert.equal(f.store.authenticate(another.credential).chat_id, null);
});

test('scheduled reports persist successful delivery and do not duplicate after restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'kamrai-test-'));
  const file = join(dir, 'shop.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const f = fixture(file);
  await f.bot.initialize();
  f.store.claim(f.store.pair(f.shop.id, f.now()), { id: 123 }, f.now());
  await f.bot.tick(); assert.equal(f.messages.length, 0);
  f.setTime('2026-12-10T13:00:00Z');
  await f.bot.tick(); await f.bot.tick();
  assert.equal(f.messages.length, 1);
  assert.match(f.messages[0].text, /Estimated net profit: \$7.00/);
  f.store.close();
  const reopened = createStore(file);
  t.after(() => reopened.close());
  const bot = createBot({ store: reopened, api: async method => {
    if (method === 'getMe') return { id: 42, username: 'KamraiTestBot' };
    throw new Error('A sent daily report must not be sent again');
  }, now: f.now });
  await bot.initialize(); await bot.tick();
  assert.equal(reopened.lastDelivery(f.shop.id).date, '2026-12-10');
});

test('failed delivery retries with backoff; paused and disconnected shops receive no daily report', async t => {
  const f = fixture(); t.after(() => f.store.close());
  await f.bot.initialize();
  f.store.claim(f.store.pair(f.shop.id, f.now()), { id: 123 }, f.now());
  f.setTime('2026-12-10T13:00:00Z'); f.failNext();
  await f.bot.tick();
  assert.equal(f.store.lastDelivery(f.shop.id), undefined);
  await f.bot.tick(); assert.equal(f.messages.length, 0);
  f.setTime('2026-12-10T13:03:00Z'); await f.bot.tick();
  assert.equal(f.messages.length, 1);
  const data = snapshot(); data.telegram.dailyReportEnabled = false;
  f.store.sync(f.shop.id, data, f.now());
  f.setTime('2026-12-11T13:03:00Z'); await f.bot.tick();
  assert.equal(f.messages.length, 1);
  data.telegram.dailyReportEnabled = true;
  f.store.sync(f.shop.id, data, f.now());
  await f.bot.handleUpdate({ message: { chat: { id: 123, type: 'private' }, text: '/stop' } });
  assert.equal(f.store.get(f.shop.id).chat_id, null);
  await f.bot.tick(); assert.equal(f.messages.length, 2); // Only the /stop acknowledgement was added.
});

test('/profit sends only the requesting chat’s shop data', async t => {
  const f = fixture(); t.after(() => f.store.close());
  f.store.claim(f.store.pair(f.shop.id, f.now()), { id: 123 }, f.now());
  await f.bot.handleUpdate({ message: { chat: { id: 999, type: 'private' }, text: '/profit' } });
  assert.doesNotMatch(f.messages[0].text, /Test shop/);
  await f.bot.handleUpdate({ message: { chat: { id: 123, type: 'private' }, text: '/profit' } });
  assert.match(f.messages[1].text, /Test shop/);
});

test('Telegram failures never disclose the bot token', async () => {
  const api = telegramApi('SECRET_TOKEN', async () => { throw new Error('https://api.telegram.org/botSECRET_TOKEN/getMe'); });
  await assert.rejects(api('getMe'), err => !String(err).includes('SECRET_TOKEN') && err.code === 'network');
});

test('HTTP API authenticates sync, links accounts, sends reports, and disconnects', async t => {
  const f = fixture(); await f.bot.initialize();
  const server = createApp({ store: f.store, bot: f.bot, now: f.now });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/telegram/`;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); f.store.close(); });
  const request = (path, method = 'GET', data, auth = true) => fetch(base + path, {
    method, headers: { ...(auth ? { Authorization: `Bearer ${f.credential}` } : {}), 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  assert.equal((await request('sync', 'PUT', snapshot(), false)).status, 401);
  assert.equal((await request('sync', 'PUT', snapshot())).status, 200);
  const link = await (await request('connect', 'POST')).json();
  assert.match(link.url, /^https:\/\/t.me\/KamraiTestBot\?start=/);
  await f.bot.handleUpdate(startUpdate(new URL(link.url).searchParams.get('start')));
  const status = await (await request('status')).json();
  assert.equal(status.connected, true);
  assert.equal(status.accountName, '@merchant');
  assert.equal(status.auth_hash, undefined);
  assert.equal((await request('connect', 'POST')).status, 409);
  assert.equal((await request('send', 'POST')).status, 200);
  assert.equal((await request('send', 'POST')).status, 429);
  assert.equal((await request('disconnect', 'POST')).status, 200);
  assert.equal((await (await request('status')).json()).connected, false);
  const evil = await fetch(base + 'register', { method: 'POST', headers: { Origin: 'https://untrusted.example' } });
  assert.equal(evil.status, 403);
});

test('unconfigured bot reports setup state and cannot create fake connections', async t => {
  const store = createStore(':memory:');
  const bot = createBot({ store, api: null });
  const server = createApp({ store, bot });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); store.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/telegram/`;
  assert.equal((await (await fetch(base + 'config')).json()).configured, false);
  assert.equal((await fetch(base + 'register', { method: 'POST' })).status, 503);
});

test('replacing a bot clears old chat bindings and update offsets', t => {
  const f = fixture(); t.after(() => f.store.close());
  f.store.bindBot(42);
  f.store.claim(f.store.pair(f.shop.id, f.now()), { id: 123 }, f.now());
  f.store.setOffset(1000);
  f.store.bindBot(42);
  assert.equal(f.store.offset(), 1000);
  assert.equal(f.store.get(f.shop.id).chat_id, '123');
  f.store.bindBot(99);
  assert.equal(f.store.offset(), 0);
  assert.equal(f.store.get(f.shop.id).chat_id, null);
});

test('cloud mode: report commands for a Supabase-only owner open the app instead of asking to connect', async t => {
  const store = createStore(':memory:'); t.after(() => store.close());
  const sent = [];
  const bot = createBot({ store, publicAppUrl: 'https://app.example.test/', cloud: true,
    api: async (method, params) => { sent.push({ method, params }); return { message_id: sent.length }; } });
  const expected = { '/profit': 'home', '/daily': 'reports', '/weekly': 'reports', '/invoice 12': 'sales', '/stop': 'telegram', '/help': 'home', 'hello': 'home' };
  for (const [text, go] of Object.entries(expected)) {
    sent.length = 0;
    await bot.handleUpdate({ message: { chat: { id: 4242, type: 'private' }, text } });
    assert.equal(sent.length, 1, text);
    const { text: reply, reply_markup } = sent[0].params;
    assert.doesNotMatch(reply, /ភ្ជាប់ហាង/, `${text} must not ask to connect a shop`);
    assert.doesNotMatch(reply, /បានផ្តាច់/, `${text} must not claim reports were stopped`);
    assert.equal(reply_markup.inline_keyboard[0][0].web_app.url, `https://app.example.test/?go=${go}`, text);
  }
});

test('cloud mode: a chat with a linked legacy shop keeps the legacy commands', async t => {
  const f = fixture(); t.after(() => f.store.close());
  const bot = createBot({ store: f.store, api: async (method, params) => { f.messages.push(params); return { message_id: 1 }; }, now: f.now, cloud: true, publicAppUrl: 'https://app.example.test' });
  f.store.claim(f.store.pair(f.shop.id, f.now()), { id: 123 }, f.now());
  await bot.handleUpdate({ message: { chat: { id: 123, type: 'private' }, text: '/profit' } });
  assert.match(f.messages.at(-1).text, /Test shop/);
  await bot.handleUpdate({ message: { chat: { id: 123, type: 'private' }, text: '/stop' } });
  assert.equal(f.store.get(f.shop.id).chat_id, null);
});

test('cloud mode: the command menu lists only commands that work for cloud owners', async t => {
  const store = createStore(':memory:'); t.after(() => store.close());
  const calls = [];
  const bot = createBot({ store, publicAppUrl: 'https://app.example.test', cloud: true, api: async (method, params) => {
    calls.push({ method, params });
    if (method === 'getMe') return { id: 1, username: 'CloudBot' };
    if (method === 'getWebhookInfo') return { url: '' };
    if (method === 'getUpdates') { void bot.stop(); return []; }
    return true;
  } });
  bot.start(); await bot.stop();
  const commands = calls.find(c => c.method === 'setMyCommands').params.commands.map(c => c.command);
  assert.deepEqual(commands, ['app', 'help']);
});
