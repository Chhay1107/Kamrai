// Capture to Entries, bot side: one notebook photo -> private copy -> AI draft -> summary with a "Review" button.
// Nothing here saves sales or expenses: the owner confirms the draft in the Mini App (capture_save).
// Logs carry fixed codes only: never chat ids, names, photo bytes or AI output.
import { createHash } from 'node:crypto';
import { CaptureError } from './capture-extract.mjs';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_JOBS = 3;

const TEXT = {
  en: {
    reading: 'Reading your page… this can take up to a minute.',
    found: n => `I found ${n} ${n === 1 ? 'entry' : 'entries'} on this page:`,
    sales: (n, totals) => `• ${n} ${n === 1 ? 'sale' : 'sales'}${totals ? `: ${totals}` : ''}`,
    expenses: (n, totals) => `• ${n} ${n === 1 ? 'expense' : 'expenses'}${totals ? `: ${totals}` : ''}`,
    unsorted: n => `• ${n} to sort (sale or expense?)`,
    toCheck: n => `${n} ${n === 1 ? 'needs' : 'need'} checking. They are marked in the list.`,
    checkAll: 'Please check them against your page.',
    notSaved: 'Nothing is saved until you review and confirm.',
    review: 'Review entries',
    waiting: n => `You already sent this page. ${n} ${n === 1 ? 'entry is' : 'entries are'} waiting for your review.`,
    saved: 'This page is already saved. It will not be added twice.',
    viewSaved: 'View saved entries',
    stillReading: 'I am still reading this page. The result will arrive here.',
    closed: 'You already sent this page and closed it. To try again, take a new photo.',
    empty: 'I could not find any sales or expenses on this page. Send a clear photo of one notebook page.',
    unreadable: 'This photo is too hard to read. Take it again in good light, with the page flat and fully in the frame.',
    failed: 'Sorry, I could not read the page right now. Please send the same photo again in a minute.',
    unavailable: 'Reading notebook photos is not available right now. Please try again later.',
    busy: 'I am still reading your last page. Send the next one when I reply.',
    crowded: 'Many pages are being read right now. Please send yours again in a minute.',
    album: 'Please send one page at a time, as a single photo.',
    document: 'Please send the page as a photo, not as a file.',
    setup: 'Open Kamrai and finish setting up your shop first. Then send the photo again.',
    open: 'Open Kamrai',
    savedCount: n => `Saved ${n} ${n === 1 ? 'entry' : 'entries'} from your notebook page:`,
    savedDates: 'They are recorded on the dates written in your notebook.',
  },
  km: {
    reading: 'កំពុងអានទំព័ររបស់អ្នក… អាចចំណាយពេលរហូតដល់មួយនាទី។',
    found: n => `ខ្ញុំបានរកឃើញ ${n} កំណត់ត្រា នៅលើទំព័រនេះ៖`,
    sales: (n, totals) => `• ការលក់ ${n}${totals ? `៖ ${totals}` : ''}`,
    expenses: (n, totals) => `• ការចំណាយ ${n}${totals ? `៖ ${totals}` : ''}`,
    unsorted: n => `• ${n} មិនទាន់ដឹងថាជាការលក់ ឬការចំណាយ`,
    toCheck: n => `${n} ត្រូវពិនិត្យ។ វាមានសញ្ញាសម្គាល់នៅក្នុងបញ្ជី។`,
    checkAll: 'សូមផ្ទៀងផ្ទាត់ជាមួយទំព័ររបស់អ្នក។',
    notSaved: 'មិនទាន់រក្សាទុកអ្វីទេ រហូតដល់អ្នកពិនិត្យ និងបញ្ជាក់។',
    review: 'ពិនិត្យកំណត់ត្រា',
    waiting: n => `អ្នកបានផ្ញើទំព័រនេះរួចហើយ។ មាន ${n} កំណត់ត្រា កំពុងរង់ចាំការពិនិត្យរបស់អ្នក។`,
    saved: 'ទំព័រនេះត្រូវបានរក្សាទុករួចហើយ។ វានឹងមិនត្រូវបានបញ្ចូលពីរដងទេ។',
    viewSaved: 'មើលកំណត់ត្រាដែលបានរក្សាទុក',
    stillReading: 'ខ្ញុំកំពុងអានទំព័រនេះ។ លទ្ធផលនឹងផ្ញើមកទីនេះ។',
    closed: 'អ្នកបានផ្ញើទំព័រនេះរួចហើយ ហើយបានបិទវា។ ដើម្បីសាកល្បងម្តងទៀត សូមថតរូបថ្មី។',
    empty: 'ខ្ញុំរកមិនឃើញការលក់ ឬការចំណាយនៅលើទំព័រនេះទេ។ សូមផ្ញើរូបថតច្បាស់ៗ នៃទំព័រសៀវភៅមួយ។',
    unreadable: 'រូបថតនេះពិបាកអានពេក។ សូមថតម្តងទៀតក្នុងពន្លឺល្អ ដាក់ទំព័រឲ្យរាបស្មើ ហើយឲ្យឃើញទំព័រទាំងមូល។',
    failed: 'សូមអភ័យទោស ខ្ញុំមិនអាចអានទំព័រនេះបានទេឥឡូវនេះ។ សូមផ្ញើរូបថតដដែលម្តងទៀត បន្ទាប់ពីមួយនាទី។',
    unavailable: 'មុខងារអានរូបថតសៀវភៅ មិនអាចប្រើបានទេឥឡូវនេះ។ សូមសាកល្បងម្តងទៀតពេលក្រោយ។',
    busy: 'ខ្ញុំកំពុងអានទំព័រមុនរបស់អ្នក។ សូមផ្ញើទំព័របន្ទាប់ ពេលខ្ញុំឆ្លើយតប។',
    crowded: 'មានទំព័រច្រើនកំពុងត្រូវបានអាន។ សូមផ្ញើម្តងទៀតបន្ទាប់ពីមួយនាទី។',
    album: 'សូមផ្ញើម្តងមួយទំព័រ ជារូបថតតែមួយ។',
    document: 'សូមផ្ញើទំព័រជារូបថត មិនមែនជាឯកសារទេ។',
    setup: 'សូមបើក កម្រៃ ហើយរៀបចំហាងរបស់អ្នកឲ្យរួចជាមុនសិន។ បន្ទាប់មកផ្ញើរូបថតម្តងទៀត។',
    open: 'បើក កម្រៃ',
    savedCount: n => `បានរក្សាទុក ${n} កំណត់ត្រា ពីទំព័រសៀវភៅរបស់អ្នក៖`,
    savedDates: 'កំណត់ត្រាទាំងនេះត្រូវបានកត់ទុកតាមកាលបរិច្ឆេទដែលសរសេរក្នុងសៀវភៅរបស់អ្នក។',
  },
};

export function formatMinor(minor, currency) {
  return currency === 'USD' ? `$${(minor / 100).toFixed(2)}` : `${minor.toLocaleString('en-US')} ៛`;
}

/** Sum per currency of the amounts the AI read; rows without an amount are left out (they are flagged). */
function totals(entries) {
  const sums = new Map();
  for (const e of entries) if (e.currency && Number.isSafeInteger(e.amount_minor)) sums.set(e.currency, (sums.get(e.currency) ?? 0) + e.amount_minor);
  return [...sums].map(([currency, minor]) => formatMinor(minor, currency)).join(' + ');
}

/** The result message for a ready draft. Totals are what was read, before the owner's review. */
export function summaryText(entries, lang) {
  const t = TEXT[lang] ?? TEXT.km;
  const sales = entries.filter(e => e.type === 'sale'), expenses = entries.filter(e => e.type === 'expense');
  const unsorted = entries.length - sales.length - expenses.length;
  const toCheck = entries.filter(e => e.needs_review?.length).length;
  return [
    t.found(entries.length),
    ...(sales.length ? [t.sales(sales.length, totals(sales))] : []),
    ...(expenses.length ? [t.expenses(expenses.length, totals(expenses))] : []),
    ...(unsorted ? [t.unsorted(unsorted)] : []),
    '',
    toCheck ? t.toCheck(toCheck) : t.checkAll,
    t.notSaved,
  ].join('\n');
}

/** The bot's message after the owner saved a page (capture_save result). */
export function savedText(result, lang) {
  const t = TEXT[lang] ?? TEXT.km;
  const sums = type => Object.entries(result.totals ?? {})
    .filter(([currency, v]) => ['USD', 'KHR'].includes(currency) && Number.isSafeInteger(v?.[type]) && v[type] > 0)
    .map(([currency, v]) => formatMinor(v[type], currency)).join(' + ');
  return [
    t.savedCount(result.saved),
    ...(result.sales ? [t.sales(result.sales, sums('sales_minor'))] : []),
    ...(result.expenses ? [t.expenses(result.expenses, sums('expenses_minor'))] : []),
    '',
    t.savedDates,
  ].join('\n');
}
export const openAppLabel = lang => (TEXT[lang] ?? TEXT.km).open;

const languageOf = (ctx, from) => ctx?.language === 'en' || ctx?.language === 'km' ? ctx.language
  : String(from?.language_code ?? '').startsWith('en') ? 'en' : 'km';

/**
 * @param api       Telegram Bot API caller (telegramApi)
 * @param store     capture store: context, begin, uploadPhoto, setPhoto, finish
 * @param extract   createExtractor() result
 * @param download  (fileId) -> Uint8Array, in memory only
 * @param appLink   (go) -> Mini App URL, or null when no public app URL is set
 * @param menuButton (lang) -> "Main Menu" inline button added under every final reply, or null (no bot menu)
 */
export function createCapture({ api, store, extract, download, appLink, menuButton = null }) {
  const running = new Set();          // chats with a page being read (one at a time per chat)
  const albums = new Map();           // media_group_id -> time first seen (answer an album once)
  const languages = new Map();        // chat -> language the bot menu is in, while a page is read
  const button = (text, go) => appLink ? [{ text, web_app: { url: appLink(go) } }] : null;
  /** Sends a reply. Final replies (all but "reading…") get the Main Menu button when the bot has a menu. */
  const say = (chatId, text, row = null, final = true, lang = languages.get(chatId) ?? 'km') => {
    const rows = [row, final && menuButton ? [menuButton(lang)] : null].filter(Boolean);
    return api('sendMessage', { chat_id: chatId, text, ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) });
  };

  /** True when the message is for Capture to Entries (a photo or an image file). `job` resolves when done.
   *  `hint` is the bot menu's language, used until the shop's own language is known. */
  function handle(message, hint = null) {
    const chatId = message.chat.id;
    const photo = Array.isArray(message.photo) && message.photo.length ? message.photo : null;
    const imageFile = message.document && /^image\//.test(message.document.mime_type ?? '');
    if (!photo && !imageFile) return { handled: false };
    const lang = hint === 'en' || hint === 'km' ? hint : languageOf(null, message.from);
    if (message.media_group_id) {
      const now = Date.now();
      for (const [id, at] of albums) if (now - at > 10 * 60000) albums.delete(id);
      if (albums.has(message.media_group_id)) return { handled: true, job: Promise.resolve() };
      albums.set(message.media_group_id, now);
      return { handled: true, job: say(chatId, TEXT[lang].album, null, true, lang) };
    }
    if (imageFile) return { handled: true, job: say(chatId, TEXT[lang].document, null, true, lang) };
    if (running.has(chatId)) return { handled: true, job: say(chatId, TEXT[lang].busy, null, true, lang) };
    if (running.size >= MAX_JOBS) return { handled: true, job: say(chatId, TEXT[lang].crowded, null, true, lang) };
    running.add(chatId);
    languages.set(chatId, lang);
    const job = read(message, photo.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a)))
      .catch(error => {
        // Database or Telegram trouble: tell the owner to resend (a stuck import can be retried after 5 minutes).
        console.error(`Notebook capture failed (${error.code || 'unavailable'}).`);
        return say(chatId, TEXT[languages.get(chatId) ?? lang].failed).catch(() => {});
      })
      .finally(() => { running.delete(chatId); languages.delete(chatId); });
    return { handled: true, job };
  }

  async function read(message, size) {
    const chatId = message.chat.id;
    const ctx = await store.context(message.from.id);
    const lang = ctx?.language === 'en' || ctx?.language === 'km' ? ctx.language : languages.get(chatId) ?? languageOf(null, message.from);
    languages.set(chatId, lang);
    const t = TEXT[lang];
    if (!ctx?.shop_id) return say(chatId, t.setup, button(t.open, 'home'));
    if (size.file_size > MAX_PHOTO_BYTES) return say(chatId, t.unreadable);

    let image;
    try { image = await download(size.file_id); }
    catch { return say(chatId, t.failed); }
    try {
      const sha256 = createHash('sha256').update(image).digest('hex');
      const begun = await store.begin({ userId: ctx.user_id, shopId: ctx.shop_id, fileUniqueId: size.file_unique_id, sha256 });
      if (begun.duplicate) {
        if (begun.status === 'ready') return say(chatId, t.waiting(begun.entry_count), button(t.review, `capture:${begun.import_id}`));
        // Already saved: say what was saved (from capture_save's stored result) and open the saved page.
        if (begun.status === 'completed') return say(chatId, begun.result ? `${t.saved}\n\n${savedText(begun.result, lang)}` : t.saved,
          button(t.viewSaved, `capture:${begun.import_id}`));
        if (begun.status === 'processing') return say(chatId, t.stillReading);
        if (begun.status === 'empty') return say(chatId, t.empty);
        return say(chatId, t.closed);
      }
      const importId = begun.import_id;
      await say(chatId, t.reading, null, false);
      // Private copy for the review screen. Reading continues without it if storage fails.
      try {
        const path = `${ctx.shop_id}/${importId}.jpg`;
        await store.uploadPhoto(path, image);
        await store.setPhoto(importId, path);
      } catch { console.error('Notebook photo not stored (storage_unavailable).'); }

      let result;
      try {
        result = await extract({ image, businessDate: ctx.business_date, baseCurrency: ctx.base_currency });
      } catch (error) {
        const code = error instanceof CaptureError ? error.code : 'ai_unavailable';
        const imageProblem = code === 'image_unsupported' || code === 'image_too_large';
        await store.finish({ importId, status: imageProblem ? 'unreadable' : 'failed', extracted: null, model: null, usage: null, errorCode: code });
        console.error(`Notebook reading failed (${code}${error.detail ? `, ${error.detail}` : ''}).`);
        return say(chatId, imageProblem ? t.unreadable : code === 'ai_not_configured' ? t.unavailable : t.failed);
      }
      const status = await store.finish({ importId, status: result.status, extracted: result.extracted, model: result.model, usage: result.usage, errorCode: null });
      if (status !== result.status) return say(chatId, status === 'completed' ? t.saved : t.closed);
      if (status === 'ready') return say(chatId, summaryText(result.extracted.entries, lang), button(t.review, `capture:${importId}`));
      return say(chatId, status === 'empty' ? t.empty : t.unreadable);
    } finally {
      image.fill(0);
    }
  }

  return { handle, busy: () => running.size };
}
