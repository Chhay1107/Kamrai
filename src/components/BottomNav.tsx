import React from 'react';
import { House, Storefront, Package, ChartBar } from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import type { ScreenId } from '../types/kamrai';

export const BottomNav: React.FC = () => {
  const { screen, navigate, shop, cart } = useApp();
  const labels = t(shop.language);

  const items: { id: ScreenId; label: string; Icon: React.ElementType; badge?: number }[] = [
    { id: 'home', label: labels.navHome, Icon: House },
    {
      id: 'pos',
      label: labels.navSales,
      Icon: Storefront,
      badge: cart.reduce((sum, i) => sum + i.quantity, 0),
    },
    { id: 'products', label: labels.navProducts, Icon: Package },
    { id: 'reports', label: labels.navReports, Icon: ChartBar },
  ];

  return (
    <nav
      aria-label="Main navigation"
      className="shrink-0 bg-white border-t border-[#E2E8F0] px-2 pt-1.5 safe-bottom grid grid-cols-4 gap-1 z-30"
    >
      {items.map(({ id, label, Icon, badge }) => {
        const active =
          screen === id ||
          (id === 'reports' &&
            (screen === 'profit-by-product' || screen === 'profit-calc'));

        return (
          <button
            key={id}
            type="button"
            onClick={() => navigate(id)}
            className={`pressable relative min-h-[52px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
              active ? 'text-[#3B7CB9]' : 'text-[#64748B] hover:text-[#17314B]'
            }`}
          >
            <div className="relative">
              <Icon size={23} weight={active ? 'fill' : 'regular'} />
              {badge && badge > 0 ? (
                <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FFB937] text-[#17314B] text-[10px] font-bold tabular-nums flex items-center justify-center">
                  {badge}
                </span>
              ) : null}
            </div>
            <span className={`text-[11px] leading-tight ${active ? 'font-bold' : 'font-medium'}`}>
              {label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
