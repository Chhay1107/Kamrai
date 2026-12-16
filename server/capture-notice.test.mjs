import test from 'node:test';
import assert from 'node:assert/strict';
import { createCaptureNotice } from './capture-notice.mjs';
import { savedText } from './capture-bot.mjs';
import { createApp } from './index.mjs';
import { createStore } from './store.mjs';
import { createBot } from './telegram.mjs';

const ID = '22222222-2222-4222-8222-222222222222';
const RESULT = { saved: 4, sales: 3, expenses: 1, totals: { USD: { sales_minor: 1700, expenses_minor: 250 }, KHR: { sales_minor: 5000, expenses_minor: 0 } } };

test('the saved message lists counts and totals per currency, in the shop language', () => {
  assert.equal(savedText(RESULT, 'en'), 'Saved 4 entries from your notebook page:\n• 3 sales: $17.00 + 5,000 ៛\n• 1 expense: $2.50\n\nThey are recorded on the dates written in your notebook.');
  assert.match(savedText(RESULT, 'km'), /^បានរក្សាទុក 4 កំណត់ត្រា/);
  assert.doesNotMatch(savedText({ saved: 1, sales: 1, expenses: 0, totals: { USD: { sales_minor: 100, expenses_minor: 0 } } }, 'en'), /expense/);
});

test('capture_notice is called with the owner session and fixed error codes come back', async () => {
  const calls = [];
  const reply = (status, body) => async (url, init) => { calls.push([String(url), init]); return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }); };
  let notice = createCaptureNotice({ url: 'https://x.supabase.co', anonKey: 'anon', fetchImpl: reply(200, { already: false, recipient_telegram_id: 1001, language: 'en', import_id: ID, result: RESULT }) });
  const data = await notice('owner-jwt', ID);
  assert.equal(data.recipient_telegram_id, 1001);
  assert.equal(calls[0][0], 'https://x.supabase.co/rest/v1/rpc/capture_notice');
  assert.equal(calls[0][1].headers.authorization, 'Bearer owner-jwt');
  assert.equal(calls[0][1].headers.apikey, 'anon');
  assert.deepEqual(JSON.parse(calls[0][1].body), { p_import_id: ID });

  const cases = [[401, '', 401, 'not_authenticated'], [400, '{"message":"not_the_owner"}', 403, 'not_the_owner'],
    [400, '{"message":"import_not_saved"}', 409, 'import_not_saved'], [500, '{"message":"secret SQL detail"}', 503, 'capture_service_unavailable']];
  for (const [status, body, expected, message] of cases) {
    notice = createCaptureNotice({ url: 'https://x.supabase.co', anonKey: 'anon', fetchImpl: reply(status, body) });
    await assert.rejects(notice('jwt', ID), e => e.status === expected && e.message === message);
  }
  notice = createCaptureNotice({ url: 'https://x.supabase.co', anonKey: 'anon', fetchImpl: reply(200, { already: false, recipient_telegram_id: null, import_id: ID, result: RESULT }) });
  await assert.rejects(notice('jwt', ID), e => e.status === 503, 'no chat id -> refuse');
  await assert.rejects(notice(undefined, ID), e => e.status === 401);
  assert.equal(createCaptureNotice({ url: '', anonKey: '' }), null);
  assert.throws(() => createCaptureNotice({ url: 'http://evil.example', anonKey: 'a' }), /HTTPS/);
});

async function serve(t, captureNotice, botApi, bot = null) {
  const store = createStore(':memory:');
  bot ??= createBot({ store, api: null });
  const server = createApp({ store, bot, captureNotice, botApi, publicAppUrl: 'https://app.test' });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); store.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, headers = { authorization: 'Bearer owner-jwt' }) => fetch(`${base}${path}`, { method: 'POST', headers, body: '{}' });
}

test('POST /api/capture/:id/notify sends the saved message once to the chat SQL returns', async t => {
  const sent = [], seen = [];
  let already = false;
  const post = await serve(t, async (credential, id) => {
    seen.push([credential, id]);
    if (already) return { already: true };
    already = true;
    return { already: false, recipient_telegram_id: 1001, language: 'km', import_id: id, result: RESULT };
  }, async (method, params) => { sent.push([method, params]); return { message_id: 1 }; });

  let res = await post(`/api/capture/${ID}/notify`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sent: true });
  assert.deepEqual(seen, [['owner-jwt', ID]]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'sendMessage');
  assert.equal(sent[0][1].chat_id, 1001);
  assert.match(sent[0][1].text, /^បានរក្សាទុក 4/);
  assert.deepEqual(sent[0][1].reply_markup.inline_keyboard[0][0], { text: 'បើក កម្រៃ', web_app: { url: 'https://app.test/?go=home' } });

  res = await post(`/api/capture/${ID}/notify`);
  assert.deepEqual(await res.json(), { sent: false, already: true });
  assert.equal(sent.length, 1, 'never twice');

  assert.equal((await post('/api/capture/not-a-uuid/notify')).status, 401, 'not a capture path: normal sign-in rules apply');
  assert.equal(sent.length, 1);
});

test('notify errors: SQL refusal, Telegram failure, no bot', async t => {
  const refuse = await serve(t, async () => { throw Object.assign(new Error('not_the_owner'), { status: 403 }); }, async () => ({}));
  const r1 = await refuse(`/api/capture/${ID}/notify`);
  assert.equal(r1.status, 403);
  assert.equal((await r1.json()).error, 'not_the_owner');

  const telegramDown = await serve(t, async (c, id) => ({ already: false, recipient_telegram_id: 1, language: 'en', import_id: id, result: RESULT }),
    async () => { throw new Error('https://api.telegram.org/botSECRET/sendMessage'); });
  const r2 = await telegramDown(`/api/capture/${ID}/notify`);
  assert.equal(r2.status, 502);
  assert.doesNotMatch(await r2.text(), /SECRET/);

  const noBot = await serve(t, async () => ({ already: true }), null);
  assert.equal((await noBot(`/api/capture/${ID}/notify`)).status, 503);
});

test('with the bot menu, the saved message adds today\'s refreshed figures and a Main Menu button', async t => {
  const sent = [];
  const botApi = async (method, params) => { sent.push([method, params]); return { message_id: 1 }; };
  const menuStore = { menu: async (id, view) => ({ account: true, language: 'km', shop: { name: 'S', currency: 'USD' },
    summary: { sales_count: 5, sales_minor: 1200, profit_minor: 300 }, _seen: [id, view] }), setLanguage: async () => 'km' };
  const bot = createBot({ store: { forChat: () => [] }, api: botApi, cloud: true, publicAppUrl: 'https://app.test', menuStore });
  const post = await serve(t, async (credential, id) => ({ already: false, recipient_telegram_id: 1001, language: 'km', import_id: id, result: RESULT }),
    botApi, bot);
  const res = await post(`/api/capture/${ID}/notify`);
  assert.equal(res.status, 200);
  assert.match(sent[0][1].text, /\n\nថ្ងៃនេះ: លក់ 5 ដង · \$12\.00 · ចំណេញ \$3\.00$/);
  assert.deepEqual(sent[0][1].reply_markup.inline_keyboard[0].map(b => b.callback_data ?? b.web_app.url), ['menu:home', 'https://app.test/?go=home']);
});
