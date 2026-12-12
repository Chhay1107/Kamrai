// Talks to Supabase: the telegram-auth Edge Function for identity, PostgREST RPC for everything else.
// The user id is never sent by the client: the server reads it from the verified token.
import type { Flow, StepId } from './steps.ts';
import type { Currency } from './money.ts';
import type { ShopType } from './handoff.ts';

export interface SupabaseConfig { url: string; anonKey: string }
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class ApiError extends Error {
  code: string;
  network: boolean;
  constructor(code: string, network = false) { super(code); this.name = 'ApiError'; this.code = code; this.network = network; }
}

export type AuthResult =
  | { kind: 'consent_required'; language: 'km' | 'en' }
  | { kind: 'session'; consented: boolean; isNew: boolean; language: 'km' | 'en' };

export interface Progress {
  consented: boolean;
  flow: Flow;
  step: StepId | null;
  data: Record<string, unknown>;
  shop: null | {
    id: string; name: string; type: ShopType | null; currency: Currency; language: 'km' | 'en';
    report_hour: number; role: string; completed: boolean; trial_ends_at: string | null;
  };
}

export interface Client {
  login(): Promise<AuthResult>;
  consent(): Promise<AuthResult>;
  decline(): Promise<void>;
  getProgress(): Promise<Progress | null>;
  saveProgress(step: StepId, data?: Record<string, unknown>, flow?: Flow): Promise<void>;
  createShop(name: string, type: ShopType, currency: Currency, language: 'km' | 'en'): Promise<string>;
  /** costMinor omitted/null = unknown cost (never 0). stockQty given = the item tracks stock from that opening quantity. */
  saveItems(shopId: string, items: { id: string; name: string; priceMinor: number; costMinor?: number | null; stockQty?: number }[]): Promise<number>;
  setReportHour(shopId: string, hour: number): Promise<void>;
  completeOnboarding(shopId: string): Promise<{ trialEndsAt: string }>;
  createInvite(shopId: string): Promise<{ token: string; expiresAt: string }>;
  invitePreview(token: string): Promise<{ shopName: string }>;
  acceptInvite(token: string): Promise<string>;
  practiceSale(saleId: string, shopId: string, currency: Currency, lines: { itemId: string; qty: number }[]): Promise<void>;
  voidPracticeSale(saleId: string): Promise<void>;
  logEvents(events: { name: string; props?: Record<string, unknown>; shopId?: string }[]): Promise<void>;
  /** Current session JWT, refreshed from Telegram initData when near expiry. In memory only: pass as the
   *  supabase-js `accessToken` option for configureDb; never store it. null when the user has not consented. */
  accessToken(): Promise<string | null>;
}

export function createClient(cfg: SupabaseConfig, initData: string, fetchImpl: FetchLike = (i, n) => fetch(i, n)): Client {
  let token: string | null = null;
  let expiresAt = 0;

  async function send(url: string, init: RequestInit): Promise<Response> {
    try { return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(20_000) }); }
    catch { throw new ApiError('network', true); }
  }

  async function auth(action: 'login' | 'consent' | 'decline'): Promise<AuthResult | null> {
    const res = await send(`${cfg.url}/functions/v1/telegram-auth`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey },
      body: JSON.stringify({ initData, action }),
    });
    const body = await res.json().catch(() => ({})) as Record<string, any>;
    if (!res.ok) throw new ApiError(res.status === 401 ? 'auth_failed' : 'auth_unavailable');
    if (action === 'decline') return null;
    if (body.consent_required) return { kind: 'consent_required', language: body.language === 'km' ? 'km' : 'en' };
    token = body.access_token; expiresAt = Date.now() + (body.expires_in ?? 3600) * 1000;
    return { kind: 'session', consented: body.consented === true, isNew: body.is_new === true, language: body.user?.language === 'km' ? 'km' : 'en' };
  }

  async function rpc<T>(fn: string, args: Record<string, unknown> = {}, retried = false): Promise<T> {
    if (!token || Date.now() > expiresAt - 30_000) await auth('login');
    const res = await send(`${cfg.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: `Bearer ${token}` },
      body: JSON.stringify(args),
    });
    if (res.status === 401 && !retried) { token = null; return rpc<T>(fn, args, true); }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(String(body?.message ?? 'unavailable').split(/[\s:]/)[0] || 'unavailable');
    return body as T;
  }

  return {
    async login() { return (await auth('login'))!; },
    async consent() { return (await auth('consent'))!; },
    async decline() { await auth('decline'); },
    getProgress: () => rpc<Progress | null>('get_onboarding_progress'),
    async saveProgress(step, data, flow = 'owner') {
      await rpc('save_onboarding_progress', { p_step: step, p_data: data ?? null, p_flow: flow });
    },
    createShop: (name, type, currency, language) =>
      rpc<string>('create_shop', { p_name: name, p_type: type, p_currency: currency, p_language: language }),
    saveItems: (shopId, items) => rpc<number>('save_onboarding_items', {
      p_shop_id: shopId, p_items: items.map((i) => ({ id: i.id, name: i.name, price_minor: i.priceMinor, cost_minor: i.costMinor ?? null, ...(i.stockQty !== undefined ? { stock_qty: i.stockQty } : {}) })),
    }),
    async setReportHour(shopId, hour) { await rpc('set_report_hour', { p_shop_id: shopId, p_hour: hour }); },
    async completeOnboarding(shopId) {
      const r = await rpc<{ trial_ends_at: string }>('complete_onboarding', { p_shop_id: shopId });
      return { trialEndsAt: r.trial_ends_at };
    },
    async createInvite(shopId) {
      const r = await rpc<{ token: string; expires_at: string }>('create_staff_invite', { p_shop_id: shopId });
      return { token: r.token, expiresAt: r.expires_at };
    },
    async invitePreview(tokenText) {
      const r = await rpc<{ shop_name: string }>('staff_invite_preview', { p_token: tokenText });
      return { shopName: r.shop_name };
    },
    acceptInvite: (tokenText) => rpc<string>('accept_staff_invite', { p_token: tokenText }),
    async practiceSale(saleId, shopId, currency, lines) {
      await rpc('create_sale', {
        p_id: saleId, p_shop_id: shopId, p_currency: currency, p_exchange_rate: 4000, p_payment_method: 'other',
        p_lines: lines.map((l) => ({ item_id: l.itemId, qty: l.qty })), p_note: 'practice',
      });
    },
    async voidPracticeSale(saleId) { await rpc('void_sale', { p_sale_id: saleId, p_reason: 'practice' }); },
    async accessToken() {
      if (!token || Date.now() > expiresAt - 30_000) {
        const r = await auth('login');
        if (!r || r.kind !== 'session') return null;
      }
      return token;
    },
    async logEvents(events) {
      await rpc('log_events', { p_events: events.map((e) => ({ name: e.name, props: e.props ?? {}, shop_id: e.shopId })) });
    },
  };
}

/** Maps a failure to the text key shown to the owner. */
export function errorKey(e: unknown): 'errorNetwork' | 'errorInviteInvalid' | 'errorGeneric' {
  if (e instanceof ApiError) {
    if (e.network) return 'errorNetwork';
    if (e.code === 'invite_invalid') return 'errorInviteInvalid';
  }
  return 'errorGeneric';
}

export function supabaseConfig(env: Record<string, string | undefined> | undefined = (import.meta as { env?: Record<string, string | undefined> }).env): SupabaseConfig | null {
  const url = env?.VITE_SUPABASE_URL?.replace(/\/$/, '');
  const anonKey = env?.VITE_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}
