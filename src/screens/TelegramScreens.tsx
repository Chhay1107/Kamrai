import { useFinancialSummary } from '../hooks/useServerFigures';
import React, { useMemo, useState } from 'react';
import { useConnected } from '../context/ConnectedContext';
import { sendOwnerReport } from '../services/documents';
import { setDigest } from '../lib/db';
import { useCloudSave } from '../hooks/useApproval';
import { writeError } from '../i18n/profitExperience';
import type { TelegramSettings } from '../types/kamrai';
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

  // Onboarding allows any hour: keep the saved one visible (and selected) next to the usual evening choices.
  const times = [...new Set(['19:00', '20:00', '21:00', '22:00', telegram.deliveryTime])].sort();

  const handleConnect = async () => {
    try { await connect(); } catch { /* The connection panel displays the error. */ }
  };
  const handleDisconnect = async () => {
    try { await disconnect(); } catch { /* The connection panel displays the error. */ }
  };
  // Cloud shop: the owner signed in through Telegram, so reports go to that chat; settings are saved on the server.
  const cloud = useConnected();
  const save = useCloudSave();
  const [cloudBusy, setCloudBusy] = useState(false);
  const isConnected = cloud ? true : telegram.connected;
  const ready = cloud ? true : status?.ready;
  const working = cloud ? cloudBusy : busy;
  const setPref = (patch: Partial<TelegramSettings>) => {
    if (!cloud) { updateTelegram(patch); return; }
    const next = { ...telegram, ...patch };
    const hour = Number(next.deliveryTime.slice(0, 2));
    save.ask(labels.telegramTitle, `${next.dailyReportEnabled ? labels.dailyReportToggle : (shop.language === 'km' ? 'បិទរបាយការណ៍ប្រចាំថ្ងៃ' : 'Daily report off')} · ${next.deliveryTime}`, async () => {
      if (patch.deliveryTime) await cloud.client.setReportHour(cloud.bootstrap.shop_id, hour);
      if (patch.dailyReportEnabled !== undefined) await setDigest(cloud.bootstrap.shop_id, patch.dailyReportEnabled);
      updateTelegram(patch);
    });
  };
  const sendCloud = async (kind: 'daily' | 'weekly') => {
    if (!cloud || cloudBusy) return;
    setCloudBusy(true);
    try {
      await sendOwnerReport(kind, { shopId: cloud.bootstrap.shop_id, date: cloud.businessDate }, await cloud.client.accessToken());
      showToast(kind === 'weekly' ? labels.reportPdfSent : labels.telegramReportSent);
    } catch (err) { showToast(writeError(err, shop.language), 'error'); }
    finally { setCloudBusy(false); }
  };
  const handleSend = async () => {
    if (cloud) return sendCloud('daily');
    try { if (await sendReport()) showToast(labels.telegramReportSent); }
    catch { /* The connection panel displays the error. */ }
  };
  const handleWeekly = async () => {
    if (cloud) return sendCloud('weekly');
    try { if (await sendReport('weekly')) showToast(labels.reportPdfSent); }
    catch { showToast(labels.telegramSendFailed, 'error'); }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader title={labels.telegramTitle} onBack={goBack} />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {!cloud && problemMessage && (
          <p role="status" className="rounded-xl bg-[#FEF3C7] border border-[#FDE68A] p-3 text-[13px] text-[#92400E]">
            {problemMessage}
          </p>
        )}
        {!cloud && problem === 'session' && (
          <Button variant="secondary" onClick={() => void telegramIntegration.resetSession()}>
            {labels.telegramReconnectBrowser}
          </Button>
        )}
        {/* Hero Card */}
        <section className="card-elevated rounded-2xl p-4 space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#E0F2FE] text-[#0284C7] flex items-center justify-center">
            <PaperPlaneTilt size={24} weight="fill" />
          </div>
          <div>
            <h2 className="text-[18px] font-extrabold text-[#17314B] leading-snug">
              {labels.telegramHeading}
            </h2>
            <p className="text-[13px] text-[#64748B] mt-1 leading-relaxed">
              {labels.telegramDesc}
            </p>
          </div>

          <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between gap-2">
            <div>
              {isConnected ? (
                <StatusBadge tone="success">
                  <CheckCircle size={13} weight="fill" />
                  <span>{labels.telegramConnected}</span>
                </StatusBadge>
              ) : (
                <StatusBadge tone="neutral">{labels.telegramNotConnected}</StatusBadge>
              )}
              {isConnected && (
                <p className="text-[12px] text-[#64748B] mt-1 font-medium">
                  {cloud ? cloud.bootstrap.name : telegram.accountName}
                </p>
              )}
            </div>

            {cloud ? null : telegram.connected || connectionUrl ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleDisconnect}
                className="pressable px-3 py-2 rounded-xl border border-[#E2E8F0] text-[12px] font-semibold text-[#DC2626]"
              >
                {labels.disconnectTelegramBtn}
              </button>
            ) : (
              <Button fullWidth={false} size="md" disabled={busy || !status?.ready} onClick={handleConnect}>
                {busy ? labels.telegramWorking : labels.connectTelegramBtn}
              </Button>
            )}
          </div>
          {!cloud && connectionUrl && (
            <div className="rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] p-3 space-y-3">
              <p className="text-[13px] text-[#075985]">{labels.telegramLinkInstructions}</p>
              <a href={connectionUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
                className="pressable flex min-h-[44px] items-center justify-center rounded-xl bg-[#0284C7] px-3 text-[14px] font-bold text-white">
                {labels.telegramOpenBot}
              </a>
              <button type="button" disabled={busy} onClick={handleConnect}
                className="pressable min-h-[44px] text-[12px] font-semibold text-[#075985] underline">
                {labels.telegramNewLink}
              </button>
            </div>
          )}
          {isConnected && (
            <div className="space-y-2">
              <Button variant="secondary" disabled={working || !ready} onClick={handleSend}>
                {working ? labels.telegramWorking : labels.telegramSendNow}
              </Button>
              <Button variant="secondary" disabled={working || !ready} onClick={handleWeekly}>{labels.weeklyReportButton}</Button>
            </div>
          )}
        </section>

        {/* Preferences */}
        <section className="card-elevated rounded-2xl p-4 space-y-4">
          {!cloud && <label className="min-h-[44px] flex items-center gap-3 text-[14px] font-semibold">
            <input type="checkbox" className="w-5 h-5 accent-[#3B7CB9]" checked={telegram.dailyPdfEnabled !== false}
              onChange={e => updateTelegram({ dailyPdfEnabled: e.target.checked })} />
            {labels.attachDailyPdf}
          </label>}
          <div className="flex items-center justify-between gap-3">
            <span id="telegram-daily-label" className="text-[14px] font-bold text-[#17314B]">{labels.dailyReportToggle}</span>
            <button
              type="button"
              role="switch"
              aria-labelledby="telegram-daily-label"
              aria-checked={telegram.dailyReportEnabled}
              onClick={() =>
                setPref({ dailyReportEnabled: !telegram.dailyReportEnabled })
              }
              className={`pressable w-12 h-7 rounded-full p-0.5 transition-colors flex items-center ${
                telegram.dailyReportEnabled ? 'bg-[#3B7CB9] justify-end' : 'bg-[#CBD5E1] justify-start'
              }`}
            >
              <span className="w-6 h-6 rounded-full bg-white shadow-xs" />
            </button>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
            <p className="text-[13px] font-semibold text-[#17314B] flex items-center gap-1.5">
              <Clock size={16} className="text-[#64748B]" />
              <span>{labels.deliveryTimeLabel}</span>
            </p>
            <div className="grid grid-cols-4 gap-2">
              {times.map((tm) => (
                <button
                  key={tm}
                  type="button"
                  onClick={() => setPref({ deliveryTime: tm })}
                  aria-pressed={telegram.deliveryTime === tm}
                  className={`pressable min-h-[40px] rounded-xl text-[13px] font-bold tabular-nums border ${
                    telegram.deliveryTime === tm
                      ? 'bg-[#3B7CB9] text-white border-[#3B7CB9]'
                      : 'bg-white text-[#17314B] border-[#E2E8F0]'
                  }`}
                >
                  {tm}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[12px] text-[#64748B]">{status?.timeZone || 'Asia/Phnom_Penh'}</p>

          {!cloud && <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
            <p className="text-[13px] font-semibold text-[#17314B] flex items-center gap-1.5">
              <Translate size={16} className="text-[#64748B]" />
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
          </div>}
        </section>

        <Button onClick={() => navigate('telegram-preview')}>
          {labels.previewReportBtn}
        </Button>
        <div className="space-y-1 text-[12px] text-[#64748B]">
          {!cloud && <p>{labels.botCommandsNote}</p>}
          {!cloud && <p>{labels.telegramLocalNote}</p>}
          {status?.lastSyncedAt && <p>{labels.telegramLastSynced}: {new Date(status.lastSyncedAt).toLocaleString(
            shop.language === 'km' ? 'km-KH' : 'en-US', { timeZone: status.timeZone })}</p>}
          {status?.lastDelivery && <p>{labels.telegramLastDelivery}: {status.lastDelivery}</p>}
        </div>
      </main>
      {save.dialog}
    </div>
  );
};

/* ---------------- SCREEN 21: TELEGRAM REPORT PREVIEW ---------------- */
export const TelegramPreviewScreen: React.FC = () => {
  const { shop, sales, expenses, telegram, updateTelegram, navigate, goBack } = useApp();
  const labels = t(shop.language);

  const previewLang = telegram.reportLanguage;

  const todayKey = getOffsetDateKey(0);
  const todaySales = useMemo(() => sales.filter((s) => toLocalDateKey(s.createdAt) === todayKey), [sales, todayKey]);
  const todayExp = useMemo(() => expenses.filter((e) => e.date === todayKey), [expenses, todayKey]);
  const todaySummary = useFinancialSummary(todaySales, todayExp, todayKey, todayKey);

  const fmt = (val: number) => formatMoney(val, shop.currency, shop.exchangeRate);

  const isKm = previewLang === 'km';

  return (
    <div className="flex-1 flex flex-col bg-[#E5EEF5] animate-screen-enter overflow-hidden">
      <TopHeader
        title={labels.telegramPreviewTitle}
        onBack={goBack}
        rightSlot={
          <button
            type="button"
            onClick={() => updateTelegram({ reportLanguage: isKm ? 'en' : 'km' })}
            className="pressable min-h-[36px] px-2.5 rounded-lg bg-white border border-[#E2E8F0] text-[12px] font-bold text-[#17314B]"
          >
            {isKm ? 'EN' : 'ខ្មែរ'}
          </button>
        }
      />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-3">
        {/* Telegram report preview */}
        <div className="flex justify-center">
          <span className="px-3 py-1 rounded-full bg-[#17314B]/20 text-white text-[11px] font-semibold">
            {isKm ? 'ថ្ងៃនេះ' : 'Today'} · {telegram.deliveryTime}
          </span>
        </div>

        {/* Telegram Chat Bubble */}
        <div className="max-w-[330px] space-y-1.5">
          <div className="bg-white rounded-2xl rounded-tl-sm p-4 shadow-sm border border-[#CBD5E1]/60 space-y-2.5">
            <div className="flex items-center gap-2 pb-2 border-b border-[#E2E8F0]">
              <img src={`${import.meta.env.BASE_URL}assets/brand/kamrai-icon.png`} alt="" className="w-7 h-7 rounded-full" />
              <span className="text-[13px] font-bold text-[#0284C7]">{labels.telegramBotName}</span>
            </div>

            <div className="text-[13.5px] leading-relaxed text-[#17314B] space-y-1">
              <p className="font-extrabold text-[14px]">
                {isKm ? 'របាយការណ៍ហាងប្រចាំថ្ងៃ កម្រៃ' : 'Kamrai Daily Shop Report'}
              </p>
              <p className="text-[#64748B] font-semibold">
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
                <p className="text-[#3B7CB9]">
                  {isKm ? 'ចំណេញសុទ្ធប៉ាន់ស្មាន៖' : 'Estimated net profit:'}{' '}
                  <strong>{fmt(todaySummary.estimatedNetProfit)}</strong>
                </p>
              </div>

              <div className="pt-1.5 border-t border-[#F1F5F9] space-y-0.5 tabular-nums text-[13px]">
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

              <p className="pt-2 font-semibold text-[#1F4E7A]">
                {isKm
                  ? `ថ្ងៃនេះហាងរបស់អ្នកចំណេញប៉ាន់ស្មានបាន ${fmt(todaySummary.estimatedNetProfit)}។`
                  : `Your business earned an estimated ${fmt(todaySummary.estimatedNetProfit)} today.`}
              </p>
              {todaySummary.hasMissingCosts && (
                <p className="text-[#92400E]">{labels.telegramMissingCosts}</p>
              )}
            </div>
          </div>

          {/* Telegram Inline Action Button */}
          <button
            type="button"
            onClick={() => navigate('reports')}
            className="pressable w-full min-h-[44px] rounded-xl bg-white/95 border border-[#CBD5E1] text-[#0284C7] text-[13px] font-bold shadow-xs flex items-center justify-center"
          >
            {isKm ? 'មើលរបាយការណ៍ពេញលេញ' : 'View full report'}
          </button>
        </div>

        <p className="text-[11px] text-[#475569] text-center pt-2">
          {labels.telegramSimulatedNote}
        </p>
      </main>
    </div>
  );
};
