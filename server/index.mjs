import { createServer } from 'node:http';
import { mkdirSync, existsSync, createReadStream, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStore, secret } from './store.mjs';
import { createBot, telegramApi } from './telegram.mjs';
import { validateSnapshot, REPORT_TIME_ZONE } from './report.mjs';
import { invoiceDocument, reportDocument, dateInZone } from '../src/utils/documents.ts';
import { renderPdf } from './pdf.mjs';
import { validateTelegramInitData, matchesInvite } from './miniapp-auth.mjs';
import { validateShopState } from './shop-state.mjs';
import { createPostgresDocuments } from './postgres-documents.mjs';
import { createCapture } from './capture-bot.mjs';
import { createSupabaseCaptureStore, telegramPhotoDownloader } from './capture-store.mjs';
import { createExtractor } from './capture-extract.mjs';
import { createCaptureNotice, CAPTURE_NOTIFY_PATH } from './capture-notice.mjs';
import { createSupabaseMenuStore } from './menu-store.mjs';
import { savedText, openAppLabel } from './capture-bot.mjs';

const error = (message, status) => Object.assign(new Error(message), { status });
const json = (response, status, value) => {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(value));
};

async function body(request) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 8 * 1024 * 1024) throw error('Shop data exceeds the 8 MB sync limit.', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw error('Invalid JSON.', 400); }
}

export function createApp({ store, bot, now = () => new Date(), distDir = resolve('dist'),
  botToken = '', pilotInviteCode = '', miniAppOnly = false, publicAppUrl = '', postgresDocuments = null, botApi = null,
  captureNotice = null }) {
  const requests = new Map();
  const manualReports = new Map();
  const downloads = new Map();
  const rateCleanup = setInterval(() => {
    const cutoff = Date.now() - 60000;
    for (const [key, value] of requests) if (value.at < cutoff) requests.delete(key);
    for (const [key, value] of manualReports) if (value < cutoff) manualReports.delete(key);
    for (const [key, value] of downloads) if (value.expires < Date.now()) downloads.delete(key);
  }, 60000).unref();
  const status = shop => ({ ...bot.status(), connected: Boolean(shop.chat_id), accountName: shop.account_name || '',
    lastSyncedAt: shop.updated_at, lastDelivery: store.lastDelivery(shop.id)?.date || null });
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/api/health' && request.method === 'GET') return json(response, 200, { ok: true });
      if (url.pathname === '/api/telegram/config' && request.method === 'GET') return json(response, 200, bot.status());
      if (url.pathname === '/api/miniapp/config' && request.method === 'GET') {
        return json(response, 200, { enabled: miniAppOnly, botUsername: bot.status().botUsername });
      }
      if (url.pathname.startsWith('/api/documents/download/') && ['GET','HEAD'].includes(request.method)) {
        const key = url.pathname.split('/').pop();
        const download = downloads.get(key);
        if (!download || download.expires < Date.now()) throw error('Download expired. Create the PDF again.', 404);
        response.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="${download.filename}"`, 'Referrer-Policy': 'no-referrer',
          // Telegram Web's downloadFile fetches the file from web.telegram.org (Mini Apps docs, DownloadFileParams).
          'Access-Control-Allow-Origin': 'https://web.telegram.org',
          'X-Content-Type-Options': 'nosniff', 'Content-Length': download.buffer.length });
        return response.end(request.method === 'HEAD' ? undefined : download.buffer);
      }
      if (url.pathname.startsWith('/api/')) {
        const origin = request.headers.origin;
        const allowed = [`http://${request.headers.host}`, `https://${request.headers.host}`,
          'http://localhost:5173', 'http://127.0.0.1:5173'];
        if (origin && !allowed.includes(origin)) throw error('Origin not allowed.', 403);
        if (request.method !== 'GET') {
          const key = request.socket.remoteAddress;
          const bucket = requests.get(key);
          const current = bucket && Date.now() - bucket.at < 60000 ? bucket : { at: Date.now(), count: 0 };
          requests.set(key, current);
          if (++current.count > 600) throw error('Too many requests. Try again shortly.', 429);
        }
        if (url.pathname === '/api/miniapp/login' && request.method === 'POST') {
          const input = await body(request);
          const user = validateTelegramInitData(input.initData, botToken, now());
          const suppliedCode = input.inviteCode || user.startParam.replace(/^join_/, '');
          if (!store.owner(user.id) && !matchesInvite(suppliedCode, pilotInviteCode)) {
            throw Object.assign(error('Enter your private pilot invitation code.', 403), { code: 'invite_required' });
          }
          return json(response, 200, store.login(user, now()));
        }
        const credential = request.headers.authorization?.replace(/^Bearer /, '');
        const authenticated = store.authenticate(credential, now());
        // Postgres owners keep their current session. Verification and owner/shop
        // authorization happen in PostgREST + owner_document, never in SQLite.
        // Cloud shop report PDF to the signed-in owner's own Telegram chat (Send now, weekly, nightly job).
        // The owner's session goes to owner_document unchanged; the chat id comes back from SQL, never from the client.
        // Capture to Entries: "saved" message to the owner's chat, at most once (capture_notice decides).
        const noticeMatch = CAPTURE_NOTIFY_PATH.exec(url.pathname);
        if (!authenticated && captureNotice && noticeMatch && request.method === 'POST') {
          if (!botApi) throw error('Telegram is not configured on this server.', 503);
          const notice = await captureNotice(credential, noticeMatch[1].toLowerCase());
          if (notice.already) return json(response, 200, { sent: false, already: true });
          const lang = notice.language === 'en' ? 'en' : 'km';
          // With the bot menu: today's refreshed figures and a Main Menu button. The message is sent without them
          // if the figures cannot be read.
          let extras = null;
          try { extras = await bot.savedExtras(notice.recipient_telegram_id, lang); } catch { extras = null; }
          const appButton = publicAppUrl ? [[{ text: openAppLabel(lang), web_app: { url: `${publicAppUrl.replace(/\/$/, '')}/?go=home` } }]] : [];
          const rows = extras ? extras.rows : appButton;
          try {
            await botApi('sendMessage', { chat_id: notice.recipient_telegram_id, text: savedText(notice.result, lang) + (extras?.text ?? ''),
              ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) });
          } catch { throw error('Could not send to Telegram.', 502); }
          return json(response, 200, { sent: true });
        }
        const sendMatch = /^\/api\/documents\/(daily|weekly)\/telegram$/.exec(url.pathname);
        if (!authenticated && postgresDocuments && sendMatch && request.method === 'POST') {
          if (!botApi) throw error('Telegram is not configured on this server.', 503);
          const input = await body(request);
          const kind = sendMatch[1];
          const model = await postgresDocuments(credential, kind, input);
          if (!model.delivery?.recipient) throw error('No Telegram chat for this owner.', 409);
          try {
            await botApi('sendDocument', { chat_id: model.delivery.recipient, caption: model.delivery.caption,
              document: { bytes: await renderPdf(model), filename: `kamrai-${kind}-${input.date ?? 'today'}.pdf` } });
          } catch { throw error('Could not send to Telegram. Try again.', 502); }
          return json(response, 200, { sent: true });
        }
        if (!authenticated && postgresDocuments && url.pathname.startsWith('/api/documents/') && request.method === 'POST') {
          const input = await body(request);
          const kind = url.pathname.split('/').pop();
          const model = await postgresDocuments(credential, kind, input);
          const buffer = await renderPdf(model);
          if (input.nativeDownload && publicAppUrl) {
            if (downloads.size >= 100) throw error('Too many pending downloads. Try again shortly.', 429);
            const key = `${secret()}.pdf`, filename = `kamrai-${kind}.pdf`;
            downloads.set(key, { filename, buffer, expires: Date.now() + 5 * 60000 });
            return json(response, 200, { url: `${publicAppUrl.replace(/\/$/, '')}/api/documents/download/${key}`, filename });
          }
          response.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename="kamrai-${kind}.pdf"`, 'X-Content-Type-Options': 'nosniff' });
          return response.end(buffer);
        }
        if (miniAppOnly && !authenticated?.owner_id) throw error('Open Kamrai from Telegram to sign in.', 401);
        if (url.pathname.startsWith('/api/miniapp/')) {
          if (!authenticated?.owner_id) throw error('Sign in with Telegram first.', 401);
          if (url.pathname === '/api/miniapp/state' && request.method === 'GET') {
            return json(response, 200, store.getState(authenticated.id));
          }
          if (url.pathname === '/api/miniapp/state' && request.method === 'PUT') {
            const input = await body(request);
            if (!Number.isSafeInteger(input.revision) || input.revision < 0) throw error('Invalid shop revision.', 400);
            return json(response, 200, store.saveState(authenticated.id, validateShopState(input.state), input.revision, now()));
          }
          if (url.pathname === '/api/miniapp/feedback' && request.method === 'POST') {
            const input = await body(request);
            if (typeof input.message !== 'string' || !input.message.trim() || input.message.length > 2000) throw error('Enter your feedback (up to 2000 characters).', 400);
            store.feedback(authenticated.id, input.message.trim(), now());
            return json(response, 201, { saved: true });
          }
          throw error('Not found.', 404);
        }
        if (url.pathname === '/api/telegram/register' && request.method === 'POST') {
          if (!bot.status().ready) throw error('Telegram bot is not ready. Finish server setup first.', 503);
          return json(response, 201, store.createShop());
        }
        if (url.pathname.startsWith('/api/documents/') && request.method === 'POST') {
          const input = await body(request);
          const kind = url.pathname.split('/').pop();
          let snapshot;
          if (authenticated?.owner_id) {
            const saved = store.getState(authenticated.id);
            snapshot = validateSnapshot(saved.state);
            if (kind === 'invoice') {
              if (typeof input.saleId !== 'string') throw error('Choose one order.', 400);
              snapshot.sales = snapshot.sales.filter(sale => sale.id === input.saleId);
            }
          } else snapshot = validateSnapshot(input.snapshot);
          let model;
          if (kind === 'invoice') {
            if (snapshot.sales.length !== 1) throw error('Choose one order to create an invoice.', 400);
            model = invoiceDocument(snapshot.shop, snapshot.sales[0], REPORT_TIME_ZONE);
          } else if (kind === 'daily' || kind === 'weekly') {
            model = reportDocument(snapshot.shop, snapshot.sales, snapshot.expenses, kind,
              dateInZone(now(), REPORT_TIME_ZONE), snapshot.telegram.reportLanguage, now().toISOString(), REPORT_TIME_ZONE);
          } else throw error('Document not found.', 404);
          const buffer = await renderPdf(model);
          if (input.nativeDownload && authenticated?.owner_id && publicAppUrl) {
            if (downloads.size >= 100) throw error('Too many pending downloads. Try again shortly.', 429);
            const key = `${secret()}.pdf`;
            const filename = `kamrai-${kind}.pdf`;
            downloads.set(key, { filename, buffer, expires: Date.now() + 5 * 60000 });
            return json(response, 200, { url: `${publicAppUrl.replace(/\/$/, '')}/api/documents/download/${key}`, filename });
          }
          response.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename="kamrai-${kind}.pdf"`, 'X-Content-Type-Options': 'nosniff' });
          return response.end(buffer);
        }
        const shop = authenticated;
        if (!shop) throw error('Reconnect your shop from this browser.', 401);
        if (url.pathname === '/api/telegram/status' && request.method === 'GET') return json(response, 200, status(shop));
        if (url.pathname === '/api/telegram/sync' && request.method === 'PUT') {
          if (shop.owner_id) throw error('Save account data before requesting a report.', 409);
          store.sync(shop.id, validateSnapshot(await body(request)), now());
          return json(response, 200, status(store.get(shop.id)));
        }
        if (url.pathname === '/api/telegram/connect' && request.method === 'POST') {
          const config = bot.status();
          if (!config.ready) throw error('Telegram bot is unavailable. Try again shortly.', 503);
          if (!shop.snapshot) throw error('Sync your shop before connecting.', 409);
          if (shop.owner_id) {
            await bot.connectOwner(shop);
            return json(response, 200, status(store.get(shop.id)));
          }
          if (shop.chat_id) throw error('Disconnect the current Telegram account before reconnecting.', 409);
          const token = store.pair(shop.id, now());
          return json(response, 200, { url: `https://t.me/${config.botUsername}?start=${token}`, expiresIn: 600 });
        }
        if (url.pathname === '/api/telegram/disconnect' && request.method === 'POST') {
          store.disconnect(shop.id);
          return json(response, 200, status(store.get(shop.id)));
        }
        if (url.pathname === '/api/telegram/send' && request.method === 'POST') {
          if (!bot.status().ready) throw error('Telegram bot is unavailable. Try again shortly.', 503);
          if (Date.now() - (manualReports.get(shop.id) || 0) < 15000) throw error('Wait 15 seconds before sending another report.', 429);
          manualReports.set(shop.id, Date.now());
          await bot.sendReport(shop);
          return json(response, 200, { sent: true });
        }
        if (['/api/telegram/weekly', '/api/telegram/daily-pdf', '/api/telegram/invoice'].includes(url.pathname) && request.method === 'POST') {
          if (!bot.status().ready) throw error('Telegram bot is unavailable. Try again shortly.', 503);
          if (Date.now() - (manualReports.get(shop.id) || 0) < 15000) throw error('Wait 15 seconds before sending another report.', 429);
          manualReports.set(shop.id, Date.now());
          if (url.pathname.endsWith('/invoice')) {
            const input = await body(request);
            if (typeof input.saleId !== 'string') throw error('Choose an order.', 400);
            await bot.sendInvoice(shop, input.saleId);
          } else await bot.sendReport(shop, url.pathname.endsWith('/weekly') ? 'weekly' : 'daily', true);
          return json(response, 200, { sent: true });
        }
        throw error('Not found.', 404);
      }
      if (!['GET', 'HEAD'].includes(request.method)) throw error('Method not allowed.', 405);
      const pathname = decodeURIComponent(url.pathname);
      let file = resolve(distDir, `.${pathname}`);
      if (!file.startsWith(distDir + sep) && file !== distDir) throw error('Not found.', 404);
      if (!existsSync(file) || !statSync(file).isFile()) {
        if (extname(pathname)) throw error('Not found.', 404);
        file = resolve(distDir, 'index.html');
      }
      if (!existsSync(file)) throw error('Build the app with npm run build, or use npm run dev.', 404);
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
        '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };
      response.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
      if (request.method === 'HEAD') response.end();
      else createReadStream(file).pipe(response);
    } catch (err) {
      // Unexpected exceptions must not expose credentials, filesystem paths, or request bodies.
      json(response, err.status || 500, { error: err.status ? err.message : 'Server unavailable. Please try again.',
        ...(err.code && err.status ? { code: err.code } : {}) });
    }
  });
  server.on('close', () => clearInterval(rateCleanup));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // Fail early for a misspelled IANA timezone.
  new Intl.DateTimeFormat('en', { timeZone: REPORT_TIME_ZONE }).format();
  const dataDir = resolve(process.env.DATA_DIR || 'data');
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const store = createStore(resolve(dataDir, 'kamrai.sqlite'));
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const publicAppUrl = process.env.PUBLIC_APP_URL || '';
  const miniAppOnly = process.env.MINI_APP_ONLY === 'true';
  const pilotInviteCode = process.env.PILOT_INVITE_CODE || '';
  const postgresDocuments = createPostgresDocuments({ url: process.env.SUPABASE_URL, anonKey: process.env.SUPABASE_ANON_KEY });
  if (miniAppOnly && !postgresDocuments && (!token || pilotInviteCode.length < 12)) throw new Error('Set the bot token and a private pilot invitation code of at least 12 characters.');
  if (publicAppUrl && !/^https:\/\/[^/]+/.test(publicAppUrl)) throw new Error('PUBLIC_APP_URL must use HTTPS.');
  const botApi = token ? telegramApi(token) : null;
  // Capture to Entries needs the service role (bot-only capture_* functions and the private photo bucket)
  // plus Claude credentials (ANTHROPIC_API_KEY on Railway). The PDF gateway above keeps using the owner's JWT.
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const captureFactory = postgresDocuments && token && serviceKey ? ({ api, appLink, menuButton }) => createCapture({
    api, appLink, menuButton,
    store: createSupabaseCaptureStore({ url: process.env.SUPABASE_URL, serviceKey }),
    download: telegramPhotoDownloader(token, api),
    extract: createExtractor({ model: process.env.CAPTURE_MODEL || undefined, effort: process.env.CAPTURE_EFFORT || undefined }),
  }) : null;
  // Main menu: read-only figures through the bot-only bot_menu function (same service role as capture).
  const menuStore = postgresDocuments && token && serviceKey ? createSupabaseMenuStore({ url: process.env.SUPABASE_URL, serviceKey }) : null;
  const bot = createBot({ store, api: botApi, publicAppUrl, cloud: Boolean(postgresDocuments), createCapture: captureFactory, menuStore });
  const captureNotice = createCaptureNotice({ url: process.env.SUPABASE_URL, anonKey: process.env.SUPABASE_ANON_KEY });
  const server = createApp({ store, bot, botToken: token, pilotInviteCode, miniAppOnly, publicAppUrl, postgresDocuments, botApi, captureNotice });
  server.listen(Number(process.env.PORT || 3001), process.env.HOST || '127.0.0.1', () => {
    console.log('Kamrai report server started.');
    if (!token) console.log('Telegram is not configured. Add TELEGRAM_BOT_TOKEN to .env and restart.');
    console.log(captureFactory ? 'Notebook capture is on.' : 'Notebook capture is off (needs Supabase cloud settings and SUPABASE_SERVICE_ROLE_KEY).');
    console.log(menuStore ? 'Bot main menu is on.' : 'Bot main menu is off (needs Supabase cloud settings and SUPABASE_SERVICE_ROLE_KEY).');
    bot.start();
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    void bot.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
