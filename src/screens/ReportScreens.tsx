import { ServerFiguresError } from '../components/ServerFiguresState';
import { useFinancialSummary, useDailyFigures, useProductStats } from '../hooks/useServerFigures';
import { rangeBounds } from '../utils/calculations';
import React, { useMemo, useState } from 'react';
import {
  CaretDown,
  CaretRight,
  CaretUp,
  Info,
  Lightbulb,
  PaperPlaneTilt,
  Receipt,
  WarningCircle,
} from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t, fmtTemplate } from '../i18n/translations';
import type { DateRangeKey } from '../types/kamrai';
import {
  computeFinancialSummary,
  computeProductStats,
  formatMoney,
  getDisplayProductName,
  getOffsetDateKey,
  isDateInRange,
  toLocalDateKey,
} from '../utils/calculations';
import { BottomNav } from '../components/BottomNav';
import { KhqrLogo } from '../components/KhqrAssets';
import { ReportDocuments } from '../components/ReportDocuments';
import { FilterChips, StatusBadge, TopHeader } from '../components/ui';

/* ---------------- SCREEN 17: REPORTS OVERVIEW ---------------- */
export const ReportsScreen: React.FC = () => {
  const {
    shop,
    sales,
    expenses,
    products,
    reportRange,
    setReportRange,
    customStart,
    setCustomStart,
    customEnd,
    setCustomEnd,
    navigate,
  } = useApp();
  const labels = t(shop.language);

  const rangeOptions: { value: DateRangeKey; label: string }[] = [
    { value: 'today', label: labels.today },
    { value: 'yesterday', label: labels.yesterday },
    { value: 'week', label: labels.thisWeek },
    { value: 'month', label: labels.thisMonth },
    { value: 'custom', label: labels.customRange },
  ];

  const filteredSales = useMemo(
    () =>
      sales.filter((s) =>
        isDateInRange(toLocalDateKey(s.createdAt), reportRange, customStart, customEnd)
      ),
    [sales, reportRange, customStart, customEnd]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter((e) =>
        isDateInRange(e.date, reportRange, customStart, customEnd)
      ),
    [expenses, reportRange, customStart, customEnd]
  );

  const bounds = rangeBounds(reportRange, customStart, customEnd);
  const summary = useFinancialSummary(filteredSales, filteredExpenses, bounds.from, bounds.to);

  const productStats = useProductStats(filteredSales, bounds.from, bounds.to);
  const topProducts = useMemo(
    () =>
      [...productStats]
        .sort((a, b) => b.grossProfit - a.grossProfit)
        .slice(0, 3),
    [productStats]
  );

  // Build 5-day simple trend bars ending today
  const trendKeys = [4, 3, 2, 1, 0].map((offset) => getOffsetDateKey(offset));
  const serverDays = useDailyFigures(trendKeys);
  const trendDays = useMemo(() => {
    const days = [4, 3, 2, 1, 0].map((offset) => {
      const k = getOffsetDateKey(offset);
      const daySales = sales.filter((s) => toLocalDateKey(s.createdAt) === k);
      const dayExp = expenses.filter((e) => e.date === k);
      const sum = serverDays ? serverDays[k] ?? computeFinancialSummary([], []) : computeFinancialSummary(daySales, dayExp);
      const [, m, d] = k.split('-');
      return {
        key: k,
        label: offset === 0 ? (shop.language === 'km' ? 'ថ្ងៃនេះ' : 'Today') : `${m}/${d}`,
        sales: sum.totalSales,
        profit: Math.max(0, sum.estimatedNetProfit),
      };
    });
    const maxVal = Math.max(...days.map((d) => d.sales)) || 1; // scale to the shop's own figures (KHR amounts are small in USD base)
    return { days, maxVal };
  }, [sales, expenses, shop.language, serverDays]);

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] overflow-hidden">
      <header className="shrink-0 bg-white border-b border-[#E2E8F0] px-4 py-3 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-extrabold text-[#17314B]">{labels.reportsTitle}</h1>
          <p className="text-[12px] text-[#64748B]">{labels.howMuchEarnedQuestion}</p>
        </div>
        <button
          type="button"
          onClick={() => navigate('telegram')}
          className="pressable min-h-[38px] px-3 rounded-xl bg-[#E0F2FE] text-[#0369A1] text-[12px] font-bold flex items-center gap-1.5"
        >
          <PaperPlaneTilt size={15} weight="fill" />
          <span>Telegram</span>
        </button>
      </header>

      <div className="shrink-0 bg-white border-b border-[#E2E8F0] px-4 py-2.5 space-y-2">
        <FilterChips options={rangeOptions} value={reportRange} onChange={setReportRange} />
        {reportRange === 'custom' && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="min-h-[40px] px-2.5 rounded-lg border border-[#E2E8F0] text-[12px] font-semibold bg-[#F7F8FA]"
            />
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="min-h-[40px] px-2.5 rounded-lg border border-[#E2E8F0] text-[12px] font-semibold bg-[#F7F8FA]"
            />
          </div>
        )}
      </div>

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {summary.error ? <ServerFiguresError error={summary.error} retry={summary.reload} /> : null}
        {/* Main Net Profit Card */}
        <section className="card-elevated rounded-2xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[13px] font-semibold text-[#64748B]">{labels.estimatedProfit}</p>
              <p data-testid="profit-figure"
                className={`text-[32px] font-extrabold tabular-nums leading-tight mt-0.5 ${
                  summary.estimatedNetProfit >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]'
                }`}
              >
                {formatMoney(summary.estimatedNetProfit, shop.currency, shop.exchangeRate)}
              </p>
            </div>
            <StatusBadge tone="neutral">
              {summary.transactionCount} {labels.transactionsLabel.toLowerCase()}
            </StatusBadge>
          </div>

          {summary.hasMissingCosts && (
            <div className="rounded-xl bg-[#FEF3C7] border border-[#FDE68A] px-3 py-2 flex items-start gap-2">
              <WarningCircle size={16} weight="fill" className="text-[#D97706] shrink-0 mt-0.5" />
              <p className="text-[12px] text-[#92400E] leading-snug">
                {fmtTemplate(labels.calcIncompleteBanner, {
                  count: summary.missingCostSaleCount,
                  amount: formatMoney(summary.unknownCostRevenue, shop.currency, shop.exchangeRate),
                })}
              </p>
            </div>
          )}

          {/* Profit Waterfall Summary */}
          <div className="pt-2 border-t border-[#E2E8F0] space-y-2 text-[14px]">
            <div className="flex justify-between">
              <span className="text-[#64748B]">{labels.salesLabel}</span>
              <span className="font-bold text-[#17314B] tabular-nums">
                {formatMoney(summary.totalSales, shop.currency, shop.exchangeRate)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B]">− {labels.productCostsLabel}</span>
              <span className="font-semibold text-[#17314B] tabular-nums">
                {formatMoney(summary.knownProductCost, shop.currency, shop.exchangeRate)}
              </span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-dashed border-[#E2E8F0]">
              <span className="font-semibold text-[#17314B]">{labels.grossProfit}</span>
              <span className={`font-bold tabular-nums ${summary.grossProfit < 0 ? 'text-[#DC2626]' : 'text-[#3B7CB9]'}`}>
                {formatMoney(summary.grossProfit, shop.currency, shop.exchangeRate)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B]">− {labels.expensesLabel}</span>
              <span className="font-semibold text-[#D97706] tabular-nums">
                {formatMoney(summary.businessExpenses, shop.currency, shop.exchangeRate)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('profit-calc')}
            className="pressable w-full min-h-[42px] rounded-xl bg-[#E6F0FA]/55 text-[#1F4E7A] text-[13px] font-bold flex items-center justify-center gap-1.5"
          >
            <Info size={16} weight="bold" />
            <span>{labels.howProfitCalculatedLink}</span>
          </button>
        </section>

        {/* Simple Sales & Profit Trend Chart */}
        <section className="card-elevated rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-bold text-[#17314B]">{labels.salesVsProfitTrend}</h2>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="flex items-center gap-1 text-[#64748B]">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#CBD5E1]" />
                {labels.salesLabel}
              </span>
              <span className="flex items-center gap-1 text-[#3B7CB9]">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#3B7CB9]" />
                {shop.language === 'km' ? 'ចំណេញ' : 'Profit'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2 items-end h-[126px] pt-4">
            {trendDays.days.map((d) => {
              const salesH = Math.max(6, Math.round((d.sales / trendDays.maxVal) * 86));
              const profitH = Math.max(4, Math.round((d.profit / trendDays.maxVal) * 86));
              return (
                <div key={d.key} className="flex flex-col items-center gap-1.5">
                  <div className="w-full flex items-end justify-center gap-1 h-[92px]">
                    <div
                      className="w-3 rounded-t-sm bg-[#CBD5E1] transition-all duration-300"
                      style={{ height: `${salesH}px` }}
                      title={formatMoney(d.sales, shop.currency, shop.exchangeRate)}
                    />
                    <div
                      className="w-3 rounded-t-sm bg-[#3B7CB9] transition-all duration-300"
                      style={{ height: `${profitH}px` }}
                      title={formatMoney(d.profit, shop.currency, shop.exchangeRate)}
                    />
                  </div>
                  <span className="text-[11px] font-semibold text-[#64748B] truncate max-w-full">
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Payment Breakdown */}
        <section className="card-elevated rounded-2xl p-4 space-y-2.5">
          <h2 className="text-[14px] font-bold text-[#17314B]">{labels.paymentBreakdown}</h2>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-[#F7F8FA] p-3">
              <p className="text-[12px] text-[#64748B] font-medium">{labels.cash}</p>
              <p className="text-[16px] font-bold text-[#17314B] tabular-nums mt-0.5">
                {formatMoney(summary.cashTotal, shop.currency, shop.exchangeRate)}
              </p>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] p-3">
              <div className="h-4 flex items-center"><KhqrLogo className="h-3 w-auto" /></div>
              <p className="text-[16px] font-bold text-[#17314B] tabular-nums mt-0.5">
                {formatMoney(summary.khqrTotal, shop.currency, shop.exchangeRate)}
              </p>
            </div>
          </div>
        </section>

        <ReportDocuments />

        {/* Top Products + Navigation Links */}
        <section className="card-elevated rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-bold text-[#17314B]">{labels.topProductsTitle}</h2>
            <button
              type="button"
              onClick={() => navigate('profit-by-product')}
              className="pressable text-[13px] font-semibold text-[#3B7CB9] flex items-center gap-0.5"
            >
              <span>{labels.seeAll}</span>
              <CaretRight size={14} weight="bold" />
            </button>
          </div>

          {topProducts.length === 0 ? (
            <p className="text-[13px] text-[#64748B]">{labels.noSalesYetTitle}</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {topProducts.map((item) => (
                <div key={item.productId} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[14px] font-bold text-[#17314B] truncate">
                      {getDisplayProductName(item, shop.language)}
                    </p>
                    <p className="text-[12px] text-[#64748B] tabular-nums">
                      {fmtTemplate(labels.soldQtyLabel, { qty: item.quantitySold })} ·{' '}
                      {formatMoney(item.revenue, shop.currency, shop.exchangeRate)}
                    </p>
                  </div>
                  <span className={`text-[14px] font-extrabold ${item.grossProfit < 0 ? 'text-[#DC2626]' : 'text-[#3B7CB9]'} tabular-nums shrink-0`}>
                    {item.grossProfit >= 0 ? '+' : ''}{formatMoney(item.grossProfit, shop.currency, shop.exchangeRate)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Drilldown Links */}
        <section className="card-elevated rounded-2xl divide-y divide-[#E2E8F0] overflow-hidden">
          <button
            type="button"
            onClick={() => navigate('profit-by-product')}
            className="pressable w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F7F8FA]"
          >
            <span className="text-[14px] font-semibold text-[#17314B]">
              {labels.profitByProductLink}
            </span>
            <CaretRight size={18} className="text-[#64748B]" />
          </button>
          <button
            type="button"
            onClick={() => navigate('expense-history')}
            className="pressable w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F7F8FA]"
          >
            <span className="text-[14px] font-semibold text-[#17314B]">
              {labels.expenseHistoryLink}
            </span>
            <CaretRight size={18} className="text-[#64748B]" />
          </button>
          <button
            type="button"
            onClick={() => navigate('sales-history')}
            className="pressable w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F7F8FA]"
          >
            <span className="text-[14px] font-semibold text-[#17314B]">
              {labels.salesHistoryLink}
            </span>
            <CaretRight size={18} className="text-[#64748B]" />
          </button>
        </section>
      </main>

      <BottomNav />
    </div>
  );
};

/* ---------------- SCREEN 18: PROFIT BY PRODUCT ---------------- */
export const ProfitByProductScreen: React.FC = () => {
  const { shop, sales, products, reportRange, customStart, customEnd, goBack } = useApp();
  const labels = t(shop.language);
  const [sortBy, setSortBy] = useState<'profit' | 'sold' | 'revenue'>('profit');

  const filteredSales = useMemo(
    () =>
      sales.filter((s) =>
        isDateInRange(toLocalDateKey(s.createdAt), reportRange, customStart, customEnd)
      ),
    [sales, reportRange, customStart, customEnd]
  );

  const bounds = rangeBounds(reportRange, customStart, customEnd);
  const stats = useProductStats(filteredSales, bounds.from, bounds.to);
  const rows = useMemo(() => {
    return [...stats].sort((a, b) => {
      if (sortBy === 'sold') return b.quantitySold - a.quantitySold;
      if (sortBy === 'revenue') return b.revenue - a.revenue;
      return b.grossProfit - a.grossProfit;
    });
  }, [stats, sortBy]);

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader title={labels.profitByProductTitle} onBack={goBack} />

      <div className="shrink-0 bg-white border-b border-[#E2E8F0] px-4 py-2.5">
        <FilterChips
          value={sortBy}
          onChange={setSortBy}
          options={[
            { value: 'profit', label: labels.sortMostProfitable },
            { value: 'sold', label: labels.sortMostSold },
            { value: 'revenue', label: labels.sortHighestRevenue },
          ]}
        />
      </div>

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        <div className="rounded-xl bg-[#E6F0FA]/50 border border-[#3B7CB9]/25 p-3.5 flex items-start gap-2.5">
          <Lightbulb size={18} weight="fill" className="text-[#3B7CB9] shrink-0 mt-0.5" />
          <p className="text-[12px] text-[#1F4E7A] leading-relaxed font-medium">
            {labels.profitVsVolumeNote}
          </p>
        </div>

        <div className="card-elevated rounded-2xl divide-y divide-[#E2E8F0] overflow-hidden">
          {rows.length === 0 ? (
            <p className="p-6 text-center text-[14px] text-[#64748B]">{labels.noSalesYetTitle}</p>
          ) : (
            rows.map((item, idx) => (
              <div key={item.productId} className="p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 h-6 rounded-full bg-[#F1F5F9] text-[#475569] text-[12px] font-bold tabular-nums flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-bold text-[#17314B] truncate">
                      {getDisplayProductName(item, shop.language)}
                    </p>
                    <p className="text-[12px] text-[#64748B] tabular-nums">
                      {fmtTemplate(labels.soldQtyLabel, { qty: item.quantitySold })} ·{' '}
                      {labels.revenueLabel}:{' '}
                      {formatMoney(item.revenue, shop.currency, shop.exchangeRate)}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className={`text-[14px] font-extrabold ${item.grossProfit < 0 ? 'text-[#DC2626]' : 'text-[#3B7CB9]'} tabular-nums`}>
                    {item.grossProfit >= 0 ? '+' : ''}{formatMoney(item.grossProfit, shop.currency, shop.exchangeRate)}
                  </p>
                  {item.hasMissingCost && (
                    <span className="text-[10px] font-semibold text-[#D97706]">
                      {labels.incompleteCostBadge}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </main>
    </div>
  );
};

/* ---------------- SCREEN 19: PROFIT CALCULATION DETAILS ---------------- */
export const ProfitCalcScreen: React.FC = () => {
  const { shop, sales, expenses, reportRange, customStart, customEnd, goBack, navigate } = useApp();
  const labels = t(shop.language);
  const [expandedFormula, setExpandedFormula] = useState(true);

  const filteredSales = useMemo(
    () =>
      sales.filter((s) =>
        isDateInRange(toLocalDateKey(s.createdAt), reportRange, customStart, customEnd)
      ),
    [sales, reportRange, customStart, customEnd]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter((e) =>
        isDateInRange(e.date, reportRange, customStart, customEnd)
      ),
    [expenses, reportRange, customStart, customEnd]
  );

  const bounds = rangeBounds(reportRange, customStart, customEnd);
  const summary = useFinancialSummary(filteredSales, filteredExpenses, bounds.from, bounds.to);

  const steps = [
    {
      label: labels.calcStepSales,
      amount: summary.totalSales,
      sign: '',
      emphasis: false,
    },
    {
      label: labels.calcStepMinusCost,
      amount: summary.knownProductCost,
      sign: '− ',
      emphasis: false,
    },
    {
      label: labels.calcStepGross,
      amount: summary.grossProfit,
      sign: '= ',
      emphasis: true,
      dividerAbove: true,
    },
    {
      label: labels.calcStepMinusExpense,
      amount: summary.businessExpenses,
      sign: '− ',
      emphasis: false,
    },
    {
      label: labels.calcStepNet,
      amount: summary.estimatedNetProfit,
      sign: '= ',
      emphasis: true,
      highlight: true,
      dividerAbove: true,
    },
  ];

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader title={labels.profitCalcTitle} onBack={goBack} />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {summary.hasMissingCosts && (
          <div className="rounded-xl bg-[#FEF3C7] border border-[#FDE68A] p-3.5 flex items-start gap-2.5">
            <WarningCircle size={20} weight="fill" className="text-[#D97706] shrink-0 mt-0.5" />
            <p className="text-[13px] text-[#92400E] leading-snug font-medium">
              {fmtTemplate(labels.calcIncompleteBanner, {
                count: summary.missingCostSaleCount,
                amount: formatMoney(summary.unknownCostRevenue, shop.currency, shop.exchangeRate),
              })}
            </p>
          </div>
        )}

        <section className="card-elevated rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setExpandedFormula((v) => !v)}
            className="w-full px-4 py-3.5 flex items-center justify-between bg-white border-b border-[#E2E8F0]"
          >
            <span className="text-[15px] font-bold text-[#17314B]">
              {labels.howMuchEarnedQuestion}
            </span>
            {expandedFormula ? <CaretUp size={18} /> : <CaretDown size={18} />}
          </button>

          {expandedFormula && (
            <div className="p-4 space-y-3">
              {steps.map((st, idx) => (
                <div
                  key={idx}
                  className={`flex items-center justify-between gap-3 ${
                    st.dividerAbove ? 'pt-3 border-t border-[#E2E8F0]' : ''
                  } ${
                    st.highlight
                      ? 'rounded-xl bg-[#E6F0FA] px-3 py-3 text-[#1F4E7A]'
                      : ''
                  }`}
                >
                  <span
                    className={`text-[14px] ${
                      st.emphasis ? 'font-bold text-[#17314B]' : 'font-medium text-[#64748B]'
                    }`}
                  >
                    {st.label}
                  </span>
                  <span
                    className={`tabular-nums shrink-0 ${
                      st.highlight
                        ? 'text-[19px] font-extrabold text-[#3B7CB9]'
                        : st.emphasis
                        ? 'text-[16px] font-extrabold text-[#17314B]'
                        : 'text-[15px] font-semibold text-[#17314B]'
                    }`}
                  >
                    {st.sign}
                    {formatMoney(st.amount, shop.currency, shop.exchangeRate)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {shop.currency === 'KHR' && (
          <p className="text-[12px] text-[#64748B] px-1">{labels.exchangeRateNote}</p>
        )}

        <button
          type="button"
          onClick={() => navigate('expense-history')}
          className="pressable w-full card-elevated rounded-2xl px-4 py-3.5 flex items-center justify-between"
        >
          <span className="flex items-center gap-2.5 text-[14px] font-semibold text-[#17314B]">
            <Receipt size={18} className="text-[#D97706]" />
            <span>{labels.expenseHistoryLink}</span>
          </span>
          <CaretRight size={18} className="text-[#64748B]" />
        </button>
      </main>
    </div>
  );
};
