// Telegram bot main menu: one message the owner moves around with inline buttons (edited in place), a live
// snapshot of today's business, and buttons that open the Mini App for anything that changes data.
// Read-only: nothing here records a sale, an expense or a stock change. Figures come from bot_menu (SQL), which
// finds the shop from the Telegram user id of the update, so a chat only ever sees its owner's own shop.
// Logs carry fixed codes only: never chat ids, names or figures.
import { formatMinor } from './capture-bot.mjs';

export const TEXT = {
  km: {
    menu: { newSale: '🛒 លក់ថ្មី', capture: '📸 ថតកត់ត្រា', todaySales: '💰 ការលក់ថ្ងៃនេះ', stock: '📦 ស្តុក', reports: '📊 របាយការណ៍',
      products: '🧾 ទំនិញ', settings: '⚙️ ការកំណត់', language: '🌐 ភាសា / Language', openApp: '🏪 បើក Kamrai' },
    common: { back: '⬅️ ត្រឡប់ក្រោយ', home: '🏠 ម៉ឺនុយដើម', cancel: '❌ បោះបង់' },
    home: {
      hello: 'សួស្តី! 👋', intro: 'នេះជាទិដ្ឋភាពអាជីវកម្មរបស់អ្នកថ្ងៃនេះ។',
      snapshot: (count, sales, profit) => `ថ្ងៃនេះ: លក់ ${count} ដង · ${sales} · ចំណេញ ${profit}`,
      firstSale: 'មិនទាន់មានការលក់ថ្ងៃនេះទេ។ ចុច «🛒 លក់ថ្មី» ដើម្បីកត់ត្រាការលក់ដំបូងរបស់អ្នក។',
      profitMissing: 'ទំនិញខ្លះមិនទាន់មានថ្លៃដើម ដូច្នេះមិនទាន់គណនាចំណេញបាន។ បញ្ចូលថ្លៃដើមក្នុង «🧾 ទំនិញ»។',
      captureTip: '📒 មានសៀវភៅកត់ត្រា? ចុច «📸 ថតកត់ត្រា» ហើយផ្ញើរូបថតទំព័រ ដើម្បីបញ្ចូលការលក់ និងការចំណាយ។',
      noShop: 'សួស្តី! 👋\nសូមស្វាគមន៍មកកាន់ កម្រៃ។ ចុច «🏪 បើក Kamrai» ដើម្បីរៀបចំហាងរបស់អ្នក។ បន្ទាប់មកផ្ញើ /menu ដើម្បីមើលអាជីវកម្មរបស់អ្នកនៅទីនេះ។',
      error: 'សូមអភ័យទោស មិនអាចបើកព័ត៌មានបានទេឥឡូវនេះ។ សូមព្យាយាមម្តងទៀតបន្តិចទៀត។',
    },
    profitMissing: 'មិនទាន់គណនាបាន',
    sales: { title: '💰 <b>ការលក់ថ្ងៃនេះ</b>', total: 'ការលក់សរុប', count: n => `ចំនួនការលក់: ${n} ដង`, profit: 'ចំណេញ',
      byPayment: '<b>តាមវិធីទូទាត់</b>', cash: 'សាច់ប្រាក់', khqr: 'KHQR', recent: '<b>ការលក់ថ្មីៗ</b>',
      none: 'មិនទាន់មានការលក់ថ្ងៃនេះទេ។ ការលក់ដែលអ្នកកត់ត្រាក្នុង កម្រៃ នឹងបង្ហាញនៅទីនេះ។', viewAll: '📄 ការលក់ទាំងអស់' },
    stock: { title: '📦 <b>ស្ថានភាពស្តុក</b>', low: '⚠️ ទំនិញជិតអស់ពីស្តុក', out: 'អស់ពីស្តុក', left: n => `នៅសល់ ${n}`,
      more: n => `… និង ${n} ទៀត`, healthy: '✅ ស្តុកល្អ! មិនមានទំនិញជិតអស់ពីស្តុកទេ។',
      restockHint: 'ចុចលើទំនិញខាងក្រោម ដើម្បីបន្ថែមស្តុក។', restock: name => `➕ ${name}`, viewAll: '📋 ស្តុកទាំងអស់' },
    reports: { title: '📊 <b>របាយការណ៍អាជីវកម្ម</b>', period: (p, range) => `រយៈពេល: ${p} (${range})`,
      today: 'ថ្ងៃនេះ', week: 'សប្តាហ៍នេះ', month: 'ខែនេះ', revenue: 'ចំណូល', profit: 'ចំណេញ', count: n => `ចំនួនការលក់: ${n} ដង`,
      top: '<b>ទំនិញលក់ដាច់បំផុត</b>', noSales: 'មិនទាន់មានការលក់ក្នុងរយៈពេលនេះទេ។', details: '📈 របាយការណ៍លម្អិត' },
    capture: { title: '📸 <b>ថតកត់ត្រា</b>', prompt: 'សូមផ្ញើរូបថតទំព័រសៀវភៅកត់ត្រារបស់អ្នក 📷',
      how: 'ចុច 📎 នៅខាងក្រោម រួចថតរូប ឬជ្រើសរូបថតពីអាល់ប៊ុម។',
      hint: 'ម្តងមួយទំព័រ ក្នុងពន្លឺល្អ។ មិនទាន់រក្សាទុកអ្វីទេ រហូតដល់អ្នកពិនិត្យ និងបញ្ជាក់។',
      again: 'រូបថតមុនផុតកំណត់ហើយ។ សូមផ្ញើវាម្តងទៀត។', received: '📷 បានទទួលរូបថតហើយ។',
      unavailable: 'មុខងារអានរូបថតសៀវភៅ មិនអាចប្រើបានទេឥឡូវនេះ។ សូមសាកល្បងម្តងទៀតពេលក្រោយ។',
      confirm: 'តើចង់ឲ្យខ្ញុំអានរូបថតនេះ ជាទំព័រសៀវភៅកត់ត្រាទេ?', read: '📸 អានទំព័រនេះ' },
    settings: { title: '⚙️ <b>ការកំណត់</b>', body: 'គ្រប់គ្រងព័ត៌មាន និងការកំណត់អាជីវកម្មរបស់អ្នក។',
      shop: '🏪 ព័ត៌មានហាង', exchangeRate: '💱 អត្រាប្តូរប្រាក់', notifications: '🔔 ការជូនដំណឹង' },
  },
  en: {
    menu: { newSale: '🛒 New Sale', capture: '📸 Capture Entries', todaySales: "💰 Today's Sales", stock: '📦 Stock', reports: '📊 Reports',
      products: '🧾 Products', settings: '⚙️ Settings', language: '🌐 Language', openApp: '🏪 Open Kamrai' },
    common: { back: '⬅️ Back', home: '🏠 Main Menu', cancel: '❌ Cancel' },
    home: {
      hello: 'Hello! 👋', intro: "Here is your business today.",
      snapshot: (count, sales, profit) => `Today: ${count} ${count === 1 ? 'sale' : 'sales'} · ${sales} · profit ${profit}`,
      firstSale: 'No sales yet today. Tap «🛒 New Sale» to record your first one.',
      profitMissing: 'Some products have no cost yet, so profit cannot be worked out. Add costs in «🧾 Products».',
      captureTip: '📒 Keep a record book? Tap «📸 Capture Entries» and send a photo of a page to add its sales and expenses.',
      noShop: 'Hello! 👋\nWelcome to Kamrai. Tap «🏪 Open Kamrai» to set up your shop. Then send /menu to see your business here.',
      error: 'Sorry, I cannot load your information right now. Please try again in a moment.',
    },
    profitMissing: 'not available yet',
    sales: { title: "💰 <b>Today's Sales</b>", total: 'Total sales', count: n => `Number of sales: ${n}`, profit: 'Profit',
      byPayment: '<b>By payment method</b>', cash: 'Cash', khqr: 'KHQR', recent: '<b>Recent sales</b>',
      none: 'No sales yet today. Sales you record in Kamrai will show here.', viewAll: '📄 All Sales' },
    stock: { title: '📦 <b>Stock</b>', low: '⚠️ Running low', out: 'out of stock', left: n => `${n} left`,
      more: n => `… and ${n} more`, healthy: '✅ Stock looks good! Nothing is running low.',
      restockHint: 'Tap a product below to add stock.', restock: name => `➕ ${name}`, viewAll: '📋 All Stock' },
    reports: { title: '📊 <b>Business Report</b>', period: (p, range) => `Period: ${p} (${range})`,
      today: 'Today', week: 'This Week', month: 'This Month', revenue: 'Revenue', profit: 'Profit', count: n => `Number of sales: ${n}`,
      top: '<b>Best sellers</b>', noSales: 'No sales in this period yet.', details: '📈 Detailed Reports' },
    capture: { title: '📸 <b>Capture Entries</b>', prompt: 'Send a photo of one page of your record book 📷',
      how: 'Tap 📎 below, then take a photo or choose one from your gallery.',
      hint: 'One page at a time, in good light. Nothing is saved until you review and confirm.',
      again: 'That photo has expired. Please send it again.', received: '📷 Photo received.',
      unavailable: 'Reading notebook photos is not available right now. Please try again later.',
      confirm: 'Do you want me to read this photo as a page of your record book?', read: '📸 Read this page' },
    settings: { title: '⚙️ <b>Settings</b>', body: 'Manage your shop information and settings.',
      shop: '🏪 Shop Information', exchangeRate: '💱 Exchange Rate', notifications: '🔔 Notifications' },
  },
};
const LANGUAGE = { title: '🌐 <b>ជ្រើសរើសភាសា / Choose your language</b>', km: 'ភាសាខ្មែរ', en: 'English', back: '⬅️ ត្រឡប់ក្រោយ / Back' };

const STATE_MS = 30 * 60000;     // how long "send me a photo" waits
const PENDING_MS = 15 * 60000;   // how long an unasked photo can still be read
const MEDALS = ['🥇', '🥈', '🥉'];

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const money = (minor, currency) => (minor < 0 ? '-' : '') + formatMinor(Math.abs(minor), currency);
const short = (s, n = 28) => { const v = String(s ?? '').trim(); return v.length > n ? `${v.slice(0, n - 1)}…` : v; };
const dayMonth = iso => (/^\d{4}-(\d{2})-(\d{2})$/.exec(iso ?? '') ?? []).slice(1).reverse().join('/');
const textOf = lang => TEXT[lang] ?? TEXT.km;
const cb = (text, data) => ({ text, callback_data: data });
/** "Main Menu" button, also used by the capture replies. */
export const menuButton = lang => cb(textOf(lang).common.home, 'menu:home');

/** One line: today's sales count, total and profit (profit "not available" when costs are missing). */
export function snapshotLine(data, lang) {
  const t = textOf(lang), s = data.summary, currency = data.shop.currency;
  return t.home.snapshot(s.sales_count, money(s.sales_minor, currency), s.profit_minor === null ? t.profitMissing : money(s.profit_minor, currency));
}

/**
 * @param api      Telegram Bot API caller (telegramApi)
 * @param store    menu store: menu(telegramId, view), setLanguage(telegramId, lang)
 * @param appLink  (go) -> Mini App URL, or null when no public app URL is set
 * @param capture  createCapture() result, or null when notebook reading is off
 */
export function createMenu({ api, store, appLink = null, capture = null, now = () => Date.now() }) {
  const waiting = new Map();   // chat -> { messageId, lang, at }: the next photo is a notebook page
  const pending = new Map();   // chat -> { message, lang, at }: a photo sent without asking, read only on "Read"
  const shown = new Map();     // "chat:message" -> what that message shows, to skip edits that change nothing
  const langs = new Map();     // chat -> language, for people who have no shop yet (memory only)
  const remember = (map, key, value) => { map.delete(key); map.set(key, value); if (map.size > 2000) map.delete(map.keys().next().value); };
  const app = (text, go) => appLink ? { text, web_app: { url: appLink(go) } } : null;
  const rowsOf = rows => rows.map(row => row.filter(Boolean)).filter(row => row.length);
  const clear = chatId => { waiting.delete(chatId); pending.delete(chatId); };
  const run = result => { result?.job?.catch?.(() => {}); };

  async function load(userId, view) {
    try { return { data: await store.menu(userId, view) }; }
    catch (error) { console.error(`Bot menu unavailable (${error.code || 'unavailable'}).`); return { data: null }; }
  }
  const langOf = (chatId, data) => data?.shop ? (data.language === 'en' ? 'en' : 'km') : (langs.get(chatId) ?? 'km');

  // ------------------------------------------------------------------ screens
  function home(data, lang) {
    const t = textOf(lang);
    if (!data?.shop) return { text: esc(t.home.noShop), rows: [[app(t.menu.openApp, 'home')], [cb(t.menu.language, 'menu:language')]] };
    const s = data.summary;
    const lines = [t.home.hello, t.home.intro, '', `🏪 <b>${esc(data.shop.name)}</b>`, esc(snapshotLine(data, lang))];
    if (!s.sales_count) lines.push('', esc(t.home.firstSale));
    else if (s.profit_minor === null) lines.push('', esc(t.home.profitMissing));
    if (capture) lines.push('', esc(t.home.captureTip));
    return { text: lines.join('\n'), rows: [
      [app(t.menu.newSale, 'sell'), cb(t.menu.capture, 'menu:capture')],
      [cb(t.menu.todaySales, 'menu:sales'), cb(t.menu.stock, 'menu:stock')],
      [cb(t.menu.reports, 'menu:reports'), app(t.menu.products, 'products')],
      [cb(t.menu.settings, 'menu:settings'), cb(t.menu.language, 'menu:language')],
      [app(t.menu.openApp, 'home')],
    ] };
  }

  function sales(data, lang) {
    const t = textOf(lang), s = data.summary, currency = data.shop.currency;
    const lines = [t.sales.title, ''];
    if (!s.sales_count && !data.recent?.length) lines.push(esc(t.sales.none));
    else {
      lines.push(`${t.sales.total}: ${money(s.sales_minor, currency)}`, esc(t.sales.count(s.sales_count)),
        `${t.sales.profit}: ${s.profit_minor === null ? t.profitMissing : money(s.profit_minor, currency)}`,
        '', t.sales.byPayment,
        `• ${t.sales.cash}: ${money(data.payments.cash_minor, currency)}`, `• ${t.sales.khqr}: ${money(data.payments.khqr_minor, currency)}`);
      if (data.recent?.length) lines.push('', t.sales.recent, ...data.recent.map((r, i) =>
        `${i + 1}. ${esc(r.name)}${r.more > 0 ? ` +${r.more}` : ''} — ${money(r.total_minor, r.currency)}`));
    }
    return { text: lines.join('\n'), rows: [[app(t.sales.viewAll, 'sales')], [cb(t.common.back, 'menu:home')]] };
  }

  function stock(data, lang) {
    const t = textOf(lang), low = data.low ?? [];
    const lines = [t.stock.title, ''];
    if (!low.length) lines.push(esc(t.stock.healthy));
    else {
      lines.push(t.stock.low, ...low.map(i => `• ${esc(i.name)} — ${i.stock_qty <= 0 ? t.stock.out : t.stock.left(i.stock_qty)}`));
      if (data.low_count > low.length) lines.push(esc(t.stock.more(data.low_count - low.length)));
      if (appLink) lines.push('', esc(t.stock.restockHint));
    }
    return { text: lines.join('\n'), rows: [
      // Restocking happens on the product's own screen (cost and quantity), most urgent first.
      ...low.slice(0, 3).map(i => [app(t.stock.restock(short(i.name)), `item:${i.item_id}`)]),
      [app(t.stock.viewAll, 'products')], [cb(t.common.back, 'menu:home')],
    ] };
  }

  function report(data, lang, period) {
    const t = textOf(lang), s = data.summary, currency = data.shop.currency;
    const range = data.from === data.date ? dayMonth(data.date) : `${dayMonth(data.from)} – ${dayMonth(data.date)}`;
    const lines = [t.reports.title, '', esc(t.reports.period(t.reports[period], range)), '',
      `• ${t.reports.revenue}: ${money(s.sales_minor, currency)}`, `• ${esc(t.reports.count(s.sales_count))}`,
      `• ${t.reports.profit}: ${s.profit_minor === null ? t.profitMissing : money(s.profit_minor, currency)}`, ''];
    if (data.top?.length) lines.push(t.reports.top, ...data.top.map((p, i) => `${MEDALS[i]} ${esc(p.name)} — ${p.qty}`));
    else lines.push(esc(t.reports.noSales));
    const tab = p => cb(`${p === period ? '✓ ' : ''}${t.reports[p]}`, `reports:${p}`);
    return { text: lines.join('\n'), rows: [[tab('today'), tab('week'), tab('month')], [app(t.reports.details, 'reports')], [cb(t.common.back, 'menu:home')]] };
  }

  const settings = lang => {
    const t = textOf(lang);
    return { text: [t.settings.title, '', esc(t.settings.body)].join('\n'), rows: [
      // Shop details and the exchange rate share the Mini App's Settings screen; notifications are the Telegram report screen.
      [app(t.settings.shop, 'settings')], [app(t.settings.exchangeRate, 'settings')], [app(t.settings.notifications, 'telegram')],
      [cb(t.common.back, 'menu:home')],
    ] };
  };
  const language = lang => ({ text: LANGUAGE.title, rows: [
    [cb(`${lang === 'km' ? '✅ ' : ''}${LANGUAGE.km}`, 'lang:km'), cb(`${lang === 'en' ? '✅ ' : ''}${LANGUAGE.en}`, 'lang:en')],
    [cb(LANGUAGE.back, 'menu:home')],
  ] });
  const capturePrompt = (lang, again = false) => {
    const t = textOf(lang);
    return { text: [t.capture.title, '', ...(again ? [esc(t.capture.again)] : []), esc(t.capture.prompt), esc(t.capture.how), '', esc(t.capture.hint)].join('\n'),
      rows: [[cb(t.common.cancel, 'capture:cancel')]] };
  };
  const notice = (text, lang, back = false) => ({ text: esc(text), rows: [[cb(back ? textOf(lang).common.back : textOf(lang).common.home, 'menu:home')]] });

  // ------------------------------------------------------------------ showing
  /** Edits the menu message in place; sends a new one when there is none or it can no longer be edited. */
  async function present(chatId, messageId, { text, rows }) {
    const keyboard = rowsOf(rows);
    const sig = JSON.stringify([text, keyboard]);
    const params = { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true };
    if (messageId) {
      const key = `${chatId}:${messageId}`;
      if (shown.get(key) === sig) return { message_id: messageId };           // repeated tap: nothing to change
      try {
        await api('editMessageText', { ...params, message_id: messageId, reply_markup: { inline_keyboard: keyboard } });
        remember(shown, key, sig);
        return { message_id: messageId };
      } catch (error) {
        if (error.notModified) { remember(shown, key, sig); return { message_id: messageId }; }
        if (error.code !== 400) throw error;                                    // 400: too old or deleted -> send anew
      }
    }
    const sent = await api('sendMessage', { ...params, ...(keyboard.length ? { reply_markup: { inline_keyboard: keyboard } } : {}) });
    if (sent?.message_id) remember(shown, `${chatId}:${sent.message_id}`, sig);
    return sent;
  }

  const VIEWS = { home: 'main', sales: 'sales', stock: 'stock', today: 'today', week: 'week', month: 'month',
    settings: 'main', language: 'main', capture: 'main' };
  /** Reads fresh figures and shows one screen. Screens other than home and language need a shop. */
  async function show(chatId, userId, messageId, view, period) {
    const { data } = await load(userId, VIEWS[view]);
    const lang = langOf(chatId, data);
    if (!data) return present(chatId, messageId, notice(textOf(lang).home.error, lang));
    if (!data.shop && view !== 'language') return present(chatId, messageId, home(data, lang));
    switch (view) {
      case 'sales': return present(chatId, messageId, sales(data, lang));
      case 'stock': return present(chatId, messageId, stock(data, lang));
      case 'today': case 'week': case 'month': return present(chatId, messageId, report(data, lang, view));
      case 'settings': return present(chatId, messageId, settings(lang));
      case 'language': return present(chatId, messageId, language(lang));
      case 'capture': {
        if (!capture) return present(chatId, messageId, notice(textOf(lang).capture.unavailable, lang, true));
        pending.delete(chatId);
        const sent = await present(chatId, messageId, capturePrompt(lang, period === 'again'));
        remember(waiting, chatId, { messageId: sent?.message_id ?? messageId, lang, at: now() });
        return sent;
      }
      default: return present(chatId, messageId, home(data, lang));
    }
  }

  // ------------------------------------------------------------------ input
  /** /start, /menu, /help or any text: a fresh main menu; whatever was pending is dropped. */
  async function command(message) {
    clear(message.chat.id);
    return show(message.chat.id, message.from.id, null, 'home');
  }

  const ROUTES = { 'menu:home': 'home', 'menu:sales': 'sales', 'menu:stock': 'stock', 'menu:reports': 'today',
    'reports:today': 'today', 'reports:week': 'week', 'reports:month': 'month', 'menu:settings': 'settings',
    'menu:language': 'language', 'menu:capture': 'capture' };

  /** A button press. Only the owner's own private chat with the bot is served. */
  async function callback(query) {
    const ack = api('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
    const chat = query.message?.chat;
    if (!chat || chat.type !== 'private' || chat.id !== query.from?.id) return ack;
    await ack;
    const chatId = chat.id, userId = query.from.id, messageId = query.message.message_id, data = String(query.data ?? '');
    if (data === 'capture:cancel' || data === 'menu:home') clear(chatId);
    if (data === 'lang:km' || data === 'lang:en') {
      const lang = data.slice(5);
      try {
        if (await store.setLanguage(userId, lang) === null) remember(langs, chatId, lang);
      } catch (error) {
        console.error(`Bot language not saved (${error.code || 'unavailable'}).`);
        return present(chatId, messageId, notice(textOf(lang).home.error, lang));
      }
      return show(chatId, userId, messageId, 'home');
    }
    if (data === 'capture:read') {
      const photo = pending.get(chatId);
      pending.delete(chatId);
      if (!capture) return show(chatId, userId, messageId, 'capture');
      if (!photo || now() - photo.at > PENDING_MS) return show(chatId, userId, messageId, 'capture', 'again');
      await present(chatId, messageId, { text: esc(textOf(photo.lang).capture.received), rows: [] });
      return run(capture.handle(photo.message, photo.lang));
    }
    return show(chatId, userId, messageId, ROUTES[data] ?? 'home');
  }

  /** A photo or file. Read as a notebook page only after "📸 Capture" or "Read this page". */
  async function photo(message) {
    const chatId = message.chat.id;
    const single = Array.isArray(message.photo) && message.photo.length > 0 && !message.media_group_id;
    const asked = waiting.get(chatId);
    if (asked && now() - asked.at <= STATE_MS) {
      // Files and albums get capture's own "send one photo" reply, and the bot keeps waiting.
      if (!single) return run(capture?.handle(message, asked.lang));
      waiting.delete(chatId);
      await present(chatId, asked.messageId, { text: esc(textOf(asked.lang).capture.received), rows: [] }).catch(() => {});
      return run(capture?.handle(message, asked.lang));
    }
    waiting.delete(chatId);
    if (!single || !capture) return run(capture?.handle(message));
    const { data } = await load(message.from.id, 'main');
    const lang = langOf(chatId, data);
    if (!data) return present(chatId, null, notice(textOf(lang).home.error, lang));
    if (!data.shop) return present(chatId, null, home(data, lang));
    const t = textOf(lang);
    remember(pending, chatId, { message, lang, at: now() });
    return present(chatId, null, { text: esc(t.capture.confirm), rows: [[cb(t.capture.read, 'capture:read'), cb(t.common.cancel, 'menu:home')]] });
  }

  /** Extra lines and buttons for the "saved" message after the owner confirms a notebook page. */
  async function savedExtras(telegramId, lang) {
    const { data } = await load(telegramId, 'main');
    const t = textOf(lang);
    return { text: data?.shop ? `\n\n${snapshotLine(data, lang)}` : '',
      rows: rowsOf([[cb(t.common.home, 'menu:home'), app(t.menu.openApp, 'home')]]) };
  }

  return { command, callback, photo, savedExtras, waiting: chatId => waiting.has(chatId) };
}
