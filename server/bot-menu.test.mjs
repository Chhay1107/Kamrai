import test from 'node:test';
import assert from 'node:assert/strict';
import { createBot, TelegramError } from './telegram.mjs';
import { TEXT } from './bot-menu.mjs';

const OWNER = 7001;
const BASE = { account: true, language: 'km', date: '2026-12-16', from: '2026-12-16',
  shop: { name: 'Dara <Shop>', currency: 'USD' }, summary: { sales_count: 2, sales_minor: 750, profit_minor: 450 } };
const VIEWS = {
  sales: { payments: { cash_minor: 400, khqr_minor: 350 },
    recent: [{ name: 'Tea <b>', more: 1, total_minor: 350, currency: 'USD' }, { name: 'Tea', more: 0, total_minor: 400, currency: 'USD' }] },
  stock: { low: [{ item_id: 'i-1', name: 'Soap', stock_qty: 0 }, { item_id: 'i-2', name: 'Gum', stock_qty: 2 }], low_count: 11 },
  today: { top: [{ name: 'Tea', qty: 3 }, { name: 'Gum', qty: 1 }] },
  week: { from: '2026-12-14', top: [{ name: 'Tea', qty: 9 }] },
  month: { from: '2026-11-17', top: [] },
};

/** A bot with the menu on, a fake Telegram and a fake menu store. */
function setup({ data = BASE, views = VIEWS, capture = true, legacy = false, failMenu = false, editError = null } = {}) {
  const calls = [], reads = [], handled = [];
  let nextId = 100, language = data?.language;
  const api = async (method, params) => {
    calls.push([method, params]);
    if (method === 'editMessageText' && editError) { const e = editError; editError = null; throw e; }
    return method === 'sendMessage' ? { message_id: nextId++ } : true;
  };
  const menuStore = {
    async menu(id, view) {
      reads.push([id, view]);
      if (failMenu) throw Object.assign(new Error('database_unavailable'), { code: 'database_unavailable' });
      return data ? { ...data, language, ...(data.shop ? views[view] : {}) } : { account: false, shop: null };
    },
    async setLanguage(id, lang) { reads.push([id, 'set', lang]); if (!data?.shop) return null; language = lang; return lang; },
  };
  const fakeCapture = () => ({ handle(message, lang) { handled.push([message.message_id, lang]); return { handled: true, job: Promise.resolve() }; } });
  const store = { forChat: () => (legacy ? [{ id: 'legacy' }] : []) };
  const bot = createBot({ store, api, cloud: true, publicAppUrl: 'https://app.test', menuStore, createCapture: capture ? fakeCapture : null });
  let updateId = 1;
  const text = (t, from = OWNER) => bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, text: t, chat: { id: from, type: 'private' }, from: { id: from } } });
  const tap = (data, messageId = 100, { chat = { id: OWNER, type: 'private' }, from = OWNER } = {}) =>
    bot.handleUpdate({ update_id: updateId++, callback_query: { id: `cq${updateId}`, data, from: { id: from }, message: { message_id: messageId, chat } } });
  const photo = (extra = {}) => bot.handleUpdate({ update_id: updateId++, message: { message_id: 50 + updateId, chat: { id: OWNER, type: 'private' }, from: { id: OWNER },
    photo: [{ file_id: 'f', file_unique_id: 'u', width: 10, height: 10 }], ...extra } });
  const last = method => calls.filter(c => c[0] === method).at(-1)?.[1];
  const buttons = params => params.reply_markup.inline_keyboard.flat();
  return { bot, calls, reads, handled, text, tap, photo, last, buttons };
}

test('/start and /menu send the main menu with today\'s real figures and the full keyboard', async () => {
  const s = setup();
  await s.text('/start');
  const sent = s.last('sendMessage');
  assert.equal(sent.parse_mode, 'HTML');
  assert.match(sent.text, /សួស្តី! 👋/);
  assert.match(sent.text, /🏪 <b>Dara &lt;Shop&gt;<\/b>/, 'shop name escaped');
  assert.match(sent.text, /ថ្ងៃនេះ: លក់ 2 ដង · \$7\.50 · ចំណេញ \$4\.50/);
  assert.match(sent.text, /ចុច «📸 ថតកត់ត្រា» ហើយផ្ញើរូបថតទំព័រ/, 'the menu says where notebook capture starts');
  assert.deepEqual(s.reads.at(-1), [OWNER, 'main'], 'figures read for the sender\'s own Telegram id');
  const rows = sent.reply_markup.inline_keyboard;
  assert.deepEqual(rows.map(r => r.length), [2, 2, 2, 2, 1]);
  const t = TEXT.km.menu;
  assert.deepEqual(rows.flat().map(b => b.text), [t.newSale, t.capture, t.todaySales, t.stock, t.reports, t.products, t.settings, t.language, t.openApp]);
  const byText = Object.fromEntries(rows.flat().map(b => [b.text, b.web_app?.url ?? b.callback_data]));
  assert.equal(byText[t.newSale], 'https://app.test/?go=sell');
  assert.equal(byText[t.products], 'https://app.test/?go=products');
  assert.equal(byText[t.openApp], 'https://app.test/?go=home');
  assert.equal(byText[t.capture], 'menu:capture');
  assert.ok(rows.flat().every(b => (b.callback_data ?? '').length <= 64));
  await s.text('/menu');
  await s.text('hello');
  assert.equal(s.calls.filter(c => c[0] === 'sendMessage').length, 3, '/menu and plain text also show the menu');
});

test('no sales yet: zero figures and a first-sale hint; missing cost: profit "not available", never 0', async () => {
  const s = setup({ data: { ...BASE, summary: { sales_count: 0, sales_minor: 0, profit_minor: 0 } } });
  await s.text('/menu');
  assert.match(s.last('sendMessage').text, /លក់ 0 ដង · \$0\.00/);
  assert.match(s.last('sendMessage').text, new RegExp(TEXT.km.home.firstSale.slice(0, 20)));
  const n = setup({ data: { ...BASE, language: 'en', summary: { sales_count: 3, sales_minor: 1250, profit_minor: null } } });
  await n.text('/menu');
  assert.match(n.last('sendMessage').text, /Today: 3 sales · \$12\.50 · profit not available yet/);
  assert.doesNotMatch(n.last('sendMessage').text, /profit \$0\.00/);
  const loss = setup({ data: { ...BASE, language: 'en', summary: { sales_count: 0, sales_minor: 0, profit_minor: -100 } } });
  await loss.text('/menu');
  assert.match(loss.last('sendMessage').text, /profit -\$1\.00/, 'an expense with no sales shows a loss');
});

test('submenus edit the same message; Back returns; a repeated tap changes nothing', async () => {
  const s = setup();
  await s.tap('menu:sales');
  const edit = s.last('editMessageText');
  assert.equal(edit.message_id, 100);
  assert.equal(s.calls.filter(c => c[0] === 'sendMessage').length, 0, 'no new message');
  assert.ok(s.calls.some(c => c[0] === 'answerCallbackQuery'), 'button press acknowledged');
  assert.match(edit.text, /ការលក់សរុប: \$7\.50/);
  assert.match(edit.text, /សាច់ប្រាក់: \$4\.00/);
  assert.match(edit.text, /KHQR: \$3\.50/);
  assert.match(edit.text, /1\. Tea &lt;b&gt; \+1 — \$3\.50/, 'item names escaped, newest first');
  assert.deepEqual(s.buttons(edit).map(b => b.web_app?.url ?? b.callback_data), ['https://app.test/?go=sales', 'menu:home']);
  const edits = () => s.calls.filter(c => c[0] === 'editMessageText').length;
  await s.tap('menu:sales');
  assert.equal(edits(), 1, 'same screen again: no edit');
  await s.tap('menu:home');
  assert.equal(edits(), 2);
  assert.match(s.last('editMessageText').text, /ថ្ងៃនេះ: លក់ 2 ដង/);
});

test('an edit Telegram refuses as unchanged is ignored; a message that cannot be edited is replaced', async () => {
  const same = setup({ editError: new TelegramError(400, 0, true) });
  await same.tap('menu:stock');
  assert.equal(same.calls.filter(c => c[0] === 'sendMessage').length, 0);
  const gone = setup({ editError: new TelegramError(400) });
  await gone.tap('menu:stock');
  assert.match(gone.last('sendMessage').text, /ស្ថានភាពស្តុក/, 'sent as a new message');
});

test('stock: out of stock first, a count of the rest, restock buttons open the product; healthy stock is positive', async () => {
  const s = setup({ data: { ...BASE, language: 'en' } });
  await s.tap('menu:stock');
  const edit = s.last('editMessageText');
  assert.match(edit.text, /• Soap — out of stock\n• Gum — 2 left/);
  assert.match(edit.text, /… and 9 more/);
  const urls = s.buttons(edit).map(b => b.web_app?.url ?? b.callback_data);
  assert.deepEqual(urls, ['https://app.test/?go=item:i-1', 'https://app.test/?go=item:i-2', 'https://app.test/?go=products', 'menu:home']);
  const ok = setup({ data: { ...BASE, language: 'en' }, views: { ...VIEWS, stock: { low: [], low_count: 0 } } });
  await ok.tap('menu:stock');
  assert.match(ok.last('editMessageText').text, /Stock looks good/);
});

test('reports: today by default, switching period updates the same message and marks it', async () => {
  const s = setup({ data: { ...BASE, language: 'en' } });
  await s.tap('menu:reports');
  let edit = s.last('editMessageText');
  assert.deepEqual(s.reads.at(-1), [OWNER, 'today']);
  assert.match(edit.text, /Period: Today \(16\/12\)/);
  assert.match(edit.text, /🥇 Tea — 3\n🥈 Gum — 1/);
  assert.equal(s.buttons(edit)[0].text, '✓ Today');
  await s.tap('reports:week');
  edit = s.last('editMessageText');
  assert.deepEqual(s.reads.at(-1), [OWNER, 'week']);
  assert.match(edit.text, /Period: This Week \(14\/12 – 16\/12\)/);
  assert.deepEqual(s.buttons(edit).slice(0, 3).map(b => b.text), ['Today', '✓ This Week', 'This Month']);
  await s.tap('reports:month');
  assert.match(s.last('editMessageText').text, /No sales in this period yet/);
  assert.equal(s.calls.filter(c => c[0] === 'sendMessage').length, 0);
});

test('settings open the existing Mini App screens', async () => {
  const s = setup();
  await s.tap('menu:settings');
  assert.deepEqual(s.buttons(s.last('editMessageText')).map(b => b.web_app?.url ?? b.callback_data),
    ['https://app.test/?go=settings', 'https://app.test/?go=settings', 'https://app.test/?go=telegram', 'menu:home']);
});

test('language: saved for the owner (shop language), menu redrawn in English at once', async () => {
  const s = setup();
  await s.tap('menu:language');
  assert.deepEqual(s.buttons(s.last('editMessageText')).map(b => b.text), ['✅ ភាសាខ្មែរ', 'English', '⬅️ ត្រឡប់ក្រោយ / Back']);
  await s.tap('lang:en');
  assert.deepEqual(s.reads.find(r => r[1] === 'set'), [OWNER, 'set', 'en']);
  const edit = s.last('editMessageText');
  assert.match(edit.text, /Hello! 👋/);
  assert.deepEqual(s.buttons(edit).map(b => b.text).slice(0, 3), ['🛒 New Sale', '📸 Capture Entries', "💰 Today's Sales"]);
  await s.tap('menu:sales');
  assert.match(s.last('editMessageText').text, /Today's Sales/, 'later screens stay in English');
});

test('capture: the menu waits for a photo, Cancel stops it, an unasked photo is read only after "Read this page"', async () => {
  const s = setup();
  await s.tap('menu:capture');
  const prompt = s.last('editMessageText');
  assert.match(prompt.text, /សូមផ្ញើរូបថតទំព័រសៀវភៅកត់ត្រារបស់អ្នក/);
  assert.match(prompt.text, /ចុច 📎 នៅខាងក្រោម/, 'says how to send the photo');
  assert.deepEqual(s.buttons(prompt).map(b => b.callback_data), ['capture:cancel']);
  assert.equal(s.bot.status().configured, true);
  await s.photo();
  assert.equal(s.handled.length, 1, 'the awaited photo goes to the existing capture pipeline');
  assert.equal(s.handled[0][1], 'km', 'with the menu language');
  assert.match(s.last('editMessageText').text, /បានទទួលរូបថតហើយ/, 'prompt loses its Cancel button');

  await s.tap('menu:capture', 101);
  await s.tap('capture:cancel', 101);
  assert.match(s.last('editMessageText').text, /ថ្ងៃនេះ: លក់/, 'Cancel restores the main menu');
  await s.photo();
  assert.equal(s.handled.length, 1, 'after Cancel the next photo is not read');
  const ask = s.last('sendMessage');
  assert.deepEqual(s.buttons(ask).map(b => b.callback_data), ['capture:read', 'menu:home']);
  await s.tap('capture:read', 100);
  assert.equal(s.handled.length, 2, 'read once the owner asks');
  await s.tap('capture:read', 100);
  assert.equal(s.handled.length, 2, 'a second tap does not read it twice');
  assert.match(s.last('editMessageText').text, /រូបថតមុនផុតកំណត់ហើយ/);

  await s.tap('menu:capture', 102);
  await s.text('/menu');
  await s.photo();
  assert.equal(s.handled.length, 2, '/menu also clears the waiting state');
});

test('capture: an album or file while waiting gets the capture reply and the bot keeps waiting', async () => {
  const s = setup();
  await s.tap('menu:capture');
  await s.photo({ media_group_id: 'g1' });
  assert.equal(s.handled.length, 1);
  await s.photo();
  assert.equal(s.handled.length, 2, 'still waiting for the single photo');
});

test('capture off: a clear message with Back, no waiting state', async () => {
  const s = setup({ capture: false });
  await s.text('/menu');
  assert.doesNotMatch(s.last('sendMessage').text, /📒/, 'no capture tip when capture is off');
  await s.tap('menu:capture', 555);
  const edit = s.last('editMessageText');
  assert.match(edit.text, /មុខងារអានរូបថតសៀវភៅ មិនអាចប្រើបានទេ/);
  assert.deepEqual(s.buttons(edit).map(b => b.callback_data), ['menu:home']);
});

test('only the owner\'s own private chat is served', async () => {
  const s = setup();
  await s.tap('menu:sales', 100, { chat: { id: -5, type: 'group' } });
  await s.tap('menu:sales', 100, { chat: { id: OWNER, type: 'private' }, from: 9999 });
  assert.equal(s.reads.length, 0, 'no figures read');
  assert.equal(s.calls.filter(c => c[0] === 'answerCallbackQuery').length, 2, 'presses still acknowledged');
  assert.equal(s.calls.filter(c => c[0] !== 'answerCallbackQuery').length, 0);
});

test('no shop yet: welcome with Open Kamrai and Language only; data screens fall back to it', async () => {
  const s = setup({ data: null });
  await s.text('/start');
  const sent = s.last('sendMessage');
  assert.match(sent.text, /សូមស្វាគមន៍មកកាន់ កម្រៃ/);
  assert.deepEqual(s.buttons(sent).map(b => b.web_app?.url ?? b.callback_data), ['https://app.test/?go=home', 'menu:language']);
  await s.tap('menu:sales');
  assert.equal(s.last('editMessageText'), undefined, 'the welcome is already shown: nothing to change');
  await s.tap('menu:sales', 555);
  assert.match(s.last('editMessageText').text, /សូមស្វាគមន៍/, 'an older message becomes the welcome');
  await s.tap('lang:en');
  assert.match(s.last('editMessageText').text, /Welcome to Kamrai/, 'language kept for this chat');
});

test('a database problem shows a plain retry message, never details', async () => {
  const s = setup({ failMenu: true });
  await s.text('/menu');
  const sent = s.last('sendMessage');
  assert.match(sent.text, /សូមអភ័យទោស/);
  assert.doesNotMatch(sent.text, /database|error|unavailable/i);
  assert.deepEqual(s.buttons(sent).map(b => b.callback_data), ['menu:home']);
});

test('chats linked to a legacy shop keep the legacy commands', async () => {
  const s = setup({ legacy: true });
  await s.text('/menu');
  assert.equal(s.reads.length, 0);
  assert.doesNotMatch(s.last('sendMessage').text, /ថ្ងៃនេះ: លក់/);
});

test('saved notebook page: refreshed snapshot and a Main Menu button', async () => {
  const s = setup({ data: { ...BASE, language: 'en' } });
  const extras = await s.bot.savedExtras(OWNER, 'en');
  assert.equal(extras.text, '\n\nToday: 2 sales · $7.50 · profit $4.50');
  assert.deepEqual(extras.rows.flat().map(b => b.callback_data ?? b.web_app.url), ['menu:home', 'https://app.test/?go=home']);
  const off = createBot({ store: { forChat: () => [] }, api: null });
  assert.equal(await off.savedExtras(OWNER, 'en'), null);
});

test('without the menu, button presses are only acknowledged', async () => {
  const calls = [];
  const bot = createBot({ store: { forChat: () => [] }, api: async (m, p) => { calls.push([m, p]); return true; }, cloud: true });
  await bot.handleUpdate({ update_id: 1, callback_query: { id: 'x', data: 'menu:sales', from: { id: 1 }, message: { message_id: 1, chat: { id: 1, type: 'private' } } } });
  assert.deepEqual(calls.map(c => c[0]), ['answerCallbackQuery']);
});
