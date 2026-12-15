import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import { invoiceDocument, templateFor } from '../utils/documents';
import type { InvoiceTemplate, Sale } from '../types/kamrai';
import { PaperPreview } from '../components/PaperPreview';
import { Button, FormField, SegmentedControl, TopHeader } from '../components/ui';
import { writeError } from '../i18n/profitExperience';

/** `initial`/`onSave` connect the same editor to the server (connected shops); without them it edits local state. */
export function InvoiceTemplateScreen({ initial, onSave }: { initial?: InvoiceTemplate; onSave?: (template: InvoiceTemplate) => Promise<void> } = {}) {
  const { shop, sales, updateShop, goBack, showToast } = useApp();
  const labels = t(shop.language);
  const [template, setTemplate] = useState<InvoiceTemplate>(() => initial ?? templateFor(shop));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave?.(template);
      updateShop({ invoiceTemplate: template }); showToast(labels.toastSaved); goBack();
    } catch (error) { showToast(writeError(error, shop.language), 'error'); }  // input is kept for retry
    finally { setSaving(false); }
  };
  const sample: Sale = sales[0] || { id: 'PREVIEW', items: [], subtotal: 0, discount: 0, total: 0,
    paymentMethod: 'cash', status: 'completed', createdAt: new Date().toISOString() };
  const change = (patch: Partial<InvoiceTemplate>) => setTemplate(prev => ({ ...prev, ...patch }));
  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] overflow-hidden">
      <TopHeader title={labels.invoiceTemplateTitle} onBack={goBack} />
      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        <div className="card-elevated rounded-2xl p-4 space-y-4">
          <FormField label={labels.invoiceBusinessName} placeholder={shop.name} maxLength={120} value={template.businessName}
            onChange={e => change({ businessName: e.target.value })} />
          <FormField label={labels.invoicePhone} type="tel" maxLength={60} value={template.phone}
            onChange={e => change({ phone: e.target.value })} />
          <FormField label={labels.invoiceFooter} maxLength={500} value={template.footer}
            onChange={e => change({ footer: e.target.value })} />
          <p className="text-[13px] font-semibold">{labels.reportLanguageLabel}</p>
          <SegmentedControl value={template.language} onChange={language => change({ language })}
            options={[{ value: 'km', label: 'ខ្មែរ' }, { value: 'en', label: 'English' }]} />
          <p className="text-[13px] font-semibold">{labels.invoiceAccent}</p>
          <SegmentedControl value={template.accent} onChange={accent => change({ accent })}
            options={[{ value: 'green', label: labels.invoiceGreen }, { value: 'ink', label: labels.invoiceInk }, { value: 'blue', label: labels.invoiceBlue }]} />
          <label className="flex min-h-[44px] gap-3 items-center text-[13px] font-semibold">
            <input type="checkbox" className="w-5 h-5 accent-[#15803D]" checked={template.showSignature}
              onChange={e => change({ showSignature: e.target.checked })} />
            {labels.invoiceSignatures}
          </label>
          <p className="text-[12px] text-[#64748B]">{labels.invoiceTemplateNote}</p>
        </div>
        <h2 className="text-[14px] font-bold">{labels.invoicePreview}</h2>
        <PaperPreview document={invoiceDocument({ ...shop, invoiceTemplate: template }, sample)} />
      </main>
      <div className="shrink-0 bg-white border-t border-[#E2E8F0] p-4 safe-bottom">
        <Button disabled={saving} onClick={() => void save()}>{labels.saveInvoiceTemplate}</Button>
      </div>
    </div>
  );
}
