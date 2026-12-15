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
    <div className="flex-1 flex flex-col bg-canvas overflow-hidden">
      <TopHeader title={labels.invoiceTemplateTitle} onBack={goBack} />
      <div className="shrink-0 px-4 pt-1 pb-3 border-b border-line bg-canvas">
        <h2 className="sr-only">{labels.invoicePreview}</h2>
        <div className="max-h-[34dvh] overflow-y-auto rounded-xl shadow-sm">
          <PaperPreview document={invoiceDocument({ ...shop, invoiceTemplate: template }, sample)} />
        </div>
      </div>
      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        <div className="rounded-2xl bg-surface p-4 space-y-4">
          <FormField label={labels.invoiceBusinessName} placeholder={shop.name} maxLength={120} value={template.businessName}
            onChange={e => change({ businessName: e.target.value })} />
          <FormField label={labels.invoicePhone} type="tel" maxLength={60} value={template.phone}
            onChange={e => change({ phone: e.target.value })} />
          <FormField label={labels.invoiceFooter} maxLength={500} value={template.footer}
            onChange={e => change({ footer: e.target.value })} />
        </div>
        <div className="rounded-2xl bg-surface p-4 space-y-3">
          <p className="text-[14px] font-semibold">{labels.invoiceAccent}</p>
          <SegmentedControl value={template.accent} onChange={accent => change({ accent })}
            options={[{ value: 'green', label: labels.invoiceGreen }, { value: 'ink', label: labels.invoiceInk }, { value: 'blue', label: labels.invoiceBlue }]} />
          <p className="text-[14px] font-semibold">{labels.reportLanguageLabel}</p>
          <SegmentedControl value={template.language} onChange={language => change({ language })}
            options={[{ value: 'km', label: 'ខ្មែរ' }, { value: 'en', label: 'English' }]} />
          <label className="flex min-h-[48px] gap-3 items-center text-[14px] font-semibold">
            <input type="checkbox" className="w-5 h-5 accent-brand" checked={template.showSignature}
              onChange={e => change({ showSignature: e.target.checked })} />
            {labels.invoiceSignatures}
          </label>
        </div>
        <p className="px-1 text-[13px] text-ink-muted">{labels.invoiceTemplateNote}</p>
      </main>
      <div className="shrink-0 bg-surface border-t border-line p-4 safe-bottom">
        <Button disabled={saving} onClick={() => void save()}>{labels.saveInvoiceTemplate}</Button>
      </div>
    </div>
  );
}
