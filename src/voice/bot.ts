// Telegram voice -> DRAFT sale -> explicit Confirm. grammY handlers with injected dependencies.
//
// Safety properties (each covered by bot.test.ts):
//  * nothing is written to `sales` until the owner taps Confirm;
//  * the sale UUID is minted with the draft, so Confirm (even tapped twice / concurrently) can only ever create ONE sale;
//  * the audio buffer is wiped right after transcription, also when transcription fails;
//  * only the transcript text is stored.
import { Bot, InlineKeyboard, type BotConfig } from 'grammy';
import { createSaleRpcArgs } from '../lib/db.ts';
import { buildDraft, type CatalogItem, type Currency, type Draft } from './draft.ts';
import { draftCard, langFromTelegram, messages, type Lang } from './messages.ts';
import { parseSale, type ParsedSale, type PaymentMethod } from './parse.ts';
import type { SttProvider } from './stt.ts';
import { formatMoney } from '../../supabase/functions/_shared/report.ts';

export interface VoiceContext {
  user_id: string; language: Lang;
  shop_id: string | null; shop_name?: string; voice_enabled?: boolean; exchange_rate?: number;
  items?: CatalogItem[];
}
export interface StoredDraft {
  lines: { itemId: string; qty: number }[]; payment: PaymentMethod | null; unmatched: string[];
  sale_id: string; currency: Currency; exchange_rate: number; total_minor: number;
}
export interface VoiceEntryRow {
  id: string; shop_id: string; user_id: string; sale_id: string | null;
  status: 'draft' | 'confirmed' | 'edited' | 'cancelled'; parsed: StoredDraft; transcript: string;
}

/** Everything the bot needs from the database (implemented over Supabase in store.ts; faked in tests). */
export interface VoiceStore {
  context(telegramId: number): Promise<VoiceContext | null>;
  createDraft(a: { userId: string; shopId: string; transcript: string; parsed: StoredDraft; sttProvider: string; audioMs: number }): Promise<string>;
  getEntry(id: string): Promise<VoiceEntryRow | null>;
  /** Calls create_sale AS the user (membership checked in SQL). Idempotent on args.p_id. */
  createSale(userId: string, args: ReturnType<typeof createSaleRpcArgs>): Promise<void>;
  completeEntry(entryId: string, saleId: string): Promise<string>;
  cancelEntry(entryId: string): Promise<string>;
}

export interface DownloadedAudio { data: Uint8Array; mimeType: string; dispose(): void | Promise<void> }

export interface VoiceBotDeps {
  store: VoiceStore;
  stt: SttProvider;
  download(fileId: string): Promise<DownloadedAudio>;
  appUrl?: string;                 // https URL of the Mini App, for the Edit button
  maxVoiceSeconds?: number;
  newId?: () => string;
}

const CONFIRM = /^v:c:([0-9a-f-]{36})$/;
const CANCEL = /^v:x:([0-9a-f-]{36})$/;

export function createVoiceBot(token: string, deps: VoiceBotDeps, config?: BotConfig<any>): Bot {
  const bot = new Bot(token, config);
  const maxSeconds = deps.maxVoiceSeconds ?? 60;
  const newId = deps.newId ?? (() => crypto.randomUUID());

  const keyboard = (entryId: string, lang: Lang, canConfirm: boolean) => {
    const t = messages(lang);
    const kb = new InlineKeyboard();
    if (canConfirm) kb.text(t.confirm, `v:c:${entryId}`);
    if (deps.appUrl) kb.webApp(t.edit, `${deps.appUrl.replace(/\/$/, '')}/?voice=${entryId}`);
    kb.text(t.cancel, `v:x:${entryId}`);
    return kb;
  };

  bot.on('message:voice', async (ctx) => {
    const from = ctx.from!;
    const fallbackLang = langFromTelegram(from.language_code);
    const voice = ctx.message.voice;

    const c = await deps.store.context(from.id);
    if (!c) return void (await ctx.reply(messages(fallbackLang).notRegistered));
    const lang = c.language;
    const t = messages(lang);
    if (!c.shop_id) return void (await ctx.reply(t.noShop));
    if (!c.voice_enabled) return void (await ctx.reply(t.voiceOff));       // flag off: no download, no STT
    if (voice.duration > maxSeconds) return void (await ctx.reply(t.tooLong(maxSeconds)));

    const items = c.items ?? [];
    const hints = items.flatMap((i) => [i.name, ...(i.aliases ?? [])]);

    let transcript: string;
    let audioMs: number;
    let audio: DownloadedAudio | undefined;
    try {
      audio = await deps.download(voice.file_id);
      const r = await deps.stt.transcribe(audio.data, audio.mimeType || voice.mime_type || 'audio/ogg', hints);
      transcript = r.text;
      audioMs = r.durationMs || voice.duration * 1000;
    } catch {
      return void (await ctx.reply(t.sttFailed));
    } finally {
      await audio?.dispose();                                              // audio is gone before anything else happens
    }
    if (!transcript.trim()) return void (await ctx.reply(t.heardNothing));

    const parsed: ParsedSale = parseSale(transcript, items);
    const draft: Draft | null = buildDraft(parsed, items, c.exchange_rate ?? 4100, newId());
    if (!draft) return void (await ctx.reply(t.nothingMatched(transcript)));

    const entryId = await deps.store.createDraft({
      userId: c.user_id, shopId: c.shop_id, transcript, sttProvider: deps.stt.name, audioMs,
      parsed: {
        lines: draft.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })), payment: draft.payment, unmatched: draft.unmatched,
        sale_id: draft.saleId, currency: draft.currency, exchange_rate: draft.exchangeRate, total_minor: draft.totalMinor,
      },
    });
    await ctx.reply(draftCard(draft, transcript, lang), { reply_markup: keyboard(entryId, lang, true) });
  });

  /** Shared checks for the two buttons. Returns null after answering the user if the tap is not allowed. */
  async function authorise(ctx: any, entryId: string) {
    const c = await deps.store.context(ctx.from.id);
    const t = messages(c?.language ?? langFromTelegram(ctx.from.language_code));
    const entry = await deps.store.getEntry(entryId);
    if (!c || !entry || entry.shop_id !== c.shop_id) { await ctx.answerCallbackQuery({ text: t.stale }); return null; }
    if (entry.user_id !== c.user_id) { await ctx.answerCallbackQuery({ text: t.notYours, show_alert: true }); return null; }
    return { c, t, entry };
  }
  const finish = async (ctx: any, text: string) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(text, { reply_markup: new InlineKeyboard() }).catch(() => undefined);   // drop the buttons
  };

  bot.callbackQuery(CONFIRM, async (ctx) => {
    const a = await authorise(ctx, ctx.match[1]);
    if (!a) return;
    const { c, t, entry } = a;
    if (entry.status === 'confirmed' || entry.status === 'edited') return void (await finish(ctx, t.alreadySaved));
    if (entry.status !== 'draft') return void (await finish(ctx, t.stale));
    if (!c.voice_enabled) return void (await finish(ctx, t.voiceOff));

    const d = entry.parsed;
    try {
      // Same RPC payload as the tap flow. No unit prices: create_sale reads them from `items`.
      await deps.store.createSale(c.user_id, createSaleRpcArgs({
        id: d.sale_id, shopId: entry.shop_id, currency: d.currency, exchangeRate: d.exchange_rate,
        paymentMethod: d.payment ?? 'cash', lines: d.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })),
      }));
      await deps.store.completeEntry(entry.id, d.sale_id);
    } catch {
      await ctx.answerCallbackQuery({ text: t.saveFailed, show_alert: true });   // draft stays; tapping again is safe
      return;
    }
    await finish(ctx, t.saved(formatMoney(d.currency, d.total_minor)));
  });

  bot.callbackQuery(CANCEL, async (ctx) => {
    const a = await authorise(ctx, ctx.match[1]);
    if (!a) return;
    const status = await deps.store.cancelEntry(a.entry.id);
    if (status === 'cancelled') return void (await finish(ctx, a.t.cancelled));
    return void (await finish(ctx, status === 'draft' ? a.t.stale : a.t.cannotCancelSaved));
  });

  return bot;
}
