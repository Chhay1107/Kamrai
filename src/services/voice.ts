// Mini App side of voice entry "Edit": load the bot's draft from Supabase, map it onto THIS shop's
// products, and later tell Supabase whether the owner changed anything.
//
// The Mini App's own data (products, sales) lives in its server store, not in Supabase, so:
//  * the draft's Supabase items are matched to local products BY NAME (no shared ids);
//  * the sale is saved by the normal local flow; here we only resolve the voice entry.
// Prices always come from the local product, never from speech.
import type { CartItem, Product } from '../types/kamrai';

export interface SupabaseConfig { url: string; anonKey: string }
export type DraftPayment = 'cash' | 'khqr' | 'other' | null;
export interface VoiceDraft { entryId: string; payment: DraftPayment; lines: { name: string; qty: number }[] }
export interface MappedDraft { matched: { product: Product; qty: number }[]; unmapped: { name: string; qty: number }[] }
export interface VoiceCartDraft {
  entryId: string;
  expected: { productId: string; qty: number }[];
  hadUnmapped: boolean;
  payment: DraftPayment;
}
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class VoiceDraftError extends Error {
  code: 'unavailable' | 'not_found' | 'not_draft' | 'not_configured';
  constructor(code: VoiceDraftError['code']) { super(code); this.name = 'VoiceDraftError'; this.code = code; }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID.test(s);

export function supabaseConfig(env: Record<string, string | undefined> | undefined = (import.meta as { env?: Record<string, string | undefined> }).env): SupabaseConfig | null {
  const url = env?.VITE_SUPABASE_URL?.replace(/\/$/, '');
  const anonKey = env?.VITE_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

// ------------------------------------------------------------------ session (token cached in memory only)

let session: { cfg: SupabaseConfig; initData: string; token?: string; expiresAt: number } | null = null;

async function accessToken(fetchImpl: FetchLike): Promise<string> {
  if (!session) throw new VoiceDraftError('not_configured');
  if (session.token && Date.now() < session.expiresAt - 30_000) return session.token;
  const res = await fetchImpl(`${session.cfg.url}/functions/v1/telegram-auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: session.cfg.anonKey },
    body: JSON.stringify({ initData: session.initData }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new VoiceDraftError('unavailable');
  const body = await res.json() as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new VoiceDraftError('unavailable');
  session.token = body.access_token;
  session.expiresAt = Date.now() + (body.expires_in ?? 3600) * 1000;
  return session.token;
}

async function rest<T>(path: string, fetchImpl: FetchLike, init: RequestInit = {}): Promise<T> {
  const token = await accessToken(fetchImpl);
  const res = await fetchImpl(`${session!.cfg.url}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: session!.cfg.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new VoiceDraftError('unavailable');
  return await res.json() as T;
}

/** Signs in to Supabase with the Telegram initData and returns the bot's draft with item NAMES resolved. */
export async function fetchVoiceDraft(
  cfg: SupabaseConfig, initData: string, entryId: string, fetchImpl: FetchLike = fetch,
): Promise<VoiceDraft> {
  if (!isUuid(entryId)) throw new VoiceDraftError('not_found');
  session = { cfg, initData, expiresAt: 0 };
  const rows = await rest<{ status: string; parsed: { lines?: { itemId: string; qty: number }[]; payment?: DraftPayment } }[]>(
    `voice_entries?id=eq.${entryId}&select=status,parsed`, fetchImpl);
  const row = rows[0];
  if (!row) throw new VoiceDraftError('not_found');                      // RLS hides other shops' entries too
  if (row.status !== 'draft') throw new VoiceDraftError('not_draft');
  const lines = (row.parsed.lines ?? []).filter((l) => isUuid(l.itemId) || typeof l.itemId === 'string');
  const ids = lines.map((l) => l.itemId).filter(isUuid);
  const items = ids.length ? await rest<{ id: string; name: string }[]>(`items?id=in.(${ids.join(',')})&select=id,name`, fetchImpl) : [];
  const nameOf = new Map(items.map((i) => [i.id, i.name]));
  return {
    entryId,
    payment: row.parsed.payment ?? null,
    lines: lines.filter((l) => nameOf.has(l.itemId)).map((l) => ({ name: nameOf.get(l.itemId)!, qty: l.qty })),
  };
}

/** Marks the entry 'edited' (was_corrected = corrected). Returns the resulting status. */
export async function resolveVoiceEntry(entryId: string, corrected: boolean, fetchImpl: FetchLike = fetch): Promise<string> {
  return rest<string>('rpc/voice_resolve_in_app', fetchImpl, {
    method: 'POST', body: JSON.stringify({ p_entry_id: entryId, p_corrected: corrected }),
  });
}

// ------------------------------------------------------------------ mapping + comparison (pure)

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

export function mapDraftToProducts(draft: VoiceDraft, products: Product[]): MappedDraft {
  const live = products.filter((p) => !p.archived);
  const byName = new Map<string, Product>();
  for (const p of live) for (const n of [p.name, p.nameKm]) if (n && !byName.has(norm(n))) byName.set(norm(n), p);
  const matched = new Map<string, { product: Product; qty: number }>();
  const unmapped: MappedDraft['unmapped'] = [];
  for (const l of draft.lines) {
    const product = byName.get(norm(l.name));
    if (!product) { unmapped.push(l); continue; }
    const cur = matched.get(product.id);
    if (cur) cur.qty += l.qty; else matched.set(product.id, { product, qty: l.qty });
  }
  return { matched: [...matched.values()], unmapped };
}

export function toCartDraft(draft: VoiceDraft, mapped: MappedDraft): VoiceCartDraft {
  return {
    entryId: draft.entryId,
    expected: mapped.matched.map((m) => ({ productId: m.product.id, qty: m.qty })),
    hadUnmapped: mapped.unmapped.length > 0,
    payment: draft.payment,
  };
}

/**
 * True if the owner saved exactly what the bot drafted (same products and quantities, and the payment
 * method they chose matches the one heard, if one was heard). A draft with lines that could not be
 * mapped can never be reproduced, so it counts as corrected. Discounts are not corrections.
 */
export function draftMatchesSale(d: VoiceCartDraft, cart: CartItem[], paymentChosen: string | undefined): boolean {
  if (d.hadUnmapped) return false;
  if (cart.some((c) => c.productId === null)) return false;
  const got = new Map<string, number>();
  for (const c of cart) got.set(c.productId!, (got.get(c.productId!) ?? 0) + c.quantity);
  if (got.size !== d.expected.length) return false;
  for (const e of d.expected) if (got.get(e.productId) !== e.qty) return false;
  if ((d.payment === 'cash' || d.payment === 'khqr') && paymentChosen && paymentChosen !== d.payment) return false;
  return true;
}
