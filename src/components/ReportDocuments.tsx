import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import { dateInZone, reportDocument, shiftDate, type ReportPeriod } from '../utils/documents';
import { downloadDocument, downloadOwnerDocument, sendOwnerReport } from '../services/documents';
import { useConnected } from '../context/ConnectedContext';
import { useFinancialSummary } from '../hooks/useServerFigures';
import { formatMoney, getOffsetDateKey } from '../utils/calculations';
import { writeError } from '../i18n/profitExperience';
import { PaperPreview } from './PaperPreview';
import { Button, SegmentedControl } from './ui';

export function ReportDocuments() {
  const { shop, sales, expenses, telegram, telegramIntegration, showToast, reportRange, setReportRange } = useApp();
  const labels = t(shop.language);
  const period: ReportPeriod = reportRange === 'week' ? 'weekly' : 'daily';
  const [busy, setBusy] = useState(false);
  const timeZone = telegramIntegration.status?.timeZone || 'Asia/Phnom_Penh';
  const model = reportDocument(shop, sales, expenses, period, dateInZone(new Date(), timeZone), telegram.reportLanguage);
  // Cloud shop: totals and PDFs come from the server (owner_document); weekly = the 7 days ending today.
  const cloud = useConnected();
  const localToday = getOffsetDateKey(0);
  const server = useFinancialSummary([], [], period === 'weekly' ? getOffsetDateKey(6) : localToday, localToday);
  const today = cloud?.businessDate ?? localToday, from = period === 'weekly' ? shiftDate(today, -6) : today;
  const money = (n: number) => formatMoney(n, shop.currency, shop.exchangeRate);
  const figures = cloud
    ? [{ label: labels.salesLabel, value: money(server.totalSales) }, { label: labels.estimatedProfit, value: server.hasMissingCosts ? labels.incompleteCostBadge : money(server.estimatedNetProfit) }]
    : [model.totals[0], model.totals.find(total => total.emphasis)!];
  const download = async () => {
    setBusy(true);
    try {
      if (cloud) await downloadOwnerDocument(period, { shopId: cloud.bootstrap.shop_id, date: today }, await cloud.client.accessToken(), `kamrai-${period}.pdf`);
      else await downloadDocument(period, { shop, sales, expenses, telegram }, `kamrai-${period}.pdf`);
    }
    catch { showToast(labels.pdfFailed, 'error'); }
    finally { setBusy(false); }
  };
  const send = async () => {
    if (cloud) {
      setBusy(true);
      try { await sendOwnerReport(period, { shopId: cloud.bootstrap.shop_id, date: today }, await cloud.client.accessToken()); showToast(labels.reportPdfSent); }
      catch (err) { showToast(writeError(err, shop.language), 'error'); }
      finally { setBusy(false); }
      return;
    }
    try { if (await telegramIntegration.sendReport(period, true)) showToast(labels.reportPdfSent); }
    catch { showToast(labels.telegramSendFailed, 'error'); }
  };
  return (
    <section className="card-elevated rounded-2xl p-4 space-y-3">
      <h2 className="text-[14px] font-bold">{labels.pdfReportsTitle}</h2>
      <SegmentedControl value={period} onChange={(value: ReportPeriod) => setReportRange(value === 'weekly' ? 'week' : 'today')}
        options={[{ value: 'daily', label: labels.dailyPdf }, { value: 'weekly', label: labels.weeklyPdf }]} />
      <p className="text-[12px] text-[#64748B]">{cloud ? (period === 'weekly' ? `${from} – ${today}` : today) : period === 'weekly' ? labels.weeklyPeriodNote : model.date}</p>
      <div className="grid grid-cols-2 gap-2 text-[13px]">
        {figures.map(total => <div key={total.label} className="rounded-xl bg-[#F7F8FA] p-3">
          <p className="text-[11px] text-[#64748B]">{total.label}</p>
          <p className="font-bold text-[16px] tabular-nums mt-1">{total.value}</p>
        </div>)}
      </div>
      {!cloud && <details>
        <summary className="pressable min-h-[44px] py-3 text-[13px] font-semibold text-[#3B7CB9] cursor-pointer">{labels.previewReportPdf}</summary>
        <PaperPreview document={model} />
      </details>}
      <div className="grid grid-cols-2 gap-2">
        <Button size="md" variant="secondary" disabled={busy} onClick={download}>{busy ? labels.telegramWorking : labels.downloadReportPdf}</Button>
        <Button size="md" disabled={cloud ? busy : telegramIntegration.busy || !telegram.connected || !telegramIntegration.status?.ready} onClick={send}>{labels.sendReportPdf}</Button>
      </div>
    </section>
  );
}
