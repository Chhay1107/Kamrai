import { setTimeout as delay } from 'node:timers/promises';
import { formatDailyReport, localClock, REPORT_TIME_ZONE } from './report.mjs';
import { invoiceDocument, reportDocument } from '../src/utils/documents.ts';
import { renderPdf } from './pdf.mjs';
import { createMenu, menuButton } from './bot-menu.mjs';

export class TelegramError extends Error {
  constructor(code, retryAfter = 0, notModified = false) {
    super(`Telegram request failed (${code}).`);
    this.code = code;
    this.retryAfter = retryAfter;
    this.notModified = notModified;   // editMessageText with the same text and buttons: nothing to do
    this.status = 502;
  }
}

export function telegramApi(token, fetchImpl = fetch) {
  return async (method, params = {}) => {
    let result;
    try {
      let body;
      let headers;
      if (params.document?.bytes) {
        body = new FormData();
        for (const [key, value] of Object.entries(params)) {
          if (key === 'document') body.append(key, new Blob([value.bytes], { type: 'application/pdf' }), value.filename);
          else body.append(key, String(value));
        }
      } else {
        body = JSON.stringify(params);
        headers = { 'Content-Type': 'application/json' };
      }
      const response = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST', headers, body,
        signal: AbortSignal.timeout(method === 'getUpdates' || method === 'sendDocument' ? 35000 : 15000),
      });
      result = await response.json();
    } catch {
      // Never propagate fetch errors or URLs: Telegram URLs contain the bot token.
      throw new TelegramError('network');
    }
    if (!result.ok) throw new TelegramError(result.error_code || 'invalid_response', result.parameters?.retry_after,
      /message is not modified/i.test(String(result.description ?? '')));
    return result.result;
  };
}

// Cloud (Supabase) owners have no shop in this SQLite store: their reports live in the Mini App and the
// scheduled Supabase digest. Their commands answer with a button that opens the matching screen.
const CLOUD_REPLIES = {
  '/profit': ['home', 'ចំណេញថ្ងៃនេះ មាននៅទំព័រដើមក្នុង កម្រៃ។'],
  '/daily': ['reports', 'របាយការណ៍ PDF ប្រចាំថ្ងៃ និងប្រចាំសប្តាហ៍ មាននៅទំព័ររបាយការណ៍ក្នុង កម្រៃ។ របាយការណ៍ប្រចាំថ្ងៃក៏ផ្ញើមកទីនេះដោយស្វ័យប្រវត្តិ តាមម៉ោងដែលអ្នកបានជ្រើស។'],
  '/weekly': ['reports', 'របាយការណ៍ PDF ប្រចាំថ្ងៃ និងប្រចាំសប្តាហ៍ មាននៅទំព័ររបាយការណ៍ក្នុង កម្រៃ។ របាយការណ៍ប្រចាំថ្ងៃក៏ផ្ញើមកទីនេះដោយស្វ័យប្រវត្តិ តាមម៉ោងដែលអ្នកបានជ្រើស។'],
  '/invoice': ['sales', 'វិក្កយបត្រ PDF មាននៅក្នុងប្រវត្តិការលក់ក្នុង កម្រៃ៖ ចុចលើការលក់ ហើយទាញយក PDF។'],
  '/stop': ['telegram', 'ដើម្បីបញ្ឈប់របាយការណ៍ប្រចាំថ្ងៃ សូមបើក កម្រៃ → របាយការណ៍ Telegram ហើយបិទ «ផ្ញើរបាយការណ៍ប្រចាំថ្ងៃ»។'],
};
const CLOUD_HELP = 'សូមស្វាគមន៍មកកាន់ កម្រៃ។ ចុច «បើក កម្រៃ» ដើម្បីលក់ មើលចំណេញ និងទាញយករបាយការណ៍។ របាយការណ៍ប្រចាំថ្ងៃផ្ញើមកទីនេះដោយស្វ័យប្រវត្តិ តាមម៉ោងដែលអ្នកបានជ្រើស។';
const CAPTURE_HELP = '\nផ្ញើរូបថតទំព័រសៀវភៅកត់ត្រាមួយ ដើម្បីបញ្ចូលការលក់ និងការចំណាយ។ អ្នកនឹងពិនិត្យមុនពេលរក្សាទុក។';

export function createBot({ store, api, now = () => new Date(), timeZone = REPORT_TIME_ZONE, publicAppUrl = '', cloud = false,
  createCapture = null, menuStore = null }) {
  let stopping = false;
  let schedulerRunning = false;
  let pollingTask;
  let schedulerTimer;
  let username = null;
  let issue = api ? 'starting' : 'not_configured';
  const send = (chatId, text) => api('sendMessage', { chat_id: chatId, text });
  const openApp = chatId => api('sendMessage', { chat_id: chatId,
    text: 'បើក កម្រៃ ដើម្បីសាកល្បងហាងរបស់អ្នក។ គណនី និងទិន្នន័យហាងរបស់អ្នកមានដោយឡែក។',
    reply_markup: { inline_keyboard: [[{ text: 'បើក កម្រៃ', web_app: { url: publicAppUrl } }]] } });

  const appLink = go => `${publicAppUrl.replace(/\/$/, '')}/?go=${go}`;
  const cloudReply = (chatId, go, text) => api('sendMessage', { chat_id: chatId, text,
    ...(publicAppUrl ? { reply_markup: { inline_keyboard: [[{ text: 'បើក កម្រៃ', web_app: { url: appLink(go) } }]] } } : {}) });
  // Capture to Entries (cloud shops only): notebook photos are read in the background, one per chat.
  const hasMenu = Boolean(cloud && api && menuStore);
  const capture = cloud && api && createCapture
    ? createCapture({ api, appLink: publicAppUrl ? appLink : null, menuButton: hasMenu ? menuButton : null }) : null;
  // Main menu (cloud shops): today's figures and inline navigation, read through the bot-only bot_menu function.
  const menu = hasMenu ? createMenu({ api, store: menuStore, appLink: publicAppUrl ? appLink : null, capture }) : null;

  async function connectOwner(shop) {
    if (!shop.owner_id) throw Object.assign(new Error('Sign in with Telegram first.'), { status: 401 });
    await send(shop.owner_id, 'បានភ្ជាប់របាយការណ៍ហាងរបស់អ្នក។ /daily - PDF ថ្ងៃនេះ, /weekly - ចំណេញប្រចាំសប្តាហ៍។');
    const owner = store.owner(shop.owner_id);
    store.connectOwner(shop.id, shop.owner_id, owner.username ? `@${owner.username}` : owner.first_name || 'Telegram');
  }

  async function sendReport(shop, period = 'daily', forcePdf = false) {
    const current = store.get(shop.id);
    if (!current?.chat_id || !current.snapshot) throw Object.assign(new Error('Connect Telegram first.'), { status: 409 });
    try {
      const snapshot = JSON.parse(current.snapshot);
      const date = localClock(now(), timeZone).date;
      if (period === 'weekly' || forcePdf || snapshot.telegram.dailyPdfEnabled !== false) {
        const model = reportDocument(snapshot.shop, snapshot.sales, snapshot.expenses, period, date,
          snapshot.telegram.reportLanguage, current.updated_at, timeZone);
        const profit = model.totals.find(total => total.emphasis);
        const income = model.totals[0];
        return await api('sendDocument', { chat_id: current.chat_id,
          document: { bytes: await renderPdf(model), filename: `kamrai-${period}-${date}.pdf` },
          caption: `${model.title}\n${model.businessName}\n${model.date}\n${income.label}: ${income.value}\n${profit.label}: ${profit.value}` });
      }
      return await send(current.chat_id, formatDailyReport(snapshot, date, current.updated_at, timeZone, period));
    } catch (error) {
      if (error.code === 403) store.disconnect(current.id);
      throw error;
    }
  }

  async function sendInvoice(shop, saleId) {
    const current = store.get(shop.id);
    if (!current?.chat_id || !current.snapshot) throw Object.assign(new Error('Connect Telegram first.'), { status: 409 });
    const snapshot = JSON.parse(current.snapshot);
    const sale = snapshot.sales.find(sale => sale.id === saleId);
    if (!sale) throw Object.assign(new Error('Order not found.'), { status: 404 });
    const model = invoiceDocument(snapshot.shop, sale, timeZone);
    try {
      return await api('sendDocument', { chat_id: current.chat_id,
        document: { bytes: await renderPdf(model), filename: `kamrai-invoice-${saleId.replace(/[^A-Za-z0-9_-]/g, '')}.pdf` },
        caption: `${model.title} ${sale.id}\n${model.businessName}` });
    } catch (error) {
      if (error.code === 403) store.disconnect(current.id);
      throw error;
    }
  }

  async function handleUpdate(update) {
    if (update.callback_query) {
      if (menu) await menu.callback(update.callback_query);
      else await api('answerCallbackQuery', { callback_query_id: update.callback_query.id }).catch(() => {});
      return;
    }
    const message = update.message;
    if (!message || message.chat?.type !== 'private') return;
    if (!message.text) {
      // With the menu, a photo is read after "📸 Capture" or "Read this page". The reading itself is never
      // awaited: it takes up to a minute and must not hold up other chats.
      if (menu && message.from && !store.forChat(message.chat.id).length) await menu.photo(message);
      else if (capture && message.from) capture.handle(message).job?.catch?.(() => {});
      return;
    }
    const [command, token] = message.text.trim().split(/\s+/);
    const cmd = command.split('@')[0].toLowerCase();
    // Cloud owners: /start, /menu, /help and plain text open the main menu. Chats linked to a legacy shop and
    // /start with a pairing code keep the commands below.
    if (menu && message.from && !store.forChat(message.chat.id).length
      && ((cmd === '/start' && !token) || cmd === '/menu' || cmd === '/help' || !cmd.startsWith('/'))) {
      await menu.command(message);
      return;
    }
    // A chat with a linked legacy shop keeps the legacy commands below.
    const opensOrPairs = cmd === '/app' || (cmd === '/start' && (token || publicAppUrl));
    if (cloud && !opensOrPairs && !store.forChat(message.chat.id).length) {
      const [go, text] = CLOUD_REPLIES[cmd] ?? ['home', CLOUD_HELP + (capture ? CAPTURE_HELP : '')];
      await cloudReply(message.chat.id, go, text);
      return;
    }
    if (publicAppUrl && (cmd === '/app' || (cmd === '/start' && !token))) {
      await openApp(message.chat.id);
    } else if (cmd === '/start' && token) {
      const shop = /^[A-Za-z0-9_-]{43}$/.test(token) ? store.claim(token, message.chat, now()) : null;
      await send(message.chat.id, shop
        ? `បានភ្ជាប់ហាង ${JSON.parse(shop.snapshot).shop.name}។\nរបាយការណ៍ប្រើម៉ោង ${timeZone}។\n/profit - ចំណេញថ្ងៃនេះ\n/daily - របាយការណ៍ PDF ថ្ងៃនេះ\n/weekly - ចំណូល និងចំណេញប្រចាំសប្តាហ៍\n/stop - ផ្តាច់ការភ្ជាប់`
        : 'តំណភ្ជាប់នេះផុតកំណត់ ឬត្រូវបានប្រើរួចហើយ។ សូមបើក កម្រៃ → របាយការណ៍ Telegram ដើម្បីបង្កើតតំណថ្មី។');
    } else if (['/profit', '/daily', '/weekly', '/invoice'].includes(cmd)) {
      const shops = store.forChat(message.chat.id);
      if (!shops.length) await send(message.chat.id, 'សូមភ្ជាប់ហាងពី កម្រៃ → របាយការណ៍ Telegram ជាមុនសិន។');
      for (const shop of shops) {
        if (cmd === '/invoice') {
          if (!token) await send(message.chat.id, 'សូមបញ្ចូលលេខវិក្កយបត្រ។ ឧទាហរណ៍៖ /invoice KM-1001');
          else if (JSON.parse(shop.snapshot).sales.some(sale => sale.id === token)) await sendInvoice(shop, token);
          else await send(message.chat.id, 'រកមិនឃើញវិក្កយបត្រនេះទេ។ សូមពិនិត្យលេខ ហើយបើក កម្រៃ ដើម្បីធ្វើសមកាលកម្ម។');
        } else await sendReport(shop, cmd === '/weekly' ? 'weekly' : 'daily', cmd === '/daily');
        if (shops.length > 1) await delay(1100);
      }
    } else if (cmd === '/stop') {
      for (const shop of store.forChat(message.chat.id)) store.disconnect(shop.id);
      await send(message.chat.id, 'បានផ្តាច់ការភ្ជាប់ និងបញ្ឈប់របាយការណ៍ប្រចាំថ្ងៃ។ អ្នកអាចភ្ជាប់ឡើងវិញពី កម្រៃ។');
    } else {
      await send(message.chat.id, 'សូមស្វាគមន៍មកកាន់ កម្រៃ។ សូមភ្ជាប់ហាងពីទំព័ររបាយការណ៍ Telegram ក្នុងកម្មវិធី។\n/profit - ចំណេញថ្ងៃនេះ\n/daily - របាយការណ៍ PDF ថ្ងៃនេះ\n/weekly - ចំណូល និងចំណេញប្រចាំសប្តាហ៍\n/invoice លេខ - វិក្កយបត្រ PDF\n/stop - ផ្តាច់ការភ្ជាប់\n/help - ជំនួយ');
    }
  }

  async function tick() {
    if (!username || schedulerRunning || stopping) return;
    schedulerRunning = true;
    try {
      const clock = localClock(now(), timeZone);
      for (const shop of store.connected()) {
        const snapshot = JSON.parse(shop.snapshot);
        if (!snapshot.telegram.dailyReportEnabled || clock.time < snapshot.telegram.deliveryTime) continue;
        if (!store.claimDelivery(shop.id, clock.date, now())) continue;
        try {
          const result = await sendReport(shop);
          store.delivered(shop.id, clock.date, result.message_id);
        } catch (error) {
          console.error(`Daily report failed (${error.code || 'unavailable'}); retry scheduled.`);
        }
        // Stay below Telegram's per-chat limit, including chats with multiple shops.
        await delay(1100);
      }
    } finally {
      schedulerRunning = false;
    }
  }

  async function poll() {
    while (!stopping) {
      try {
        if (!username) {
          const me = await api('getMe');
          const webhook = await api('getWebhookInfo');
          if (webhook.url) {
            issue = 'webhook_configured';
            await delay(10000);
            continue;
          }
          if (!me.username) throw new TelegramError('missing_username');
          store.bindBot(me.id);
          username = me.username;
          await api('setMyCommands', { commands: cloud ? [
            ...(menu ? [{ command: 'menu', description: 'ម៉ឺនុយដើម / Main menu' }] : []),
            ...(publicAppUrl ? [{ command: 'app', description: 'បើក កម្រៃ Mini App' }] : []),
            { command: 'help', description: 'ជំនួយ' },
          ] : [
            ...(publicAppUrl ? [{ command: 'app', description: 'បើក កម្រៃ Mini App' }] : []),
            { command: 'profit', description: 'ចំណេញថ្ងៃនេះ' },
            { command: 'daily', description: 'របាយការណ៍ PDF ប្រចាំថ្ងៃ' },
            { command: 'weekly', description: 'ចំណូល និងចំណេញប្រចាំសប្តាហ៍' },
            { command: 'invoice', description: 'វិក្កយបត្រ PDF តាមលេខ' },
            { command: 'stop', description: 'ផ្តាច់ការភ្ជាប់ និងបញ្ឈប់របាយការណ៍' },
            { command: 'help', description: 'ជំនួយ' },
          ] });
          if (publicAppUrl) await api('setChatMenuButton', { menu_button: { type: 'web_app', text: 'បើក កម្រៃ', web_app: { url: publicAppUrl } } });
          issue = null;
          console.log(`Telegram bot @${username} is ready.`);
        }
        const updates = await api('getUpdates', { offset: store.offset(), timeout: 25, allowed_updates: menu ? ['message', 'callback_query'] : ['message'] });
        issue = null;
        for (const update of updates) {
          try { await handleUpdate(update); }
          catch (error) {
            // The account link/stop operation is durable even if its acknowledgement fails.
            console.error(`Telegram command failed (${error.code || 'unavailable'}).`);
          }
          store.setOffset(update.update_id + 1);
        }
      } catch (error) {
        issue = error.code === 409 ? 'poller_conflict' : 'unavailable';
        console.error(`Telegram polling unavailable (${error.code || 'unavailable'}).`);
        // Respect Telegram's flood-control delay; keep it off the HTTP request path.
        await delay(Math.max(3000, (error.retryAfter || 0) * 1000));
      }
    }
  }

  return {
    status: () => ({ configured: Boolean(api), ready: Boolean(username) && !issue, botUsername: username, issue, timeZone }),
    handleUpdate, sendReport, sendInvoice, connectOwner, tick,
    /** Snapshot line and Main Menu button for the notebook "saved" message; null without the menu. */
    savedExtras: (telegramId, lang) => menu ? menu.savedExtras(telegramId, lang) : Promise.resolve(null),
    start() {
      if (!api) return;
      pollingTask = poll();
      schedulerTimer = setInterval(() => void tick().catch(() => console.error('Report scheduler unavailable.')), 15000);
    },
    stop() {
      stopping = true;
      clearInterval(schedulerTimer);
      return pollingTask;
    },
    // Initializes the API for tests without starting a polling loop.
    async initialize() {
      const me = await api('getMe');
      store.bindBot(me.id);
      username = me.username;
      issue = null;
    },
  };
}
