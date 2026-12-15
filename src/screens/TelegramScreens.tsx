import React, { useMemo } from 'react';
import {
  CheckCircle,
  Clock,
  PaperPlaneTilt,
  Translate,
} from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import {
  computeFinancialSummary,
  formatMoney,
  getOffsetDateKey,
  toLocalDateKey,
} from '../utils/calculations';
import { Button, SegmentedControl, StatusBadge, TopHeader } from '../components/ui';

/* ---------------- SCREEN 20: TELEGRAM INTEGRATION ---------------- */
export const TelegramScreen: React.FC = () => {
  const { shop, telegram, telegramIntegration, updateTelegram, navigate, goBack, showToast } = useApp();
  const labels = t(shop.language);
  const { status, problem, busy, connectionUrl, connect, disconnect, sendReport } = telegramIntegration;
  const problemMessage = problem === 'setup' ? labels.telegramSetupNeeded
    : problem === 'session' ? labels.telegramSessionExpired
    : problem === 'sync' ? labels.telegramSyncFailed
    : problem ? labels.telegramServiceUnavailable : null;

  const times = ['19:00', '20:00', '21:00', '22:00'];

  const handleConnect = async () => {
    try { await connect(); } catch { /* The connection panel displays the error. */ }
  };
  const handleDisconnect = async () => {
    try { await disconnect(); } catch { /* The connection panel displays the error. */ }
  };
  const handleSend = async () => {
    try { if (await sendReport()) showToast(labels.telegramReportSent); }
    catch { /* The connection panel displays the error. */ }
  };
  const handleWeekly = async () => {
    try { if (await sendReport('weekly')) showToast(labels.reportPdfSent); }
    catch { showToast(labels.telegramSendFailed, 'error'); }
  };

  return (
    <div className="flex-1 flex flex-col bg-canvas animate-screen-enter overflow-hidden">
      <TopHeader title={labels.telegramTitle} onBack={goBack} />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {problemMessage && (
          <p role="status" className="rounded-xl bg-warn-soft border border-warn-line p-3 text-[13px] text-warn">
            {problemMessage}
          </p>
        )}
        {problem === 'session' && (
          <Button variant="secondary" onClick={() => void telegramIntegration.resetSession()}>
            {labels.telegramReconnectBrowser}
          </Button>
        )}
        {/* Hero Card */}
        <section className="card-elevated rounded-2xl p-4 space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-info-soft text-info flex items-center justify-center">
            <PaperPlaneTilt size={24} weight="fill" />
          </div>
          <div>
            <h2 className="text-[18px] font-extrabold text-ink leading-snug">
              {labels.telegramHeading}
            </h2>
            <p className="text-[13px] text-ink-muted mt-1 leading-relaxed">
              {labels.telegramDesc}
            </p>
          </div>

          <div className="pt-2 border-t border-line flex items-center justify-between gap-2">
            <div>
              {telegram.connected ? (
                <StatusBadge tone="success">
                  <CheckCircle size={13} weight="fill" />
                  <span>{labels.telegramConnected}</span>
                </StatusBadge>
              ) : (
                <StatusBadge tone="neutral">{labels.telegramNotConnected}</StatusBadge>
              )}
              {telegram.connected && (
                <p className="text-[12px] text-ink-muted mt-1 font-medium">
                  {telegram.accountName}
                </p>
              )}
            </div>

            {telegram.connected || connectionUrl ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleDisconnect}
                className="pressable px-3 py-2 rounded-xl border border-line text-[12px] font-semibold text-loss"
              >
                {labels.disconnectTelegramBtn}
              </button>
            ) : (
              <Button fullWidth={false} size="md" disabled={busy || !status?.ready} onClick={handleConnect}>
                {busy ? labels.telegramWorking : labels.connectTelegramBtn}
              </Button>
            )}
          </div>
          {connectionUrl && (
            <div className="rounded-xl bg-info-soft border border-info-line p-3 space-y-3">
              <p className="text-[13px] text-info">{labels.telegramLinkInstructions}</p>
              <a href={connectionUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
                className="pressable flex min-h-[44px] items-center justify-center rounded-xl bg-info px-3 text-[14px] font-bold text-white">
                {labels.telegramOpenBot}
              </a>
              <button type="button" disabled={busy} onClick={handleConnect}
                className="pressable min-h-[44px] text-[12px] font-semibold text-info underline">
                {labels.telegramNewLink}
              </button>
            </div>
          )}
          {telegram.connected && (
            <div className="space-y-2">
              <Button variant="secondary" disabled={busy || !status?.ready} onClick={handleSend}>
                {busy ? labels.telegramWorking : labels.telegramSendNow}
              </Button>
              <Button variant="secondary" disabled={busy || !status?.ready} onClick={handleWeekly}>{labels.weeklyReportButton}</Button>
            </div>
          )}
        </section>

        {/* Preferences */}
        <section className="card-elevated rounded-2xl p-4 space-y-4">
          <label className="min-h-[44px] flex items-center gap-3 text-[14px] font-semibold">
            <input type="checkbox" className="w-5 h-5 accent-brand" checked={telegram.dailyPdfEnabled !== false}
              onChange={e => updateTelegram({ dailyPdfEnabled: e.target.checked })} />
            {labels.attachDailyPdf}
          </label>
          <div className="flex items-center justify-between gap-3">
            <span id="telegram-daily-label" className="text-[14px] font-bold text-ink">{labels.dailyReportToggle}</span>
            <button
              type="button"
              role="switch"
              aria-labelledby="telegram-daily-label"
              aria-checked={telegram.dailyReportEnabled}
              onClick={() =>
                updateTelegram({ dailyReportEnabled: !telegram.dailyReportEnabled })
              }
              className={`pressable w-12 h-7 rounded-full p-0.5 transition-colors flex items-center ${
                telegram.dailyReportEnabled ? 'bg-brand justify-end' : 'bg-line-strong justify-start'
              }`}
            >
              <span className="w-6 h-6 rounded-full bg-surface shadow-xs" />
            </button>
          </div>

          <div className="space-y-2 pt-2 border-t border-line">
            <p className="text-[13px] font-semibold text-ink flex items-center gap-1.5">
              <Clock size={16} className="text-ink-muted" />
              <span>{labels.deliveryTimeLabel}</span>
            </p>
            <div className="grid grid-cols-4 gap-2">
              {times.map((tm) => (
                <button
                  key={tm}
                  type="button"
                  onClick={() => updateTelegram({ deliveryTime: tm })}
                  aria-pressed={telegram.deliveryTime === tm}
                  className={`pressable min-h-[40px] rounded-xl text-[13px] font-bold tabular-nums border ${
                    telegram.deliveryTime === tm
                      ? 'bg-brand text-white border-brand'
                      : 'bg-surface text-ink border-line'
                  }`}
                >
                  {tm}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[12px] text-ink-muted">{status?.timeZone || 'Asia/Phnom_Penh'}</p>

          <div className="space-y-2 pt-2 border-t border-line">
            <p className="text-[13px] font-semibold text-ink flex items-center gap-1.5">
              <Translate size={16} className="text-ink-muted" />
              <span>{labels.reportLanguageLabel}</span>
            </p>
            <SegmentedControl
              value={telegram.reportLanguage}
              onChange={(lang) => updateTelegram({ reportLanguage: lang })}
              options={[
                { value: 'en', label: 'English' },
                { value: 'km', label: 'ខ្មែរ (Khmer)' },
              ]}
            />
          </div>
        </section>

        <Button onClick={() => navigate('telegram-preview')}>
          {labels.previewReportBtn}
        </Button>
        <div className="space-y-1 text-[12px] text-ink-muted">
          <p>{labels.botCommandsNote}</p>
          <p>{labels.telegramLocalNote}</p>
          {status?.lastSyncedAt && <p>{labels.telegramLastSynced}: {new Date(status.lastSyncedAt).toLocaleString(
            shop.language === 'km' ? 'km-KH' : 'en-US', { timeZone: status.timeZone })}</p>}
          {status?.lastDelivery && <p>{labels.telegramLastDelivery}: {status.lastDelivery}</p>}
        </div>
      </main>
    </div>
  );
};

/* ---------------- SCREEN 21: TELEGRAM REPORT PREVIEW ---------------- */
export const TelegramPreviewScreen: React.FC = () => {
  const { shop, sales, expenses, telegram, updateTelegram, navigate, goBack } = useApp();
  const labels = t(shop.language);

  const previewLang = telegram.reportLanguage;

  const todaySummary = useMemo(() => {
    const todayKey = getOffsetDateKey(0);
    const todaySales = sales.filter((s) => toLocalDateKey(s.createdAt) === todayKey);
    const todayExp = expenses.filter((e) => e.date === todayKey);
    return computeFinancialSummary(todaySales, todayExp);
  }, [sales, expenses]);

  const fmt = (val: number) => formatMoney(val, shop.currency, shop.exchangeRate);

  const isKm = previewLang === 'km';

  return (
    <div className="flex-1 flex flex-col bg-info-soft animate-screen-enter overflow-hidden">
      <TopHeader
        title={labels.telegramPreviewTitle}
        onBack={goBack}
        rightSlot={
          <button
            type="button"
            onClick={() => updateTelegram({ reportLanguage: isKm ? 'en' : 'km' })}
            className="pressable min-h-[36px] px-2.5 rounded-lg bg-surface border border-line text-[12px] font-bold text-ink"
          >
            {isKm ? 'EN' : 'ខ្មែរ'}
          </button>
        }
      />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-3">
        {/* Telegram report preview */}
        <div className="flex justify-center">
          <span className="px-3 py-1 rounded-full bg-scrim/20 text-white text-[12px] font-semibold">
            {isKm ? 'ថ្ងៃនេះ' : 'Today'} · {telegram.deliveryTime}
          </span>
        </div>

        {/* Telegram Chat Bubble */}
        <div className="max-w-[330px] space-y-1.5">
          <div className="bg-surface rounded-2xl rounded-tl-sm p-4 shadow-sm border border-line-strong/60 space-y-2.5">
            <div className="flex items-center gap-2 pb-2 border-b border-line">
              <div className="w-7 h-7 rounded-full bg-brand text-white text-[12px] font-extrabold flex items-center justify-center">
                ក
              </div>
              <span className="text-[13px] font-bold text-info">{labels.telegramBotName}</span>
            </div>

            <div className="text-[13.5px] leading-relaxed text-ink space-y-1">
              <p className="font-extrabold text-[14px]">
                {isKm ? 'របាយការណ៍ហាងប្រចាំថ្ងៃ កម្រៃ' : 'Kamrai Daily Shop Report'}
              </p>
              <p className="text-ink-muted font-semibold">
                {isKm ? 'ហាង៖' : 'Shop:'} {shop.name}
              </p>

              <div className="pt-1.5 space-y-1 tabular-nums">
                <p>
                  {isKm ? 'ការលក់ថ្ងៃនេះ៖' : "Today's sales:"}{' '}
                  <strong>{fmt(todaySummary.totalSales)}</strong>
                </p>
                <p>
                  {isKm ? 'ថ្លៃដើមទំនិញ៖' : 'Product costs:'}{' '}
                  <strong>{fmt(todaySummary.knownProductCost)}</strong>
                </p>
                <p>
                  {isKm ? 'ចំណេញដុល៖' : 'Gross profit:'}{' '}
                  <strong>{fmt(todaySummary.grossProfit)}</strong>
                </p>
                <p>
                  {isKm ? 'ចំណាយហាង៖' : 'Business expenses:'}{' '}
                  <strong>{fmt(todaySummary.businessExpenses)}</strong>
                </p>
                <p className="text-brand">
                  {isKm ? 'ចំណេញសុទ្ធប៉ាន់ស្មាន៖' : 'Estimated net profit:'}{' '}
                  <strong>{fmt(todaySummary.estimatedNetProfit)}</strong>
                </p>
              </div>

              <div className="pt-1.5 border-t border-canvas-alt space-y-0.5 tabular-nums text-[13px]">
                <p>
                  {isKm ? 'ចំនួនវិក្កយបត្រ៖' : 'Transactions:'} {todaySummary.transactionCount}
                </p>
                <p>
                  {isKm ? 'សាច់ប្រាក់៖' : 'Cash:'} {fmt(todaySummary.cashTotal)}
                </p>
                <p>
                  KHQR: {fmt(todaySummary.khqrTotal)}
                </p>
              </div>

              <p className="pt-2 font-semibold text-brand-strong">
                {isKm
                  ? `ថ្ងៃនេះហាងរបស់អ្នកចំណេញប៉ាន់ស្មានបាន ${fmt(todaySummary.estimatedNetProfit)}។`
                  : `Your business earned an estimated ${fmt(todaySummary.estimatedNetProfit)} today.`}
              </p>
              {todaySummary.hasMissingCosts && (
                <p className="text-warn">{labels.telegramMissingCosts}</p>
              )}
            </div>
          </div>

          {/* Telegram Inline Action Button */}
          <button
            type="button"
            onClick={() => navigate('reports')}
            className="pressable w-full min-h-[44px] rounded-xl bg-surface/95 border border-line-strong text-info text-[13px] font-bold shadow-xs flex items-center justify-center"
          >
            {isKm ? 'មើលរបាយការណ៍ពេញលេញ' : 'View full report'}
          </button>
        </div>

        <p className="text-[12px] text-ink-muted text-center pt-2">
          {labels.telegramSimulatedNote}
        </p>
      </main>
    </div>
  );
};
