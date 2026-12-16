import type { ScreenId } from '../types/kamrai.ts';
export function parseLaunchTarget(target: string | null): { screen?: ScreenId; itemId?: string } {
  if (target === null) return {};
  if (target === 'home') return { screen: 'home' };
  if (target === 'review') return { screen: 'daily-review' };
  if (target === 'actions') return { screen: 'actions' };
  if (target === 'reports') return { screen: 'reports' };
  if (target === 'sales') return { screen: 'sales-history' };
  if (target === 'telegram') return { screen: 'telegram' };
  const match = /^item:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(target);
  return match ? { screen: 'product-detail', itemId: match[1] } : { screen: 'home' };
}
