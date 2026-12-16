import test from 'node:test';
import assert from 'node:assert/strict';
import { createCapture, summaryText, formatMinor } from './capture-bot.mjs';
import { CaptureError } from './capture-extract.mjs';
import { telegramPhotoDownloader } from './capture-store.mjs';
import { createStore } from './store.mjs';
import { createBot } from './telegram.mjs';

const SHOP = '11111111-1111-4111-8111-111111111111';
const IMPORT = '22222222-2222-4222-8222-222222222222';
const CTX = { user_id: 'u1', shop_id: SHOP, language: 'en', shop_name: 'Tea', base_currency: 'USD', business_date: '2026-12-16', items: [] };
const entry = (o = {}) => ({ id: 'e', type: 'sale', currency: 'USD', amount_minor: 200, needs_review: [], ...o });
const READY = { status: 'ready', model: 'claude-opus-5-5', usage: { input_tokens: 1 },
  extracted: { page: {}, entries: [entry(), entry({ amount_minor: 150, needs_review: ['qty'] }), entry({ type: 'expense', currency: 'KHR', amount_minor: 5000 })] } };

function harness({ ctx = CTX, begin = { import_id: IMPORT, status: 'processing', retry: false }, extract = async () => READY,
  finish = (a) => a.status, upload = async () => {}, download = async () => new Uint8Array([1, 2, 3]), appLink = go => `https://app.test/?go=${go}`,
  menuButton = null } = {}) {
  const sent = [], calls = [];
  const api = async (method, params) => { sent.push(params); return { message_id: sent.length }; };
  const store = {
    context: async id => { calls.push(['context', id]); return ctx; },
    begin: async a => { calls.push(['begin', a]); return begin; },
    uploadPhoto: async (path, bytes) => { calls.push(['upload', path, bytes.length]); return upload(path); },
    setPhoto: async (id, path) => { calls.push(['setPhoto', id, path]); },
    finish: async a => { calls.push(['finish', a]); return finish(a); },
  };
  const bytesSeen = [];
  const capture = createCapture({ api, store, appLink, menuButton,
    download: async id => { calls.push(['download', id]); const b = await download(id); bytesSeen.push(b); return b; },
    extract: async a => { calls.push(['extract', a]); return extract(a); } });
  return { capture, sent, calls, bytesSeen };
}
const photo = (o = {}) => ({ chat: { id: 7, type: 'private' }, from: { id: 1001, language_code: 'en' },
  photo: [{ file_id: 'small', file_unique_id: 's', width: 90, height: 90, file_size: 1000 }, { file_id: 'big', file_unique_id: 'b', width: 1280, height: 1280, file_size: 200000 }], ...o });
const names = calls => calls.map(c => c[0]);

test('a photo is read into a draft and answered with a summary and a Review button', async () => {
  const h = harness();
  const r = h.capture.handle(photo());
  assert.equal(r.handled, true);
  await r.job;
  assert.deepEqual(names(h.calls), ['context', 'download', 'begin', 'upload', 'setPhoto', 'extract', 'finish']);
  assert.equal(h.calls[1][1], 'big', 'largest size downloaded');
  const begin = h.calls[2][1];
  assert.deepEqual([begin.userId, begin.shopId, begin.fileUniqueId], ['u1', SHOP, 'b']);
  assert.equal(begin.sha256, '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81', 'sha256 of the photo bytes');
  assert.equal(h.calls[3][1], `${SHOP}/${IMPORT}.jpg`);
  assert.deepEqual([h.calls[5][1].businessDate, h.calls[5][1].baseCurrency], ['2026-12-16', 'USD']);
  assert.equal(h.calls[6][1].status, 'ready');
  assert.equal(h.calls[6][1].extracted, READY.extracted);
  assert.equal(h.sent.length, 2);
  assert.match(h.sent[0].text, /Reading your page/);
  const result = h.sent[1];
  assert.match(result.text, /I found 3 entries/);
  assert.match(result.text, /2 sales: \$3\.50/);
  assert.match(result.text, /1 expense: 5,000 ៛/);
  assert.match(result.text, /1 needs checking/);
  assert.match(result.text, /Nothing is saved until you review/);
  assert.deepEqual(result.reply_markup.inline_keyboard[0][0], { text: 'Review entries', web_app: { url: `https://app.test/?go=capture:${IMPORT}` } });
  assert.ok(h.bytesSeen[0].every(b => b === 0), 'photo bytes wiped after use');
});

test('Khmer shops get Khmer messages', async () => {
  const h = harness({ ctx: { ...CTX, language: 'km' } });
  await h.capture.handle(photo()).job;
  assert.match(h.sent[0].text, /កំពុងអានទំព័រ/);
  assert.match(h.sent[1].text, /ខ្ញុំបានរកឃើញ 3 កំណត់ត្រា/);
  assert.equal(h.sent[1].reply_markup.inline_keyboard[0][0].text, 'ពិនិត្យកំណត់ត្រា');
});

test('unknown users and shops not set up are sent to the Mini App; nothing is read', async () => {
  for (const ctx of [null, { user_id: 'u1', language: 'km', shop_id: null }]) {
    const h = harness({ ctx });
    await h.capture.handle(photo({ from: { id: 5 } })).job;
    assert.deepEqual(names(h.calls), ['context']);
    assert.match(h.sent[0].text, /រៀបចំហាង/);
    assert.equal(h.sent[0].reply_markup.inline_keyboard[0][0].web_app.url, 'https://app.test/?go=home');
  }
});

test('the same photo is never read twice', async () => {
  const cases = [
    [{ status: 'ready', duplicate: true, entry_count: 4 }, /4 entries are waiting/, true],
    [{ status: 'completed', duplicate: true }, /already saved/, true],   // View saved entries
    [{ status: 'processing', duplicate: true }, /still reading this page/, false],
    [{ status: 'cancelled', duplicate: true }, /closed it/, false],
    [{ status: 'empty', duplicate: true }, /could not find any/, false],
  ];
  for (const [begin, text, hasButton] of cases) {
    const h = harness({ begin: { import_id: IMPORT, ...begin } });
    await h.capture.handle(photo()).job;
    assert.deepEqual(names(h.calls), ['context', 'download', 'begin'], begin.status);
    assert.equal(h.sent.length, 1);
    assert.match(h.sent[0].text, text);
    assert.equal(Boolean(h.sent[0].reply_markup), hasButton);
  }
});

test('a failed reading is recorded as failed with no entries, and the owner is asked to resend', async () => {
  const h = harness({ extract: async () => { throw new CaptureError('ai_unavailable', 'http_529'); } });
  await h.capture.handle(photo()).job;
  const finish = h.calls.find(c => c[0] === 'finish')[1];
  assert.deepEqual([finish.status, finish.extracted, finish.errorCode], ['failed', null, 'ai_unavailable']);
  assert.match(h.sent.at(-1).text, /send the same photo again/);
  assert.equal(h.sent.at(-1).reply_markup, undefined, 'no Review button');
});

test('missing AI credentials and bad images get their own messages', async () => {
  let h = harness({ extract: async () => { throw new CaptureError('ai_not_configured'); } });
  await h.capture.handle(photo()).job;
  assert.match(h.sent.at(-1).text, /not available right now/);
  h = harness({ extract: async () => { throw new CaptureError('image_unsupported'); } });
  await h.capture.handle(photo()).job;
  assert.equal(h.calls.find(c => c[0] === 'finish')[1].status, 'unreadable');
  assert.match(h.sent.at(-1).text, /too hard to read/);
});

test('empty and unreadable pages', async () => {
  for (const [status, text] of [['empty', /could not find any/], ['unreadable', /too hard to read/]]) {
    const h = harness({ extract: async () => ({ status, extracted: { page: {}, entries: [] }, model: 'm', usage: {} }) });
    await h.capture.handle(photo()).job;
    assert.match(h.sent.at(-1).text, text);
  }
});

test('photo storage trouble does not stop the reading', async () => {
  const h = harness({ upload: async () => { throw new Error('storage_unavailable'); } });
  const errors = []; const original = console.error; console.error = m => errors.push(m);
  try { await h.capture.handle(photo()).job; } finally { console.error = original; }
  assert.ok(!names(h.calls).includes('setPhoto'));
  assert.ok(names(h.calls).includes('extract'));
  assert.match(h.sent.at(-1).text, /I found 3 entries/);
  assert.deepEqual(errors, ['Notebook photo not stored (storage_unavailable).']);
});

test('database trouble after "Reading" still answers the owner', async () => {
  const h = harness({ finish: () => { throw Object.assign(new Error('x'), { code: 'database_unavailable' }); } });
  const original = console.error; console.error = () => {};
  try { await h.capture.handle(photo()).job; } finally { console.error = original; }
  assert.match(h.sent.at(-1).text, /send the same photo again/);
});

test('one page at a time per chat; albums and files get one short answer', async () => {
  let release;
  const h = harness({ extract: () => new Promise(r => { release = () => r(READY); }) });
  const first = h.capture.handle(photo());
  await new Promise(r => setTimeout(r, 10));
  await h.capture.handle(photo()).job;
  assert.match(h.sent.at(-1).text, /still reading your last page/);
  release(); await first.job;
  assert.equal(h.capture.busy(), 0);

  const a = harness();
  await a.capture.handle(photo({ media_group_id: 'g1' })).job;
  await a.capture.handle(photo({ media_group_id: 'g1' })).job;
  assert.equal(a.sent.length, 1);
  assert.match(a.sent[0].text, /one page at a time/);
  assert.deepEqual(a.calls, [], 'albums are not read');

  const d = harness();
  await d.capture.handle({ chat: { id: 7 }, from: { id: 1 }, document: { mime_type: 'image/jpeg', file_id: 'f' } }).job;
  assert.match(d.sent[0].text, /ជារូបថត/);
  assert.equal(d.capture.handle({ chat: { id: 7 }, from: { id: 1 }, document: { mime_type: 'application/pdf' } }).handled, false);
  assert.equal(d.capture.handle({ chat: { id: 7 }, from: { id: 1 }, voice: {} }).handled, false);
});

test('the summary counts unsorted rows and leaves unread amounts out of totals', () => {
  const text = summaryText([entry({ type: null, amount_minor: null, needs_review: ['type', 'amount'] }), entry({ amount_minor: 1234 })], 'en');
  assert.match(text, /I found 2 entries/);
  assert.match(text, /1 sale: \$12\.34/);
  assert.match(text, /1 to sort/);
  assert.equal(formatMinor(1500000, 'KHR'), '1,500,000 ៛');
});

test('photo download keeps the bot token out of errors and refuses large files', async () => {
  const api = async (method, p) => (p.file_id === 'big' ? { file_path: 'photos/x.jpg', file_size: 6e6 } : { file_path: 'photos/x.jpg', file_size: 10 });
  const ok = telegramPhotoDownloader('SECRET', api, async url => { assert.equal(url, 'https://api.telegram.org/file/botSECRET/photos/x.jpg'); return new Response(new Uint8Array([9, 9])); });
  assert.deepEqual([...await ok('a')], [9, 9]);
  await assert.rejects(ok('big'), e => e.code === 'photo_unavailable');
  const down = telegramPhotoDownloader('SECRET', api, async () => { throw new Error('fetch failed https://api.telegram.org/file/botSECRET'); });
  await assert.rejects(down('a'), e => e.code === 'photo_download_failed' && !e.message.includes('SECRET'));
});

test('the cloud bot hands photos to capture without waiting; legacy bots ignore photos', async t => {
  const seen = [];
  const api = async () => ({ message_id: 1 });
  const fake = () => ({ handle: m => { seen.push(m.photo[0].file_id); return { handled: true, job: new Promise(() => {}) }; } });
  const store = createStore(':memory:'); t.after(() => store.close());
  const cloud = createBot({ store, api, cloud: true, publicAppUrl: 'https://app.test', createCapture: fake });
  await cloud.handleUpdate({ update_id: 1, message: photo() });   // returns although the job never finishes
  assert.deepEqual(seen, ['small']);
  const legacy = createBot({ store, api, cloud: false, createCapture: fake });
  await legacy.handleUpdate({ update_id: 2, message: photo() });
  assert.deepEqual(seen, ['small']);
});

test('with the bot menu: final replies carry a Main Menu button, "reading" does not; the menu language is used first', async () => {
  const menuButton = lang => ({ text: `home-${lang}`, callback_data: 'menu:home' });
  const h = harness({ menuButton });
  await h.capture.handle(photo()).job;
  assert.equal(h.sent[0].reply_markup, undefined, 'reading… has no buttons');
  assert.deepEqual(h.sent[1].reply_markup.inline_keyboard.map(r => r.map(b => b.callback_data ?? 'review')), [['review'], ['menu:home']]);
  assert.equal(h.sent[1].reply_markup.inline_keyboard[1][0].text, 'home-en', 'shop language (en) once known');
  const k = harness({ menuButton });
  await k.capture.handle(photo({ document: { mime_type: 'image/jpeg' }, photo: undefined }), 'km').job;
  assert.match(k.sent[0].text, /សូមផ្ញើទំព័រជារូបថត/, 'menu language (km) before the shop is read, not Telegram\'s (en)');
  assert.deepEqual(k.sent[0].reply_markup.inline_keyboard, [[{ text: 'home-km', callback_data: 'menu:home' }]]);
  const f = harness({ menuButton, extract: async () => { throw new CaptureError('ai_unavailable'); } });
  await f.capture.handle(photo()).job;
  assert.deepEqual(f.sent.at(-1).reply_markup.inline_keyboard, [[{ text: 'home-en', callback_data: 'menu:home' }]], 'failure reply too');
});

test('an already saved page: what was saved and a button to open it, nothing read again', async () => {
  const result = { saved: 3, sales: 2, expenses: 1, totals: { USD: { sales_minor: 350, expenses_minor: 125 } } };
  const h = harness({ begin: { import_id: IMPORT, status: 'completed', duplicate: true, entry_count: 3, result } });
  await h.capture.handle(photo()).job;
  assert.ok(!names(h.calls).includes('extract'), 'not read again');
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0].text, /^This page is already saved\. It will not be added twice\.\n\nSaved 3 entries/);
  assert.match(h.sent[0].text, /2 sales: \$3\.50/);
  assert.match(h.sent[0].text, /1 expense: \$1\.25/);
  assert.deepEqual(h.sent[0].reply_markup.inline_keyboard[0][0], { text: 'View saved entries', web_app: { url: `https://app.test/?go=capture:${IMPORT}` } });
  const old = harness({ begin: { import_id: IMPORT, status: 'completed', duplicate: true, entry_count: 3 } });
  await old.capture.handle(photo()).job;
  assert.equal(old.sent[0].text, 'This page is already saved. It will not be added twice.', 'without a stored result: the short reply');
});
