import React, { useEffect, useState } from 'react';
import { House, CashRegister, Package, ChartBar, Storefront } from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import type { ScreenId } from '../types/kamrai';

/** Screens that are tab roots: no back control, nav visible. */
export const TAB_ROOTS: ScreenId[] = ['home', 'pos', 'products', 'reports', 'settings'];

/**
 * True while the on-screen keyboard is open. Telegram on Android shrinks the webview,
 * so compare against the tallest height seen; require a focused text field as well.
 */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let tallest = window.innerHeight;
    const check = () => {
      const h = window.visualViewport?.height ?? window.innerHeight;
      tallest = Math.max(tallest, window.innerHeight, h);
      const el = document.activeElement;
      const typing = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'button', 'submit'].includes(el.type));
      setOpen(typing && h < tallest * 0.75);
    };
    window.visualViewport?.addEventListener('resize', check);
    window.addEventListener('resize', check);
    document.addEventListener('focusin', check);
    document.addEventListener('focusout', check);
    return () => {
      window.visualViewport?.removeEventListener('resize', check);
      window.removeEventListener('resize', check);
      document.removeEventListener('focusin', check);
      document.removeEventListener('focusout', check);
    };
  }, []);
  return open;
}

export const BottomNav: React.FC = () => {
  const { screen, navigate, shop, cart } = useApp();
  const labels = t(shop.language);
  const keyboard = useKeyboardOpen();
  if (keyboard) return null;

  const items: { id: ScreenId; label: string; Icon: React.ElementType; badge?: number; also?: ScreenId[] }[] = [
    { id: 'home', label: labels.navHome, Icon: House, also: ['actions', 'daily-review'] },
    { id: 'pos', label: labels.navSales, Icon: CashRegister, badge: cart.reduce((sum, i) => sum + i.quantity, 0), also: ['sales-history', 'transaction-detail'] },
    { id: 'products', label: labels.navProducts, Icon: Package, also: ['add-product', 'product-detail'] },
    { id: 'reports', label: labels.navReports, Icon: ChartBar, also: ['profit-by-product', 'profit-calc'] },
    { id: 'settings', label: labels.navShop, Icon: Storefront, also: ['invoice-template', 'telegram', 'telegram-preview'] },
  ];

  return (
    <nav aria-label="Main navigation" className="shrink-0 bg-surface border-t border-line px-1 pt-1 safe-bottom grid grid-cols-5 z-30">
      {items.map(({ id, label, Icon, badge, also }) => {
        const active = screen === id || Boolean(also?.includes(screen));
        return (
          <button
            key={id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => navigate(id)}
            className={`pressable relative min-h-[56px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-0.5 transition-colors ${
              active ? 'text-brand' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <span className={`relative flex items-center justify-center w-12 h-7 rounded-full ${active ? 'bg-brand-soft' : ''}`}>
              <Icon size={22} weight={active ? 'fill' : 'regular'} aria-hidden />
              {badge && badge > 0 ? (
                <span className="absolute -top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand text-white text-[11px] font-bold tabular-nums flex items-center justify-center">
                  {badge}
                </span>
              ) : null}
            </span>
            <span className={`text-[12px] leading-[18px] ${active ? 'font-bold' : 'font-medium'}`}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
};
