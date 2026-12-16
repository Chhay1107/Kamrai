// Typed data layer for the Mini App: Supabase calls + an offline queue for sales.
//
// Call configureDb(createClient<Database>(url, anonKey)) once at startup (after login, set the
// session returned by the telegram-auth function: client.auth.setSession / global headers).
//
// Offline rule: createSale() writes the sale (with its client-generated UUID) to IndexedDB FIRST,
// then tries to send it. If the network is down it stays queued and flushQueue() resends the SAME
// UUID later; create_sale() is idempotent on that UUID, so a retry can never double-count a sale.
// Expenses use the same rule (addExpense / add_expense). Restock, cost and stock edits are online only.
// API contract: docs/IMPLEMENTATION_PLAN.md §4. Money is integer minor units; unknown cost is null, never 0.
import Dexie, { type Table } from 'dexie';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json, Tables, TablesInsert } from './database.types.ts';

export type Currency = 'USD' | 'KHR';
export type PaymentMethod = 'cash' | 'khqr' | 'other';
export type Item = Tables<'items'>;
export type Sale = Tables<'sales'>;
export type CashClosing = Tables<'cash_closings'>;
type Client = SupabaseClient<Database>;

export interface SaleLineInput {
  itemId?: string;           // catalogue item; omit for a custom line
  name?: string;             // required for a custom line
  qty: number;
  unitPriceMinor?: number;   // price override; required for a custom line
  unitCostMinor?: number;    // custom line only; omit when unknown (stored as null, never 0)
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
  discountMinor?: number;    // sale-level discount; the server splits it over lines (largest remainder)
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

export interface QueuedExpense {
  id: string;                  // = expense UUID
  input: AddExpenseInput & { id: string };
  queuedAt: number;
  attempts: number;
  status: 'pending' | 'failed';
  lastError?: string;
}

class SaleQueue extends Dexie {
  sales!: Table<QueuedSale, string>;
  expenses!: Table<QueuedExpense, string>;
  constructor(name = 'kamrai-queue') {
    super(name);
    this.version(1).stores({ sales: 'id, status, queuedAt' });
    this.version(2).stores({ sales: 'id, status, queuedAt', expenses: 'id, status, queuedAt' });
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
    p_discount_minor: s.discountMinor,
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

async function sendQueuedExpense(row: QueuedExpense): Promise<AddExpenseResult> {
  let res: Awaited<ReturnType<ReturnType<typeof sb>['rpc']>>;
  try {
    res = await sb().rpc('add_expense', addExpenseRpcArgs(row.input));
  } catch (e) {
    res = { data: null, error: { message: e instanceof Error ? e.message : 'network error', code: '' } } as typeof res;
  }
  if (!res.error) {
    await q().expenses.delete(row.id);
    return { status: 'synced', expense: res.data as unknown as Expense };
  }
  const message = res.error.message;
  if (isRetryable(res.error)) {
    await q().expenses.update(row.id, { attempts: row.attempts + 1, lastError: message });
    return { status: 'queued', id: row.id, error: message };
  }
  await q().expenses.update(row.id, { attempts: row.attempts + 1, lastError: message, status: 'failed' });
  return { status: 'rejected', id: row.id, error: message };
}

let flushing: Promise<FlushResult> | undefined;
export interface FlushResult { synced: number; rejected: number; pending: number }

/** Sends queued sales, then queued expenses, oldest-first. Stops at the first network failure. Safe to call any time. */
export function flushQueue(): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = (async () => {
    let synced = 0, rejected = 0, offline = false;
    for (const row of await q().sales.where('status').equals('pending').sortBy('queuedAt')) {
      const r = await sendQueued(row);
      if (r.status === 'synced') synced++;
      else if (r.status === 'rejected') rejected++;
      else { offline = true; break; }                        // still offline: keep order, try later
    }
    if (!offline) {
      for (const row of await q().expenses.where('status').equals('pending').sortBy('queuedAt')) {
        const r = await sendQueuedExpense(row);
        if (r.status === 'synced') synced++;
        else if (r.status === 'rejected') rejected++;
        else break;
      }
    }
    const pending = await q().sales.where('status').equals('pending').count()
      + await q().expenses.where('status').equals('pending').count();
    return { synced, rejected, pending };
  })().finally(() => { flushing = undefined; });
  return flushing;
}

export const listQueuedSales = (): Promise<QueuedSale[]> => q().sales.orderBy('queuedAt').toArray();
export const discardQueuedSale = (id: string): Promise<void> => q().sales.delete(id);
export const listQueuedExpenses = (): Promise<QueuedExpense[]> => q().expenses.orderBy('queuedAt').toArray();
export const discardQueuedExpense = (id: string): Promise<void> => q().expenses.delete(id);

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

/** Create an item. cost_minor null/omitted = unknown; stock_qty with track_stock = opening stock (both logged). */
export async function createItem(item: TablesInsert<'items'>): Promise<Item> {
  return check(await sb().from('items').insert(item).select().single());
}

/** Fields the client may edit directly. Cost and stock change only through setItemCost / adjustStock / restockItem. */
export type ItemEdit = Partial<Pick<Item, 'name' | 'price_minor' | 'low_stock_threshold' | 'track_stock' | 'active' | 'aliases'>>;
export async function updateItem(itemId: string, edit: ItemEdit): Promise<Item> {
  return check(await sb().from('items').update(edit).eq('id', itemId).select().single());
}

/** Cost for FUTURE sales (null = unknown). Past sales keep their snapshot. Logged. */
export async function setItemCost(itemId: string, costMinor: number | null, reason?: string): Promise<Item> {
  return check(await sb().rpc('set_item_cost', { p_item_id: itemId, p_cost_minor: costMinor, p_reason: reason })) as unknown as Item;
}

/** Stock count correction to the counted quantity (>= 0). Logged as 'adjustment'; starts tracking stock. */
export async function adjustStock(itemId: string, newQty: number): Promise<Item> {
  return check(await sb().rpc('adjust_stock', { p_item_id: itemId, p_new_qty: newQty })) as unknown as Item;
}

export interface RestockResult { purchase_id: string; item_id: string; stock_qty: number; cost_minor: number | null }
/** Restock with quantity + TOTAL cost (item currency). Weighted-average cost. Online only; reuse `id` to retry. */
export async function restockItem(input: { id?: string; itemId: string; qty: number; totalCostMinor: number; note?: string }): Promise<RestockResult> {
  return check(await sb().rpc('restock_item', {
    p_id: input.id ?? crypto.randomUUID(), p_item_id: input.itemId, p_qty: input.qty,
    p_total_cost_minor: input.totalCostMinor, p_note: input.note,
  })) as unknown as RestockResult;
}

/** Owner only. Fills an UNKNOWN cost on the given past sale lines (from the action evidence the owner confirmed). */
export async function backfillSaleCosts(itemId: string, costMinor: number, saleItemIds: string[]): Promise<{ updated: number }> {
  return check(await sb().rpc('backfill_sale_costs', { p_item_id: itemId, p_cost_minor: costMinor, p_sale_item_ids: saleItemIds })) as unknown as { updated: number };
}

// ------------------------------------------------------------------ expenses (offline-capable)

export type Expense = Tables<'expenses'>;
export type ExpenseCategory = 'transportation' | 'rent' | 'electricity' | 'packaging' | 'other' | 'owner_withdrawal';
export interface AddExpenseInput {
  id?: string;               // client UUID; generated if omitted. Reuse it to retry.
  shopId: string;
  amountMinor: number;       // > 0
  currency: Currency;
  category: ExpenseCategory; // owner_withdrawal is recorded but excluded from profit
  expenseDate?: string;      // YYYY-MM-DD; defaults to the server's Phnom Penh today; never in the future
  note?: string;             // <= 200 chars
}
export type AddExpenseResult =
  | { status: 'synced'; expense: Expense }
  | { status: 'queued'; id: string; error: string }
  | { status: 'rejected'; id: string; error: string };

export function addExpenseRpcArgs(e: AddExpenseInput & { id: string }) {
  return {
    p_id: e.id, p_shop_id: e.shopId, p_amount_minor: e.amountMinor, p_currency: e.currency,
    p_category: e.category, p_expense_date: e.expenseDate, p_note: e.note,
  };
}

export async function addExpense(input: AddExpenseInput): Promise<AddExpenseResult> {
  const prepared = { ...input, id: input.id ?? crypto.randomUUID(), expenseDate: input.expenseDate ?? phnomPenhToday() };
  const existing = await q().expenses.get(prepared.id);
  const row: QueuedExpense = existing ?? { id: prepared.id, input: prepared, queuedAt: Date.now(), attempts: 0, status: 'pending' };
  if (!existing) await q().expenses.put(row);                // durable before any network call
  else if (existing.status === 'failed') await q().expenses.update(row.id, { status: 'pending' });
  return sendQueuedExpense({ ...row, status: 'pending' });
}

export async function voidExpense(expenseId: string): Promise<Expense> {
  return check(await sb().rpc('void_expense', { p_id: expenseId })) as unknown as Expense;
}

export async function listExpenses(shopId: string, from: string, to: string): Promise<Expense[]> {
  return check(await sb().from('expenses').select('*').eq('shop_id', shopId)
    .gte('expense_date', from).lte('expense_date', to).order('expense_date', { ascending: false }));
}

// ------------------------------------------------------------------ daily review, actions, digest

export type DayReview = Tables<'day_reviews'>;
export async function confirmDay(shopId: string, date: string, noMissingExpenses: boolean): Promise<DayReview> {
  return check(await sb().rpc('confirm_day', { p_shop_id: shopId, p_date: date, p_no_missing_expenses: noMissingExpenses })) as unknown as DayReview;
}

export type DismissableActionKind = 'price_below_cost' | 'loss_sales' | 'negative_stock' | 'day_unreviewed';
/** Hides an action for 7 days. 'missing_cost' cannot be dismissed. */
export async function dismissAction(shopId: string, kind: DismissableActionKind, subjectId: string): Promise<void> {
  check(await sb().rpc('dismiss_action', { p_shop_id: shopId, p_kind: kind, p_subject_id: subjectId }));
}

/** Owner only. Mutes or unmutes the daily Telegram digest. The hour is set with set_report_hour. */
export async function setDigest(shopId: string, enabled: boolean): Promise<void> {
  check(await sb().rpc('set_digest', { p_shop_id: shopId, p_enabled: enabled }));
}

export async function closeDay(
  shopId: string, date: string, countedUsdMinor: number, countedKhrMinor: number, note?: string,
): Promise<CashClosing> {
  return check(await sb().rpc('close_day', {
    p_shop_id: shopId, p_date: date, p_counted_usd_minor: countedUsdMinor,
    p_counted_khr_minor: countedKhrMinor, p_note: note,
  })) as unknown as CashClosing;
}

// ------------------------------------------------------------------ reads (§4.3; server-computed, authoritative)
// getDailySummary was removed: daily_summary predates nullable cost and counts unknown cost as 0.

export interface ShopBootstrap {
  user_id: string; shop_id: string; name: string; shop_type: string | null;
  base_currency: Currency; default_exchange_rate: number; language: 'km' | 'en';
  role: 'owner' | 'staff' | 'cashier'; report_hour: number; digest_enabled: boolean;
  onboarding_completed: boolean; plan: string; plan_expires_at: string;
  business_date: string;     // server Phnom Penh "today"; never derive it from the device clock
}
/** The signed-in user's shop (owned first). null = no shop yet (send them to onboarding). */
export async function getShopBootstrap(): Promise<ShopBootstrap | null> {
  return check(await sb().rpc('shop_bootstrap')) as unknown as ShopBootstrap | null;
}

// ------------------------------------------------------------------ Capture to Entries (notebook photo drafts)
// Read by shop members under RLS; saving and closing are owner-only (checked in SQL). Online only.

export type CaptureStatus = 'processing' | 'ready' | 'empty' | 'unreadable' | 'failed' | 'completed' | 'cancelled';
export interface CaptureImport {
  id: string; shop_id: string; status: CaptureStatus; photo_path: string | null; extracted: Json | null;
  entry_count: number; review_count: number; result: Json | null; created_at: string;
}
export async function getCaptureImport(importId: string): Promise<CaptureImport | null> {
  return check(await sb().from('capture_imports')
    .select('id, shop_id, status, photo_path, extracted, entry_count, review_count, result, created_at')
    .eq('id', importId).maybeSingle()) as CaptureImport | null;
}
/** Short-lived link to the private notebook photo (storage RLS: members of the photo's shop only). */
export async function captureSignedPhotoUrl(path: string): Promise<string> {
  const { data, error } = await sb().storage.from('capture-photos').createSignedUrl(path, 600);
  if (error || !data?.signedUrl) throw new DbError(error?.message ?? 'photo_unavailable', 'photo_unavailable');
  return data.signedUrl;
}
export interface CaptureSaveResult {
  saved: number; sales: number; expenses: number; sale_ids: string[]; expense_ids: string[];
  totals: Partial<Record<Currency, { sales_minor: number; expenses_minor: number }>>; already_saved?: boolean;
}
/** Saves the owner-confirmed rows. Safe to repeat: a saved page returns its stored result and writes nothing. */
export async function saveCaptureImport(importId: string, entries: unknown[]): Promise<CaptureSaveResult> {
  return check(await sb().rpc('capture_save', { p_import_id: importId, p_entries: entries as Json })) as unknown as CaptureSaveResult;
}
export async function cancelCaptureImport(importId: string): Promise<string> {
  return check(await sb().rpc('capture_cancel', { p_import_id: importId })) as string;
}

export type ProfitSummaryRow = Database['public']['Functions']['profit_summary']['Returns'][number];
/** One row per currency (KHR, USD). gross/estimated profit are null when any sale line has unknown cost. Range <= 400 days. */
export async function getProfitSummary(shopId: string, from: string, to: string): Promise<ProfitSummaryRow[]> {
  return check(await sb().rpc('profit_summary', { p_shop_id: shopId, p_from: from, p_to: to }));
}

export type ProductProfitRow = Database['public']['Functions']['product_profit']['Returns'][number];
/** Completed sales only, newest-range by net sales. item_id null = a custom line (grouped by name). */
export async function getProductProfit(shopId: string, from: string, to: string): Promise<ProductProfitRow[]> {
  return check(await sb().rpc('product_profit', { p_shop_id: shopId, p_from: from, p_to: to }));
}

export type ActionKind = 'missing_cost' | 'price_below_cost' | 'loss_sales' | 'negative_stock' | 'day_unreviewed';
export interface ProfitAction {
  kind: ActionKind;
  subject_id: string;          // item uuid | 'custom:<name>' | 'YYYY-MM-DD' (day_unreviewed)
  subject_name: string;
  currency: Currency | null;   // null for negative_stock (impact = units) and day_unreviewed (impact = sale count)
  period: { from: string; to: string };
  impact_minor: number;
  line_count: number;
  evidence: string[];          // sale_item ids (pass to backfillSaleCosts / setSaleLineCost after the owner confirms)
  fix: 'set_cost' | 'set_line_cost' | 'edit_price' | 'adjust_stock' | 'review_day';
}
/** Ranked actions (missing cost first). Default 3, max 20. Dismissed ones are hidden for 7 days (not missing_cost). */
export async function getProfitActions(shopId: string, limit = 3): Promise<ProfitAction[]> {
  return check(await sb().rpc('profit_actions', { p_shop_id: shopId, p_limit: limit })) as unknown as ProfitAction[];
}

export interface HomeOverview {
  date: string;
  summary: ProfitSummaryRow[];
  review: { confirmed_at: string | null; no_missing_expenses: boolean };
  actions: ProfitAction[];
  last_sale_at: string | null;
}
export async function getHomeOverview(shopId: string): Promise<HomeOverview> {
  return check(await sb().rpc('home_overview', { p_shop_id: shopId })) as unknown as HomeOverview;
}

export interface SaleLineRow {
  id: string; item_id: string | null; name: string; qty: number;
  unit_price_minor: number; discount_minor: number; line_net_minor: number;
  unit_cost_minor: number | null; line_cost_minor: number | null;
}
export type SaleWithLines = Sale & { lines: SaleLineRow[] };
/** Newest first, limit <= 200. Next page: pass the LAST row's created_at as `before` AND its id as `beforeId`
 *  (sales can share a timestamp; the id breaks the tie so no sale is skipped or repeated). */
export async function listSales(shopId: string, from: string, to: string, opts: { limit?: number; before?: string; beforeId?: string } = {}): Promise<SaleWithLines[]> {
  if (opts.before && !opts.beforeId) throw new Error('bad_input');
  return check(await sb().rpc('list_sales', { p_shop_id: shopId, p_from: from, p_to: to, p_limit: opts.limit, p_before: opts.before, p_before_id: opts.beforeId })) as unknown as SaleWithLines[];
}

/** Owner only. Fills an UNKNOWN cost (in the sale currency) on custom (non-catalogue) sale lines. */
export async function setSaleLineCost(shopId: string, saleItemIds: string[], costMinor: number): Promise<{ updated: number }> {
  return check(await sb().rpc('set_sale_line_cost', { p_shop_id: shopId, p_sale_item_ids: saleItemIds, p_cost_minor: costMinor })) as unknown as { updated: number };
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

// B1 retained customization. Owner-only; currency/cost/stock stay on existing financial contracts.
export type ReceiptAppearance = {
  businessName: string; phone: string; footer: string; accent: 'green' | 'ink' | 'blue'; showSignature: boolean; language: 'km' | 'en';
}
export interface ShopCustomization {
  shop_id: string; name: string; shop_type: 'drinks_food' | 'accessories_goods' | 'general' | null;
  base_currency: Currency; default_exchange_rate: number; language: 'km' | 'en'; invoice_template: ReceiptAppearance;
}
export type ShopCustomizationPatch = Partial<Pick<ShopCustomization, 'name' | 'shop_type' | 'default_exchange_rate' | 'language' | 'invoice_template'>>;
export type ItemMetadataPatch = Partial<Pick<Item, 'name_km' | 'category' | 'visual' | 'photo_url' | 'frequently_sold' | 'verified'>>;
export async function getShopCustomization(shopId: string): Promise<ShopCustomization> {
  return check(await sb().rpc('get_shop_customization', { p_shop_id: shopId })) as unknown as ShopCustomization;
}
export async function updateShopCustomization(shopId: string, patch: ShopCustomizationPatch): Promise<ShopCustomization> {
  return check(await sb().rpc('update_shop_customization', { p_shop_id: shopId, p_patch: patch })) as unknown as ShopCustomization;
}
export async function setItemMetadata(itemId: string, patch: ItemMetadataPatch): Promise<Item> {
  return check(await sb().rpc('set_item_metadata', { p_item_id: itemId, p_patch: patch }));
}
export interface OwnerPdfRequest { shopId: string; saleId?: string; date?: string; nativeDownload?: boolean }
export interface OwnerPdfDownload { url: string; filename: string }
