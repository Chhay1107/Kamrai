// Typed data layer for the Mini App: Supabase calls + an offline queue for sales.
//
// Call configureDb(createClient<Database>(url, anonKey)) once at startup (after login, set the
// session returned by the telegram-auth function: client.auth.setSession / global headers).
//
// Offline rule: createSale() writes the sale (with its client-generated UUID) to IndexedDB FIRST,
// then tries to send it. If the network is down it stays queued and flushQueue() resends the SAME
// UUID later; create_sale() is idempotent on that UUID, so a retry can never double-count a sale.
import Dexie, { type Table } from 'dexie';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables, TablesInsert } from './database.types.ts';

export type Currency = 'USD' | 'KHR';
export type PaymentMethod = 'cash' | 'khqr' | 'other';
export type Item = Tables<'items'>;
export type Sale = Tables<'sales'>;
export type DailySummaryRow = Database['public']['Functions']['daily_summary']['Returns'][number];
export type CashClosing = Tables<'cash_closings'>;
type Client = SupabaseClient<Database>;

export interface SaleLineInput {
  itemId?: string;           // catalogue item; omit for a custom line
  name?: string;             // required for a custom line
  qty: number;
  unitPriceMinor?: number;   // override (discount); required for a custom line
  unitCostMinor?: number;    // custom line only
}

export interface CreateSaleInput {
  id?: string;               // client UUID; generated if omitted. Reuse it to retry.
  shopId: string;
  currency: Currency;
  exchangeRate: number;      // riel per USD, saved on the sale
  paymentMethod: PaymentMethod;
  lines: SaleLineInput[];
  currencyPaid?: Currency;
  paidMinor?: number;
  changeCurrency?: Currency;
  changeMinor?: number;
  createdAt?: string;        // ISO time the sale happened on the device (defaults to now)
  note?: string;
}

export type CreateSaleResult =
  | { status: 'synced'; sale: Sale }
  | { status: 'queued'; id: string; error: string }     // network problem: will be retried
  | { status: 'rejected'; id: string; error: string };  // server said no (e.g. unknown item): not retried

export class DbError extends Error {
  code?: string;
  constructor(message: string, code?: string) { super(message); this.name = 'DbError'; this.code = code; }
}

// ------------------------------------------------------------------ setup

let client: Client | undefined;
let queue: SaleQueue | undefined;

export function configureDb(c: Client, opts: { queueName?: string } = {}): void {
  client = c;
  queue = new SaleQueue(opts.queueName);
}

function sb(): Client {
  if (!client) throw new Error('configureDb() has not been called');
  return client;
}
function q(): SaleQueue {
  if (!queue) throw new Error('configureDb() has not been called');
  return queue;
}

function check<T>(res: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new DbError(res.error.message, res.error.code);
  return res.data as T;
}

// ------------------------------------------------------------------ offline queue

export interface QueuedSale {
  id: string;                  // = sale UUID
  input: CreateSaleInput & { id: string; createdAt: string };
  queuedAt: number;
  attempts: number;
  status: 'pending' | 'failed';
  lastError?: string;
}

class SaleQueue extends Dexie {
  sales!: Table<QueuedSale, string>;
  constructor(name = 'kamrai-queue') {
    super(name);
    this.version(1).stores({ sales: 'id, status, queuedAt' });
  }
}

/** Errors worth retrying later (no connection, gateway/server trouble, expired JWT). Everything else is a real rejection. */
export function isRetryable(error: { code?: string; message?: string } | null | undefined): boolean {
  const code = error?.code;
  if (!code) return true;                                   // fetch failed / non-JSON gateway error
  return code.startsWith('08') || code.startsWith('53') || code.startsWith('57') ||
    code === '40001' || code === '40P01' || code.startsWith('PGRST3');
}

/** The exact `create_sale` RPC payload. Shared by the tap flow and the Telegram voice bot (one code path). */
export function createSaleRpcArgs(s: CreateSaleInput & { id: string }) {
  return {
    p_id: s.id,
    p_shop_id: s.shopId,
    p_currency: s.currency,
    p_exchange_rate: s.exchangeRate,
    p_payment_method: s.paymentMethod,
    p_lines: s.lines.map((l) => ({
      item_id: l.itemId, name: l.name, qty: l.qty,
      unit_price_minor: l.unitPriceMinor, unit_cost_minor: l.unitCostMinor,
    })),
    p_currency_paid: s.currencyPaid, p_paid_minor: s.paidMinor,
    p_change_currency: s.changeCurrency, p_change_minor: s.changeMinor,
    p_created_at: s.createdAt, p_note: s.note,
  };
}

async function sendQueued(row: QueuedSale): Promise<CreateSaleResult> {
  let res: Awaited<ReturnType<ReturnType<typeof sb>['rpc']>>;
  try {
    res = await sb().rpc('create_sale', createSaleRpcArgs(row.input));
  } catch (e) {                                              // fetch threw: offline
    res = { data: null, error: { message: e instanceof Error ? e.message : 'network error', code: '' } } as typeof res;
  }
  if (!res.error) {
    await q().sales.delete(row.id);
    return { status: 'synced', sale: res.data as unknown as Sale };
  }
  const message = res.error.message;
  if (isRetryable(res.error)) {
    await q().sales.update(row.id, { attempts: row.attempts + 1, lastError: message });
    return { status: 'queued', id: row.id, error: message };
  }
  await q().sales.update(row.id, { attempts: row.attempts + 1, lastError: message, status: 'failed' });
  return { status: 'rejected', id: row.id, error: message };
}

let flushing: Promise<FlushResult> | undefined;
export interface FlushResult { synced: number; rejected: number; pending: number }

/** Sends queued sales oldest-first. Stops at the first network failure. Safe to call any time. */
export function flushQueue(): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = (async () => {
    let synced = 0, rejected = 0;
    const rows = await q().sales.where('status').equals('pending').sortBy('queuedAt');
    for (const row of rows) {
      const r = await sendQueued(row);
      if (r.status === 'synced') synced++;
      else if (r.status === 'rejected') rejected++;
      else break;                                            // still offline: keep order, try later
    }
    const pending = await q().sales.where('status').equals('pending').count();
    return { synced, rejected, pending };
  })().finally(() => { flushing = undefined; });
  return flushing;
}

export const listQueuedSales = (): Promise<QueuedSale[]> => q().sales.orderBy('queuedAt').toArray();
export const discardQueuedSale = (id: string): Promise<void> => q().sales.delete(id);

/** Retry on reconnect and every `intervalMs`. Returns a stop function. */
export function startQueueSync(intervalMs = 30_000): () => void {
  const run = () => { void flushQueue().catch(() => undefined); };
  const timer = setInterval(run, intervalMs);
  globalThis.addEventListener?.('online', run);
  run();
  return () => { clearInterval(timer); globalThis.removeEventListener?.('online', run); };
}

// ------------------------------------------------------------------ API

export async function createSale(input: CreateSaleInput): Promise<CreateSaleResult> {
  const prepared = {
    ...input,
    id: input.id ?? crypto.randomUUID(),
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
  const existing = await q().sales.get(prepared.id);
  const row: QueuedSale = existing ?? { id: prepared.id, input: prepared, queuedAt: Date.now(), attempts: 0, status: 'pending' };
  if (!existing) await q().sales.put(row);                    // durable before any network call
  else if (existing.status === 'failed') await q().sales.update(row.id, { status: 'pending' });
  return sendQueued({ ...row, status: 'pending' });
}

export async function voidSale(saleId: string, reason?: string): Promise<Sale> {
  return check(await sb().rpc('void_sale', { p_sale_id: saleId, p_reason: reason })) as unknown as Sale;
}

export async function listItems(shopId: string, opts: { includeInactive?: boolean } = {}): Promise<Item[]> {
  let query = sb().from('items').select('*').eq('shop_id', shopId).order('name');
  if (!opts.includeInactive) query = query.eq('active', true);
  return check(await query);
}

export async function upsertItem(item: TablesInsert<'items'>): Promise<Item> {
  return check(await sb().from('items').upsert(item).select().single());
}

export async function closeDay(
  shopId: string, date: string, countedUsdMinor: number, countedKhrMinor: number, note?: string,
): Promise<CashClosing> {
  return check(await sb().rpc('close_day', {
    p_shop_id: shopId, p_date: date, p_counted_usd_minor: countedUsdMinor,
    p_counted_khr_minor: countedKhrMinor, p_note: note,
  })) as unknown as CashClosing;
}

export async function getDailySummary(shopId: string, date: string): Promise<DailySummaryRow[]> {
  return check(await sb().rpc('daily_summary', { p_shop_id: shopId, p_date: date }));
}

/** Today's date in Phnom Penh as YYYY-MM-DD (what the server uses as the business day). */
export function phnomPenhToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(now);
}

// ------------------------------------------------------------------ voice entry (Mini App side)

export type VoiceEntry = Tables<'voice_entries'>;

/** The draft the bot created; the sell screen pre-fills from `parsed.lines`. */
export async function getVoiceDraft(entryId: string): Promise<VoiceEntry | null> {
  return check(await sb().from('voice_entries').select('*').eq('id', entryId).maybeSingle());
}

/**
 * Call after the owner saved the pre-filled sale. `corrected` = it differs from the draft.
 * Returns the entry's resulting status ('edited', or 'confirmed' if it was already confirmed in the chat).
 */
export async function markVoiceEntryEdited(entryId: string, corrected: boolean, saleId?: string): Promise<string> {
  return check(await sb().rpc('voice_resolve_in_app', { p_entry_id: entryId, p_corrected: corrected, p_sale_id: saleId })) as unknown as string;
}
