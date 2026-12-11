import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceBot, type VoiceContext, type VoiceEntryRow, type VoiceStore, type StoredDraft } from './bot.ts';
import type { SttProvider } from './stt.ts';

const USER = '00000000-0000-0000-0000-0000000000a1';
const SHOP = '00000000-0000-0000-0000-0000000000a2';
const ITEMS = [
  { id: 'i-coffee', name: 'Iced Coffee', aliases: ['កាហ្វេទឹកកក'], currency: 'USD' as const, price_minor: 250 },
  { id: 'i-croissant', name: 'Croissant', currency: 'USD' as const, price_minor: 150 },
];
const baseCtx = (over: Partial<VoiceContext> = {}): VoiceContext => ({
  user_id: USER, language: 'en', shop_id: SHOP, shop_name: 'Shop A', voice_enabled: true, exchange_rate: 4000, items: ITEMS, ...over,
});

/** In-memory store. createSale is idempotent on p_id exactly like the SQL function. */
function fakeStore(ctx: VoiceContext | null = baseCtx()) {
  const s = {
    ctx, entries: new Map<string, VoiceEntryRow>(), sales: new Map<string, any>(), saleCalls: 0, createFailure: false, n: 0,
  };
  const store: VoiceStore = {
    async context() { return s.ctx; },
    async createDraft(a) {
      const id = `00000000-0000-0000-0000-${String(++s.n).padStart(12, '0')}`;
      s.entries.set(id, { id, shop_id: a.shopId, user_id: a.userId, sale_id: null, status: 'draft', parsed: a.parsed, transcript: a.transcript });
      return id;
    },
    async getEntry(id) { return s.entries.get(id) ?? null; },
    async createSale(_u, args) {
      s.saleCalls++;
      await new Promise((r) => setTimeout(r, 1));            // let concurrent confirms interleave
      if (s.createFailure) throw new Error('db down');
      if (!s.sales.has(args.p_id)) s.sales.set(args.p_id, args);
    },
    async completeEntry(id, saleId) {
      const e = s.entries.get(id)!;
      if (e.status === 'draft') { e.status = 'confirmed'; e.sale_id = saleId; }
      return e.status;
    },
    async cancelEntry(id) {
      const e = s.entries.get(id)!;
      if (e.status === 'draft') e.status = 'cancelled';
      return e.status;
    },
  };
  return { s, store };
}

function harness(opts: { store?: VoiceStore; transcript?: string; sttFails?: boolean; downloadFails?: boolean } = {}) {
  const f = opts.store ? null : fakeStore();
  const store = opts.store ?? f!.store;
  const api: { method: string; payload: any }[] = [];
  const audio = new Uint8Array([9, 8, 7, 6, 5]);
  const log = { downloads: 0, transcribes: 0, disposed: 0 };
  const stt: SttProvider = {
    name: 'fake',
    async transcribe() {
      log.transcribes++;
      if (opts.sttFails) throw new Error('provider exploded');
      return { text: opts.transcript ?? 'two iced coffee, one croissant, cash', durationMs: 4200 };
    },
  };
  const bot = createVoiceBot('123:TEST', {
    store, stt, appUrl: 'https://app.test', newId: () => '11111111-1111-4111-8111-111111111111',
    async download() {
      log.downloads++;
      if (opts.downloadFails) throw new Error('nope');
      return { data: audio, mimeType: 'audio/ogg', dispose: () => { audio.fill(0); log.disposed++; } };
    },
  }, { botInfo: { id: 1, is_bot: true, first_name: 'K', username: 'k_bot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any });
  bot.api.config.use(async (_prev, method, payload) => {
    api.push({ method, payload });
    return { ok: true, result: method === 'answerCallbackQuery' ? true : { message_id: 5, date: 0, chat: { id: 1, type: 'private' }, text: '' } } as any;
  });
  let uid = 0;
  const from = { id: 1001, is_bot: false, first_name: 'Alice', language_code: 'en' };
  const chat = { id: 1001, type: 'private' as const };
  return {
    f, api, audio, log,
    sendVoice: (duration = 4) => bot.handleUpdate({ update_id: ++uid, message: { message_id: 10, date: 0, chat, from, voice: { file_id: 'F', file_unique_id: 'U', duration, mime_type: 'audio/ogg' } } } as any),
    tap: (data: string) => bot.handleUpdate({ update_id: ++uid, callback_query: { id: 'cb' + uid, from, chat_instance: 'ci', data, message: { message_id: 11, date: 0, chat, text: 'card' } } } as any),
    sent: () => api.filter((c) => c.method === 'sendMessage').map((c) => c.payload),
    edited: () => api.filter((c) => c.method === 'editMessageText').map((c) => c.payload.text as string),
  };
}
const buttons = (m: any): string[] => (m.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => b.callback_data ?? b.web_app?.url);

test('voice -> draft card with items, total from the items table, buttons; NOTHING is saved yet', async () => {
  const h = harness();
  await h.sendVoice();
  const [card] = h.sent();
  assert.match(card.text, /Draft sale — NOT saved yet/);
  assert.match(card.text, /2 × Iced Coffee — \$5\.00/);
  assert.match(card.text, /1 × Croissant — \$1\.50/);
  assert.match(card.text, /Total: \$6\.50/);
  assert.match(card.text, /Payment: Cash/);
  const b = buttons(card);
  assert.equal(b.length, 3);
  assert.match(b[0], /^v:c:/);
  assert.match(b[1], /^https:\/\/app\.test\/\?voice=/);
  assert.match(b[2], /^v:x:/);
  assert.equal(h.f!.s.saleCalls, 0, 'create_sale was not called');
  assert.equal(h.f!.s.sales.size, 0, 'no sale exists');
  const [entry] = [...h.f!.s.entries.values()];
  assert.equal(entry.status, 'draft');
  assert.equal(entry.transcript, 'two iced coffee, one croissant, cash');
  assert.equal(entry.parsed.sale_id, '11111111-1111-4111-8111-111111111111');
  assert.equal(entry.parsed.total_minor, 650);
});

test('Confirm saves exactly one sale through create_sale args built from item ids only (no prices from speech)', async () => {
  const h = harness();
  await h.sendVoice();
  const [id] = [...h.f!.s.entries.keys()];
  await h.tap(`v:c:${id}`);
  assert.equal(h.f!.s.sales.size, 1);
  const args = [...h.f!.s.sales.values()][0];
  assert.equal(args.p_id, '11111111-1111-4111-8111-111111111111');
  assert.equal(args.p_shop_id, SHOP);
  assert.equal(args.p_payment_method, 'cash');
  assert.equal(args.p_exchange_rate, 4000);
  assert.deepEqual(args.p_lines.map((l: any) => [l.item_id, l.qty, l.unit_price_minor]), [['i-coffee', 2, undefined], ['i-croissant', 1, undefined]]);
  const e = h.f!.s.entries.get(id)!;
  assert.equal(e.status, 'confirmed');
  assert.equal(e.sale_id, args.p_id);
  assert.match(h.edited().at(-1)!, /Saved\. Total \$6\.50/);
});

test('tapping Confirm twice (and concurrently) creates ONE sale', async () => {
  const h = harness();
  await h.sendVoice();
  const [id] = [...h.f!.s.entries.keys()];
  await h.tap(`v:c:${id}`);
  await h.tap(`v:c:${id}`);
  assert.equal(h.f!.s.sales.size, 1);
  assert.equal(h.f!.s.saleCalls, 1, 'second tap saw "confirmed" and did not even call create_sale');
  assert.match(h.edited().at(-1)!, /Already saved/);

  const h2 = harness();
  await h2.sendVoice();
  const [id2] = [...h2.f!.s.entries.keys()];
  await Promise.all([h2.tap(`v:c:${id2}`), h2.tap(`v:c:${id2}`), h2.tap(`v:c:${id2}`)]);
  assert.equal(h2.f!.s.sales.size, 1, 'racing taps still produce one sale (same UUID, idempotent create_sale)');
  assert.equal(h2.f!.s.entries.get(id2)!.status, 'confirmed');
});

test('a failed save keeps the draft and a retry works with the same UUID', async () => {
  const h = harness();
  await h.sendVoice();
  const [id] = [...h.f!.s.entries.keys()];
  h.f!.s.createFailure = true;
  await h.tap(`v:c:${id}`);
  assert.equal(h.f!.s.sales.size, 0);
  assert.equal(h.f!.s.entries.get(id)!.status, 'draft');
  assert.ok(h.api.some((c) => c.method === 'answerCallbackQuery' && /Could not save/.test(c.payload?.text ?? '')));
  h.f!.s.createFailure = false;
  await h.tap(`v:c:${id}`);
  assert.equal(h.f!.s.sales.size, 1);
});

test('Cancel marks the entry cancelled and later Confirm does nothing', async () => {
  const h = harness();
  await h.sendVoice();
  const [id] = [...h.f!.s.entries.keys()];
  await h.tap(`v:x:${id}`);
  assert.equal(h.f!.s.entries.get(id)!.status, 'cancelled');
  await h.tap(`v:c:${id}`);
  assert.equal(h.f!.s.sales.size, 0);
  assert.equal(h.f!.s.saleCalls, 0);
});

test('voice_enabled = false: short message, no download, no STT, no draft', async () => {
  const h = harness({ store: fakeStore(baseCtx({ voice_enabled: false, items: [] })).store });
  await h.sendVoice();
  assert.match(h.sent()[0].text, /not turned on.*Sell screen/);
  assert.deepEqual([h.log.downloads, h.log.transcribes], [0, 0]);
});

test('unknown user, no shop, too long, nothing recognised', async () => {
  let h = harness({ store: fakeStore(null).store });
  await h.sendVoice();
  assert.match(h.sent()[0].text, /Open Kamrai first/);
  h = harness({ store: fakeStore(baseCtx({ shop_id: null })).store });
  await h.sendVoice();
  assert.match(h.sent()[0].text, /not in a shop/);
  h = harness();
  await h.sendVoice(120);
  assert.match(h.sent()[0].text, /under 60 seconds/);
  assert.equal(h.log.downloads, 0);
  h = harness({ transcript: 'three green tea lattes' });
  await h.sendVoice();
  assert.match(h.sent()[0].text, /did not recognise any item/);
  assert.equal(h.f!.s.entries.size, 0);
});

test('unmatched words are shown on the card and not sold', async () => {
  const h = harness({ transcript: 'one croissant and two green tea lattes' });
  await h.sendVoice();
  const text = h.sent()[0].text;
  assert.match(text, /1 × Croissant/);
  assert.match(text, /Not understood \(not included\): two green tea lattes/);
  assert.match(text, /Total: \$1\.50/);
});

test('AUDIO is wiped after transcription, and also when transcription fails', async () => {
  const ok = harness();
  await ok.sendVoice();
  assert.equal(ok.log.disposed, 1);
  assert.deepEqual([...ok.audio], [0, 0, 0, 0, 0]);

  const bad = harness({ sttFails: true });
  await bad.sendVoice();
  assert.equal(bad.log.transcribes, 1);
  assert.equal(bad.log.disposed, 1, 'dispose ran even though STT threw');
  assert.deepEqual([...bad.audio], [0, 0, 0, 0, 0]);
  assert.match(bad.sent()[0].text, /could not process that audio/);
  assert.equal(bad.f!.s.entries.size, 0);
  assert.ok(!JSON.stringify(bad.sent()).includes('exploded'), 'provider error text is not shown to the user');
});

test('a draft cannot be confirmed by another user or in another shop', async () => {
  const h = harness();
  await h.sendVoice();
  const [id] = [...h.f!.s.entries.keys()];
  h.f!.s.ctx = baseCtx({ user_id: 'someone-else' });
  await h.tap(`v:c:${id}`);
  assert.equal(h.f!.s.saleCalls, 0);
  h.f!.s.ctx = baseCtx({ shop_id: 'other-shop' });
  await h.tap(`v:c:${id}`);
  assert.equal(h.f!.s.saleCalls, 0);
});

test('voice turned off between draft and Confirm blocks the sale', async () => {
  const h = harness();
  await h.sendVoice();
  const [id] = [...h.f!.s.entries.keys()];
  h.f!.s.ctx = baseCtx({ voice_enabled: false });
  await h.tap(`v:c:${id}`);
  assert.equal(h.f!.s.saleCalls, 0);
});

test('Khmer user gets Khmer replies; Khmer speech parses', async () => {
  const h = harness({ store: fakeStore(baseCtx({ language: 'km' })).store, transcript: 'កាហ្វេទឹកកក ពីរ ក្រូសង់ មួយ' });
  await h.sendVoice();
  const text = h.sent()[0].text as string;
  assert.match(text, /ការលក់ព្រាង/);
  assert.match(text, /2 × Iced Coffee/);
  assert.match(buttons(h.sent()[0])[0], /^v:c:/);
  assert.ok(h.sent()[0].reply_markup.inline_keyboard[0][0].text.includes('បញ្ជាក់'));
});
