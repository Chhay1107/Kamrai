import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import { dateInZone, reportDocument, type ReportPeriod } from '../utils/documents';
import { downloadDocument } from '../services/documents';
import { PaperPreview } from './PaperPreview';
import { Button, SegmentedControl } from './ui';

export function ReportDocuments() {
  const { shop, sales, expenses, telegram, telegramIntegration, showToast, reportRange, setReportRange } = useApp();
  const labels = t(shop.language);
  const period: ReportPeriod = reportRange === 'week' ? 'weekly' : 'daily';
  const [busy, setBusy] = useState(false);
  const timeZone = telegramIntegration.status?.timeZone || 'Asia/Phnom_Penh';
  const model = reportDocument(shop, sales, expenses, period, dateInZone(new Date(), timeZone), telegram.reportLanguage);
  const download = async () => {
    setBusy(true);
    try { await downloadDocument(period, { shop, sales, expenses, telegram }, `kamrai-${period}.pdf`); }
    catch { showToast(labels.pdfFailed, 'error'); }
    finally { setBusy(false); }
  };
  const send = async () => {
    try { if (await telegramIntegration.sendReport(period, true)) showToast(labels.reportPdfSent); }
    catch { showToast(labels.telegramSendFailed, 'error'); }
  };
  return (
    <section className="card-elevated rounded-2xl p-4 space-y-3">
      <h2 className="text-[14px] font-bold">{labels.pdfReportsTitle}</h2>
      <SegmentedControl value={period} onChange={(value: ReportPeriod) => setReportRange(value === 'weekly' ? 'week' : 'today')}
        options={[{ value: 'daily', label: labels.dailyPdf }, { value: 'weekly', label: labels.weeklyPdf }]} />
      <p className="text-[12px] text-[#64748B]">{period === 'weekly' ? labels.weeklyPeriodNote : model.date}</p>
      <div className="grid grid-cols-2 gap-2 text-[13px]">
        {[model.totals[0], model.totals.find(total => total.emphasis)!].map(total => <div key={total.label} className="rounded-xl bg-[#F7F8FA] p-3">
          <p className="text-[11px] text-[#64748B]">{total.label}</p>
          <p className="font-bold text-[16px] tabular-nums mt-1">{total.value}</p>
        </div>)}
      </div>
      <details>
        <summary className="pressable min-h-[44px] py-3 text-[13px] font-semibold text-[#15803D] cursor-pointer">{labels.previewReportPdf}</summary>
        <PaperPreview document={model} />
      </details>
      <div className="grid grid-cols-2 gap-2">
        <Button size="md" variant="secondary" disabled={busy} onClick={download}>{busy ? labels.telegramWorking : labels.downloadReportPdf}</Button>
        <Button size="md" disabled={telegramIntegration.busy || !telegram.connected || !telegramIntegration.status?.ready} onClick={send}>{labels.sendReportPdf}</Button>
      </div>
    </section>
  );
}
