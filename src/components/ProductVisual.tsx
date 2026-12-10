import React from 'react';
import {
  Drop,
  BowlFood,
  Coffee,
  Cookie,
  Package,
  TShirt,
  ShoppingBag,
  Egg,
  Grains,
  Brandy,
  ForkKnife,
} from '@phosphor-icons/react';
import type { ProductVisualType } from '../types/kamrai';

interface ProductVisualProps {
  visual?: ProductVisualType;
  photoUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}

const visualPalette: Record<ProductVisualType, { bg: string; fg: string; Icon: React.ElementType }> = {
  water: { bg: '#E0F2FE', fg: '#0369A1', Icon: Drop },
  noodles: { bg: '#FEF3C7', fg: '#B45309', Icon: BowlFood },
  soda: { bg: '#FEE2E2', fg: '#B91C1C', Icon: Brandy },
  coffee: { bg: '#EDE9FE', fg: '#6D28D9', Icon: Coffee },
  chips: { bg: '#FFEDD5', fg: '#C2410C', Icon: Cookie },
  milk: { bg: '#E0F2FE', fg: '#1D4ED8', Icon: Drop },
  eggs: { bg: '#FEF9C3', fg: '#A16207', Icon: Egg },
  rice: { bg: '#DCFCE7', fg: '#15803D', Icon: Grains },
  food: { bg: '#FCE7F3', fg: '#BE185D', Icon: ForkKnife },
  shirt: { bg: '#E0E7FF', fg: '#4338CA', Icon: TShirt },
  bag: { bg: '#F3E8FF', fg: '#7E22CE', Icon: ShoppingBag },
  package: { bg: '#F1F5F9', fg: '#475569', Icon: Package },
};

export const ProductVisual: React.FC<ProductVisualProps> = ({
  visual = 'package',
  photoUrl,
  size = 'md',
}) => {
  const sizeClass =
    size === 'sm' ? 'w-10 h-10 rounded-lg' : size === 'lg' ? 'w-16 h-16 rounded-xl' : 'w-12 h-12 rounded-xl';
  const iconSize = size === 'sm' ? 20 : size === 'lg' ? 30 : 24;

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt=""
        className={`${sizeClass} object-cover shrink-0 outline outline-1 -outline-offset-1 outline-black/10`}
      />
    );
  }

  const entry = visualPalette[visual] || visualPalette.package;
  const Icon = entry.Icon;

  return (
    <div
      className={`${sizeClass} shrink-0 flex items-center justify-center`}
      style={{ backgroundColor: entry.bg, color: entry.fg }}
      aria-hidden="true"
    >
      <Icon size={iconSize} weight="duotone" />
    </div>
  );
};
