import type { Expense, Sale, ShopProfile, TelegramSettings } from '../types/kamrai';
import { miniAppCredential } from './miniapp';

const SESSION_KEY = 'kamrai_telegram_session_v1';

export interface TelegramStatus {
  configured: boolean;
  ready: boolean;
  botUsername: string | null;
  issue: string | null;
  timeZone: string;
  connected?: boolean;
  accountName?: string;
  lastSyncedAt?: string | null;
  lastDelivery?: string | null;
}

export interface ReportSnapshot {
  shop: ShopProfile;
  sales: Sale[];
  expenses: Expense[];
  telegram: TelegramSettings;
}

export class TelegramApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function getTelegramSession() { return miniAppCredential() || localStorage.getItem(SESSION_KEY); }
export function clearTelegramSession() { localStorage.removeItem(SESSION_KEY); }

export async function telegramRequest<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const credential = getTelegramSession();
  let response: Response;
  try {
    response = await fetch(`/api/telegram/${path}`, {
      method, headers: { ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
        ...(data ? { 'Content-Type': 'application/json' } : {}) },
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch { throw new TelegramApiError(0, 'The report server is unavailable.'); }
  let result;
  try { result = await response.json(); }
  catch { throw new TelegramApiError(0, 'The report server is unavailable.'); }
  if (!response.ok) throw new TelegramApiError(response.status, result.error || 'Telegram request failed.');
  return result as T;
}

let registration: Promise<void> | null = null;
export async function ensureTelegramSession() {
  if (getTelegramSession()) return;
  // StrictMode and rapid clicks must not create duplicate browser registrations.
  if (!registration) registration = telegramRequest<{ credential: string }>('register', 'POST')
    .then(result => { localStorage.setItem(SESSION_KEY, result.credential); })
    .finally(() => { registration = null; });
  await registration;
}
