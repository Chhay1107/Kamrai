import React from 'react';
import type { Currency } from '../types/kamrai';
import { formatMoney } from '../utils/calculations';

const KHQR_ASSET_ROOT = `${import.meta.env.BASE_URL}assets/khqr/`;

export const KhqrLogo: React.FC<{
  variant?: 'red' | 'white';
  className?: string;
  decorative?: boolean;
}> = ({ variant = 'red', className = 'h-4 w-auto', decorative = false }) => (
  <img
    src={`${KHQR_ASSET_ROOT}${variant === 'white' ? 'KHQR%20Logo.svg' : 'KHQR%20Logo%20red.svg'}`}
    width={166}
    height={40}
    alt={decorative ? '' : 'KHQR'}
    aria-hidden={decorative || undefined}
    className={`inline-block object-contain select-none shrink-0 ${className}`}
  />
);

export const KhqrBadgeImg: React.FC<{
  className?: string;
  decorative?: boolean;
}> = ({ className = 'h-5 w-auto', decorative = false }) => (
  <img
    src={`${KHQR_ASSET_ROOT}KHQR%20available%20here%20-%20logo%20with%20bg.svg`}
    width={312}
    height={129}
    alt={decorative ? '' : 'KHQR'}
    aria-hidden={decorative || undefined}
    className={`inline-block object-contain select-none shrink-0 ${className}`}
  />
);

/** Merchant and amount summary for the manual KHQR payment flow. */
export const KhqrPaymentCard: React.FC<{
  shopName: string;
  amountUsd: number;
  currency: Currency;
  exchangeRate: number;
}> = ({ shopName, amountUsd, currency, exchangeRate }) => (
  <div className="mx-auto w-full max-w-[270px] rounded-2xl bg-white border border-[#E2E8F0] overflow-hidden">
    <div className="bg-[#E21A1A] h-12 flex items-center justify-center">
      <KhqrLogo variant="white" className="h-5 w-auto" />
    </div>
    <div className="px-5 py-4 text-left">
      <p className="text-[12px] font-semibold text-[#64748B] break-words">
        {shopName}
      </p>
      <p className="text-[24px] font-extrabold text-[#17211B] tabular-nums leading-tight mt-1 break-words">
        {formatMoney(amountUsd, currency, exchangeRate)}
      </p>
    </div>
  </div>
);
