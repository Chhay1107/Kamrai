import type { TelegramWebApp } from './types/telegram';

/** Light/dark token theme driven by Telegram's colorScheme; outside Telegram the app stays light. */
const DARK_CANVAS = '#0F1412', LIGHT_CANVAS = '#F4F6F5';

const luminance = (hex: string): number | null => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** In dark mode, blend with the user's Telegram theme: its backgrounds and text, when they are dark/light enough. */
function telegramDarkSurfaces(p: Record<string, string> = {}): Record<string, string> {
  const bgs = [p.bg_color, p.secondary_bg_color].filter((c): c is string => typeof c === 'string' && (luminance(c) ?? 1) < 0.06);
  const out: Record<string, string> = {};
  if (bgs.length === 2) {
    const [dark, light] = bgs.sort((a, b) => luminance(a)! - luminance(b)!);
    if (dark.toLowerCase() !== light.toLowerCase()) { out['--color-canvas'] = dark; out['--color-surface'] = light; }
  }
  if (p.text_color && (luminance(p.text_color) ?? 0) > 0.6) out['--color-ink'] = p.text_color;
  return out;
}

export function applyTheme(app: TelegramWebApp | null | undefined = window.Telegram?.WebApp): void {
  const root = document.documentElement;
  const dark = app?.colorScheme === 'dark';
  root.dataset.theme = dark ? 'dark' : 'light';
  const overrides = dark ? telegramDarkSurfaces(app?.themeParams) : {};
  for (const name of ['--color-canvas', '--color-surface', '--color-ink']) {
    if (overrides[name]) root.style.setProperty(name, overrides[name]); else root.style.removeProperty(name);
  }
  const canvas = overrides['--color-canvas'] ?? (dark ? DARK_CANVAS : LIGHT_CANVAS);
  try { app?.setHeaderColor(canvas); app?.setBackgroundColor(canvas); } catch { /* older Telegram clients */ }
}

/** Apply now and follow Telegram's themeChanged event. */
export function initTheme(): void {
  const app = window.Telegram?.WebApp;
  applyTheme(app);
  app?.onEvent?.('themeChanged', () => applyTheme(app));
}
