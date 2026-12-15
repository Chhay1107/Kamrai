import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import type { Sale } from '../types/kamrai';
import { invoiceDocument } from '../utils/documents';
import { downloadDocument, downloadOwnerDocument } from '../services/documents';
import { useConnected } from '../context/ConnectedContext';
import { PaperPreview } from './PaperPreview';
import { Button } from './ui';

export function InvoicePanel({ sale, expanded = false }: { sale: Sale; expanded?: boolean }) {
  const { shop, telegram, telegramIntegration, navigate, showToast } = useApp();
  const labels = t(shop.language);
  const [busy, setBusy] = useState(false);
  const cloud = useConnected();
  const model = invoiceDocument(shop, sale, telegramIntegration.status?.timeZone);
  const download = async () => {
    setBusy(true);
    try {
      // Cloud shop: the receipt PDF is rendered from the saved sale on the server.
      if (cloud) await downloadOwnerDocument('invoice', { shopId: cloud.bootstrap.shop_id, saleId: sale.id }, await cloud.client.accessToken(), `invoice-${sale.id}.pdf`);
      else await downloadDocument('invoice', { shop, sales: [sale], expenses: [], telegram }, `invoice-${sale.id}.pdf`);
    }
    catch { showToast(labels.pdfFailed, 'error'); }
    finally { setBusy(false); }
  };
  const send = async () => {
    try { if (await telegramIntegration.sendInvoice(sale.id)) showToast(labels.invoiceSent); }
    catch { showToast(labels.telegramSendFailed, 'error'); }
  };
  return (
    <section className="space-y-3 text-left">
      <details open={expanded || undefined} className="group">
        <summary className="pressable min-h-[44px] py-3 text-[14px] font-bold text-[#17314B] cursor-pointer">{labels.invoicePreview}</summary>
        <PaperPreview document={model} />
      </details>
      <div className="grid grid-cols-2 gap-2">
        <Button size="md" variant="secondary" disabled={busy} onClick={download}>{busy ? labels.telegramWorking : labels.downloadInvoice}</Button>
        {!cloud && <Button size="md" variant="secondary" disabled={telegramIntegration.busy || !telegram.connected || !telegramIntegration.status?.ready}
          onClick={send}>{labels.sendInvoice}</Button>}
      </div>
      <button type="button" onClick={() => navigate('invoice-template')}
        className="pressable min-h-[44px] text-[12px] font-semibold text-[#3B7CB9] underline">{labels.editInvoiceTemplate}</button>
    </section>
  );
}
