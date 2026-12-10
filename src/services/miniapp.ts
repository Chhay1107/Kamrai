import type { ShopState } from '../types/kamrai';
import type { TelegramWebApp } from '../types/telegram';

export interface MiniAppOwner { id: string; firstName: string; username: string }
export interface MiniAppLogin {
  credential: string; owner: MiniAppOwner; state: ShopState; revision: number; updatedAt: string;
}
export interface MiniAppBootstrap extends MiniAppLogin { initialCloudState: ShopState }
export interface PendingShop { state: ShopState; revision: number; pending: boolean }
let credential: string | null = null;
let flushCurrent: (() => Promise<void>) | null = null;
export const miniAppCredential = () => credential;
export const getMiniApp = (): TelegramWebApp | null => window.Telegram?.WebApp.initData ? window.Telegram.WebApp : null;
export const pendingKey = (ownerId: string) => `kamrai_pilot_draft_${ownerId}`;
export function readPending(ownerId: string): PendingShop | null {
  try {
    const value = JSON.parse(localStorage.getItem(pendingKey(ownerId)) || 'null');
    return value && Number.isSafeInteger(value.revision) && value.state?.shop && Array.isArray(value.state.products) ? value : null;
  } catch { return null; }
}
export function writePending(ownerId: string, value: PendingShop) {
  try { localStorage.setItem(pendingKey(ownerId), JSON.stringify(value)); return true; }
  catch { return false; }
}
export function clearPending(ownerId: string) { localStorage.removeItem(pendingKey(ownerId)); }
export function exportPending(ownerId: string) {
  const value = readPending(ownerId);
  if (!value) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(value.state, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'kamrai-unsynced-shop.json';
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export class MiniAppError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export async function miniAppRequest<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const response = await fetch(`/api/miniapp/${path}`, { method,
    headers: { ...(credential ? { Authorization: `Bearer ${credential}` } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(20000) });
  const result = await response.json();
  if (!response.ok) throw new MiniAppError(response.status, result.code || 'unavailable', result.error || 'Please try again.');
  return result as T;
}
let loginFlight: { key: string; promise: Promise<MiniAppLogin> } | null = null;
export function signInMiniApp(initData: string, inviteCode = ''): Promise<MiniAppLogin> {
  const key = `${initData}:${inviteCode}`;
  if (loginFlight?.key === key) return loginFlight.promise;
  const promise = miniAppRequest<MiniAppLogin>('login', 'POST', { initData, inviteCode })
    .then(result => { credential = result.credential; return result; })
    .finally(() => { if (loginFlight?.key === key) loginFlight = null; });
  loginFlight = { key, promise };
  return promise;
}
export function setAccountFlush(flush: (() => Promise<void>) | null) { flushCurrent = flush; }
export async function flushAccount() { if (credential && flushCurrent) await flushCurrent(); }
export async function requestBotAccess() {
  const app = getMiniApp();
  if (!app?.requestWriteAccess || app.initDataUnsafe.user?.allows_write_to_pm) return;
  const allowed = await new Promise<boolean>(resolve => app.requestWriteAccess!(resolve));
  if (!allowed) throw new MiniAppError(403, 'write_access_denied', 'Allow the bot to send your reports.');
}
