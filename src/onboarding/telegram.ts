import { useEffect, useRef } from 'react';
import type { TelegramWebApp } from '../types/telegram';

export const webApp = (): TelegramWebApp | null => window.Telegram?.WebApp ?? null;

export type Haptic = 'tap' | 'success' | 'error';
export function haptic(kind: Haptic) {
  const h = webApp()?.HapticFeedback;
  if (!h) return;
  try { if (kind === 'tap') h.impactOccurred('light'); else h.notificationOccurred(kind); } catch { /* optional feature */ }
}

/** The Telegram BackButton, shown only while `onBack` is set. */
export function useBackButton(onBack: (() => void) | null) {
  const ref = useRef(onBack); ref.current = onBack;
  const on = onBack !== null;
  useEffect(() => {
    const bb = webApp()?.BackButton;
    if (!bb || !on) { bb?.hide(); return; }
    const cb = () => ref.current?.();
    bb.show(); bb.onClick(cb);
    return () => { bb.offClick(cb); bb.hide(); };
  }, [on]);
}

export interface Primary { text: string; enabled: boolean; busy: boolean; onClick: () => void }

/**
 * Drives Telegram's native MainButton. Returns true when it is available, so the screen can
 * draw its own in-page button only when running outside Telegram (e.g. in a desktop browser).
 */
export function usePrimaryButton(p: Primary | null): boolean {
  const ref = useRef(p); ref.current = p;
  const mb = webApp()?.MainButton;
  const active = Boolean(mb && p);
  const text = p?.text, enabled = p?.enabled, busy = p?.busy;
  useEffect(() => {
    if (!mb) return;
    if (!active) { mb.hide(); return; }
    mb.setText(text!);
    if (enabled && !busy) mb.enable(); else mb.disable();
    // Some Telegram apps keep a disabled MainButton blue, so a tap on it looks ignored: grey it out while it cannot be used.
    const theme = webApp()?.themeParams ?? {};
    mb.setParams?.(enabled || busy
      ? { color: theme.button_color ?? '#3B7CB9', text_color: theme.button_text_color ?? '#ffffff' }
      : { color: theme.secondary_bg_color ?? '#E2E8F0', text_color: theme.hint_color ?? '#64748B' });
    if (busy) mb.showProgress(false); else mb.hideProgress();
    mb.show();
  }, [mb, active, text, enabled, busy]);
  useEffect(() => {
    if (!mb) return;
    const cb = () => { const c = ref.current; if (c && c.enabled && !c.busy) { haptic('tap'); c.onClick(); } };
    mb.onClick(cb);
    return () => { mb.offClick(cb); mb.hide(); };
  }, [mb]);
  return Boolean(mb);
}

export function telegramLanguage(): 'km' | 'en' {
  return (webApp()?.initDataUnsafe.user?.language_code ?? '').toLowerCase().startsWith('km') ? 'km' : 'en';
}
export const startParam = () => webApp()?.initDataUnsafe.start_param ?? '';
export const STAFF_PARAM = /^staff_([0-9a-f]{32})$/;
