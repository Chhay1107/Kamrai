import { ServerFiguresError } from '../components/ServerFiguresState';
import { ShieldWarning } from '@phosphor-icons/react';
import { useConnected, useRead } from '../context/ConnectedContext';
import { getProfitActions } from '../lib/db';
import { formatMinor } from '../data/repositoryMoney';
import { connectedText } from '../i18n/connected';
import { useFinancialSummary } from '../hooks/useServerFigures';
import { rangeBounds } from '../utils/calculations';
import React, { useMemo, useState } from 'react';
import {
  CaretRight,
  ChartBar,
  GearSix,
  Info,
  Package,
  Plus,
  Receipt,
  Storefront,
  Wallet,
  WarningCircle,
} from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import type { DateRangeKey } from '../types/kamrai';
import {
  computeFinancialSummary,
  computeSaleProfit,
  formatMoney,
  formatTimeShort,
  isDateInRange,
  toLocalDateKey,
} from '../utils/calculations';
import { BottomNav } from '../components/BottomNav';
import { KhqrBadgeImg } from '../components/KhqrAssets';
import { EmptyState, SegmentedControl, StatusBadge } from '../components/ui';

export const HomeScreen: React.FC = () => {
  const {
    shop,
    sales,
    expenses,
    navigate,
    setSelectedSaleId,
    setReportRange,
  } = useApp();
  const labels = t(shop.language);
  const [period, setPeriod] = useState<'today' | 'yesterday' | 'week'>('today');

  const todayFormatted = useMemo(() => {
    return new Date().toLocaleDateString(shop.language === 'km' ? 'km-KH' : 'en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  }, [shop.language]);

  const filteredSales = useMemo(
    () => sales.filter((s) => isDateInRange(toLocalDateKey(s.createdAt), period as DateRangeKey)),
    [sales, period]
  );

  const filteredExpenses = useMemo(
    () => expenses.filter((e) => isDateInRange(e.date, period as DateRangeKey)),
    [expenses, period]
  );

  const bounds = rangeBounds(period as DateRangeKey);
  const summary = useFinancialSummary(filteredSales, filteredExpenses, bounds.from, bounds.to);

  const recentSales = useMemo(() => {
    return [...filteredSales]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 4);
  }, [filteredSales]);

  const totalPayments = summary.cashTotal + summary.khqrTotal;
  const cashPct = totalPayments > 0 ? Math.round((summary.cashTotal / totalPayments) * 100) : 0;
  const khqrPct = totalPayments > 0 ? 100 - cashPct : 0;

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] overflow-hidden">
      {/* Header */}
      <header className="shrink-0 bg-white border-b border-[#E2E8F0] px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src={`${import.meta.env.BASE_URL}assets/brand/kamrai-icon.png`} alt="Kamrai" className="w-10 h-10 rounded-xl shrink-0" />
          <div className="min-w-0">
            <h1 className="text-[16px] font-extrabold text-[#17314B] truncate leading-tight">
              {shop.name}
            </h1>
            <p className="text-[12px] text-[#64748B]">{todayFormatted}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('settings')}
          aria-label={labels.settingsTitle}
          className="pressable w-11 h-11 rounded-xl border border-[#E2E8F0] bg-[#F7F8FA] flex items-center justify-center text-[#17314B] hover:bg-white"
        >
          <GearSix size={21} weight="regular" />
        </button>
      </header>

      {/* Main Scroll Area */}
      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {/* Date Selector */}
        <SegmentedControl
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'today', label: labels.today },
            { value: 'yesterday', label: labels.yesterday },
            { value: 'week', label: labels.thisWeek },
          ]}
        />

        {summary.error ? <ServerFiguresError error={summary.error} retry={summary.reload} /> : null}
        {/* Financial Overview Card — Profit First */}
        <section aria-busy={summary.loading} className={`card-elevated rounded-2xl p-4 space-y-4 transition-opacity ${summary.loading ? 'opacity-50' : ''}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[13px] font-semibold text-[#64748B]">
                {period === 'today' ? labels.estimatedProfitToday : labels.estimatedProfit}
              </p>
              <p data-testid="profit-figure"
                className={`mt-1 text-[34px] font-extrabold tracking-tight tabular-nums leading-none ${
                  summary.estimatedNetProfit >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]'
                }`}
              >
                {formatMoney(summary.estimatedNetProfit, shop.currency, shop.exchangeRate)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setReportRange(period);
                navigate('profit-calc');
              }}
              aria-label={labels.profitCalcTitle}
              className="pressable min-h-[36px] px-2.5 py-1 rounded-lg bg-[#E6F0FA]/70 text-[#1F4E7A] text-[12px] font-semibold flex items-center gap-1"
            >
              <Info size={15} weight="bold" />
              <span>{shop.language === 'km' ? 'របៀបគណនា' : 'How?'}</span>
            </button>
          </div>

          {summary.hasMissingCosts && (
            <div className="rounded-xl bg-[#FEF3C7] border border-[#FDE68A] px-3 py-2 flex items-start gap-2">
              <WarningCircle size={16} weight="fill" className="text-[#D97706] shrink-0 mt-0.5" />
              <p className="text-[12px] text-[#92400E] leading-snug">
                {labels.incompleteProfitNote}
              </p>
            </div>
          )}

          {/* 4 core supporting figures */}
          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#E2E8F0]">
            <div className="rounded-xl bg-[#F7F8FA] p-2.5">
              <p className="text-[11px] font-semibold text-[#64748B]">{labels.salesLabel}</p>
              <p className="text-[16px] font-bold text-[#17314B] tabular-nums mt-0.5">
                {formatMoney(summary.totalSales, shop.currency, shop.exchangeRate)}
              </p>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] p-2.5">
              <p className="text-[11px] font-semibold text-[#64748B]">{labels.productCostsLabel}</p>
              <p className="text-[16px] font-bold text-[#17314B] tabular-nums mt-0.5">
                {formatMoney(summary.knownProductCost, shop.currency, shop.exchangeRate)}
              </p>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] p-2.5">
              <p className="text-[11px] font-semibold text-[#64748B]">{labels.expensesLabel}</p>
              <p className="text-[16px] font-bold text-[#17314B] tabular-nums mt-0.5">
                {formatMoney(summary.businessExpenses, shop.currency, shop.exchangeRate)}
              </p>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] p-2.5">
              <p className="text-[11px] font-semibold text-[#64748B]">{labels.transactionsLabel}</p>
              <p className="text-[16px] font-bold text-[#17314B] tabular-nums mt-0.5">
                {summary.transactionCount}
              </p>
            </div>
          </div>
        </section>

        <GuardianCard />

        {/* Quick Actions */}
        <section className="grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => navigate('pos')}
            className="pressable min-h-[76px] rounded-xl bg-[#3B7CB9] text-white p-2 flex flex-col items-center justify-center gap-1.5 shadow-xs"
          >
            <Plus size={22} weight="bold" />
            <span className="text-[11px] font-bold text-center leading-tight">{labels.newSale}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('add-product')}
            className="pressable min-h-[76px] rounded-xl bg-white border border-[#E2E8F0] text-[#17314B] p-2 flex flex-col items-center justify-center gap-1.5 hover:bg-[#F7F8FA]"
          >
            <Package size={21} weight="regular" className="text-[#3B7CB9]" />
            <span className="text-[11px] font-semibold text-center leading-tight">{labels.addProduct}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('add-expense')}
            className="pressable min-h-[76px] rounded-xl bg-white border border-[#E2E8F0] text-[#17314B] p-2 flex flex-col items-center justify-center gap-1.5 hover:bg-[#F7F8FA]"
          >
            <Receipt size={21} weight="regular" className="text-[#D97706]" />
            <span className="text-[11px] font-semibold text-center leading-tight">{labels.addExpense}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setReportRange(period);
              navigate('reports');
            }}
            className="pressable min-h-[76px] rounded-xl bg-white border border-[#E2E8F0] text-[#17314B] p-2 flex flex-col items-center justify-center gap-1.5 hover:bg-[#F7F8FA]"
          >
            <ChartBar size={21} weight="regular" className="text-[#0369A1]" />
            <span className="text-[11px] font-semibold text-center leading-tight">{labels.viewReport}</span>
          </button>
        </section>

        {/* Payment Breakdown */}
        <section className="card-elevated rounded-2xl p-4 space-y-3">
          <h2 className="text-[14px] font-bold text-[#17314B]">{labels.paymentBreakdown}</h2>

          <div className="h-2.5 rounded-full bg-[#EEF1F4] overflow-hidden flex">
            {totalPayments > 0 ? (
              <>
                <div
                  className="bg-[#3B7CB9] transition-all duration-300"
                  style={{ width: `${cashPct}%` }}
                />
                <div
                  className="bg-[#E21A1A] transition-all duration-300"
                  style={{ width: `${khqrPct}%` }}
                />
              </>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#E6F0FA] text-[#3B7CB9] flex items-center justify-center shrink-0">
                <Wallet size={18} weight="fill" />
              </div>
              <div className="min-w-0">
                <p className="text-[12px] text-[#64748B] font-medium">{labels.cash}</p>
                <p className="text-[15px] font-bold text-[#17314B] tabular-nums">
                  {formatMoney(summary.cashTotal, shop.currency, shop.exchangeRate)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 flex items-center justify-center shrink-0">
                <KhqrBadgeImg className="w-9 h-auto" decorative />
              </div>
              <div className="min-w-0">
                <p className="text-[12px] text-[#64748B] font-medium">{labels.khqr}</p>
                <p className="text-[15px] font-bold text-[#17314B] tabular-nums">
                  {formatMoney(summary.khqrTotal, shop.currency, shop.exchangeRate)}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Recent Sales or Empty State */}
        <section className="space-y-2.5 pb-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[#17314B]">{labels.recentSales}</h2>
            {filteredSales.length > 0 && (
              <button
                type="button"
                onClick={() => navigate('sales-history')}
                className="pressable min-h-[36px] px-2 text-[13px] font-semibold text-[#3B7CB9] flex items-center gap-0.5"
              >
                <span>{labels.seeAll}</span>
                <CaretRight size={14} weight="bold" />
              </button>
            )}
          </div>

          {recentSales.length === 0 ? (
            <EmptyState
              icon={<Storefront size={24} />}
              title={labels.noSalesYetTitle}
              description={labels.noSalesYetDesc}
              action={
                <button
                  type="button"
                  onClick={() => navigate('pos')}
                  className="pressable min-h-[44px] px-5 rounded-xl bg-[#3B7CB9] text-white text-[14px] font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus size={16} weight="bold" />
                  <span>{labels.newSale}</span>
                </button>
              }
            />
          ) : (
            <div className="card-elevated rounded-2xl divide-y divide-[#E2E8F0] overflow-hidden">
              {recentSales.map((sale) => {
                const breakdown = computeSaleProfit(sale);
                const itemCount = sale.items.reduce((s, i) => s + i.quantity, 0);
                return (
                  <button
                    key={sale.id}
                    type="button"
                    onClick={() => {
                      setSelectedSaleId(sale.id);
                      navigate('transaction-detail');
                    }}
                    className="pressable w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8FA]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-bold text-[#17314B] tabular-nums">
                          {formatMoney(sale.total, shop.currency, shop.exchangeRate)}
                        </span>
                        <StatusBadge tone={sale.paymentMethod === 'khqr' ? 'khqr' : 'success'}>
                          {sale.paymentMethod === 'khqr' ? labels.khqr : labels.cash}
                        </StatusBadge>
                        {sale.status === 'voided' && (
                          <StatusBadge tone="error">{labels.voidedBadge}</StatusBadge>
                        )}
                      </div>
                      <p className="text-[12px] text-[#64748B] mt-0.5 truncate">
                        {formatTimeShort(sale.createdAt, shop.language)} · {itemCount}{' '}
                        {shop.language === 'km' ? 'មុខ' : itemCount === 1 ? 'item' : 'items'}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      {sale.status === 'voided' ? (
                        <span className="text-[12px] font-semibold text-[#DC2626]">
                          {labels.voidedBadge}
                        </span>
                      ) : breakdown.knownGrossProfit !== null ? (
                        <span className="text-[13px] font-bold text-[#3B7CB9] tabular-nums">
                          +{formatMoney(breakdown.knownGrossProfit, shop.currency, shop.exchangeRate)}
                        </span>
                      ) : (
                        <StatusBadge tone="warning">{labels.incompleteCostBadge}</StatusBadge>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <BottomNav />
    </div>
  );
};

/** Cloud shop: Profit Guardian alerts from the server, in the old Home card style. Fixes open
 *  the Guardian screen, which explains each problem and asks for confirmation before any change. */
function GuardianCard() {
  const { shop, navigate } = useApp();
  const connected = useConnected();
  const shopId = connected?.bootstrap.shop_id;
  const read = useRead(async () => shopId ? getProfitActions(shopId, 3) : [], [shopId, connected?.revision]);
  if (!connected || read.loading || read.error || !read.data?.length) return null;
  const copy = connectedText(shop.language);
  return (
    <button type="button" onClick={() => navigate('actions')}
      className="pressable w-full text-left rounded-2xl border border-[#FDE68A] bg-[#FEF3C7] p-4 space-y-2.5">
      <div className="flex items-center gap-2 text-[#92400E]">
        <ShieldWarning size={20} weight="fill" />
        <h2 className="text-[15px] font-extrabold">{copy.actions}</h2>
        <span className="ml-auto min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#FFB937] text-[#17314B] text-[12px] font-bold flex items-center justify-center tabular-nums">{read.data.length}</span>
      </div>
      <ul className="space-y-1.5">
        {read.data.map((a) => (
          <li key={`${a.kind}:${a.subject_id}`} className="flex items-center justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-[#17314B]"><b>{copy[a.kind]}</b> · {a.subject_name}</span>
            <span className="shrink-0 font-bold tabular-nums text-[#92400E]">{a.currency ? formatMinor(a.impact_minor, a.currency) : a.impact_minor}</span>
          </li>
        ))}
      </ul>
      <p className="text-[12px] font-bold text-[#92400E] underline">{copy.inspect}</p>
    </button>
  );
}
