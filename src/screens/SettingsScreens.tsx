import { useCloudSave } from '../hooks/useApproval';
import * as cloudWrites from '../data/cloudWrites';
import { writeError } from '../i18n/profitExperience';
import React, { useState } from 'react';
import {
  ArrowCounterClockwise,
  CaretRight,
  PaperPlaneTilt,
  Question,
  Receipt,
  ShoppingBagOpen,
  Storefront,
  Translate,
} from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import type { Language, BusinessType, Currency } from '../types/kamrai';
import { miniAppRequest } from '../services/miniapp';
import {
  BottomSheet,
  Button,
  ConfirmDialog,
  FormField,
  SegmentedControl,
  StatusBadge,
  TopHeader,
} from '../components/ui';

/* ---------------- SCREEN 22: SHOP SETTINGS ---------------- */
export const SettingsScreen: React.FC = () => {
  const {
    shop,
    cloudSync,
    telegram,
    updateShop,
    setLanguage,
    applyProductTemplate,
    resetDemoData,
    restartOnboarding,
    navigate,
    goBack,
    showToast,
  } = useApp();
  const labels = t(shop.language);
  const save = useCloudSave();

  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [nameInput, setNameInput] = useState(shop.name);
  const [categoryInput, setCategoryInput] = useState<BusinessType>(shop.businessType);
  const [helpOpen, setHelpOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const sendFeedback = async () => {
    setSendingFeedback(true);
    try {
      await miniAppRequest('feedback', 'POST', { message: feedback });
      setFeedback(''); setFeedbackOpen(false);
      showToast(shop.language === 'km' ? 'បានផ្ញើមតិយោបល់។ សូមអរគុណ!' : 'Feedback saved. Thank you!');
    } catch { showToast(shop.language === 'km' ? 'មិនអាចផ្ញើបាន។ សូមសាកល្បងម្ដងទៀត។' : 'Could not send feedback. Please retry.', 'error'); }
    finally { setSendingFeedback(false); }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) return;
    if (save.cloud) {
      const name = nameInput.trim(), businessType = categoryInput;
      setEditProfileOpen(false);
      save.ask(labels.settingsTitle, `${name} · ${labels.businessTypes[businessType]}`, async () => {
        await cloudWrites.saveShopProfile(save.shopId, name, businessType);
        updateShop({ name, businessType });
      });
      return;
    }
    updateShop({ name: nameInput.trim(), businessType: categoryInput });
    setEditProfileOpen(false);
    showToast(labels.toastSaved);
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden relative">
      <TopHeader title={labels.settingsTitle} onBack={goBack} />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {/* Shop Profile Card */}
        <button
          type="button"
          onClick={() => {
            setNameInput(shop.name);
            setCategoryInput(shop.businessType);
            setEditProfileOpen(true);
          }}
          className="pressable w-full card-elevated rounded-2xl p-4 flex items-center justify-between gap-3 text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-[#E6F0FA] text-[#3B7CB9] flex items-center justify-center shrink-0">
              <Storefront size={24} weight="duotone" />
            </div>
            <div className="min-w-0">
              <p className="text-[16px] font-extrabold text-[#17314B] truncate">{shop.name}</p>
              <p className="text-[13px] text-[#64748B]">{labels.businessTypes[shop.businessType]}</p>
            </div>
          </div>
          <CaretRight size={18} className="text-[#64748B]" />
        </button>

        {/* Language & Currency */}
        <section className="card-elevated rounded-2xl p-4 space-y-4">
          <div className="space-y-2">
            <p className="text-[13px] font-bold text-[#17314B] flex items-center gap-1.5">
              <Translate size={16} className="text-[#3B7CB9]" />
              <span>{labels.languageLabel}</span>
            </p>
            <SegmentedControl
              value={shop.language}
              onChange={(lang: Language) => {
                if (!save.cloud) { setLanguage(lang); return; }
                void cloudWrites.saveLanguage(save.shopId, lang).then(() => setLanguage(lang))
                  .catch((err) => showToast(writeError(err, shop.language), 'error'));
              }}
              options={[
                { value: 'en', label: 'English' },
                { value: 'km', label: 'ខ្មែរ (Khmer)' },
              ]}
            />
          </div>

          <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
            <p className="text-[13px] font-bold text-[#17314B]">{labels.defaultCurrencyLabel}</p>
            {save.cloud ? <p className="text-[14px] font-semibold text-[#17314B]">{shop.currency === 'USD' ? 'USD ($)' : 'KHR (៛)'}</p> : <SegmentedControl
              value={shop.currency}
              onChange={(curr: Currency) => updateShop({ currency: curr })}
              options={[
                { value: 'USD', label: 'USD ($)' },
                { value: 'KHR', label: 'KHR (៛)' },
              ]}
            />}
            <p className="text-[11px] text-[#64748B]">{labels.exchangeRateNote}</p>
          </div>
        </section>

        {/* Integrations & Tools */}
        <section className="card-elevated rounded-2xl divide-y divide-[#E2E8F0] overflow-hidden">
          {cloudSync && <button type="button" onClick={() => setFeedbackOpen(true)}
            className="pressable w-full min-h-[48px] px-4 py-3.5 text-left text-[14px] font-semibold text-[#3B7CB9]">
            {shop.language === 'km' ? 'ផ្ញើមតិយោបល់សម្រាប់ការសាកល្បង' : 'Send pilot feedback'}
          </button>}
          <button type="button" onClick={() => navigate('invoice-template')}
            className="pressable w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F7F8FA]">
            <div className="flex items-center gap-3">
              <Receipt size={20} className="text-[#3B7CB9]" />
              <span className="text-[14px] font-semibold text-[#17314B]">{labels.invoiceTemplateTitle}</span>
            </div>
            <CaretRight size={18} className="text-[#64748B]" />
          </button>
          <button
            type="button"
            onClick={() => navigate('telegram')}
            className="pressable w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F7F8FA]"
          >
            <div className="flex items-center gap-3">
              <PaperPlaneTilt size={20} className="text-[#0284C7]" weight="fill" />
              <span className="text-[14px] font-semibold text-[#17314B]">
                {labels.telegramReportsRow}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge tone={telegram.connected ? 'success' : 'neutral'}>
                {telegram.connected ? labels.telegramConnected : 'Off'}
              </StatusBadge>
              <CaretRight size={18} className="text-[#64748B]" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('expense-history')}
            className="pressable w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F7F8FA]"
          >
            <div className="flex items-center gap-3">
              <Receipt size={20} className="text-[#D97706]" />
              <span className="text-[14px] font-semibold text-[#17314B]">
                {labels.expenseHistoryTitle}
              </span>
            </div>
            <CaretRight size={18} className="text-[#64748B]" />
          </button>

          {!save.cloud && <button
            type="button"
            onClick={() => applyProductTemplate(shop.businessType)}
            className="pressable w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F7F8FA]"
          >
            <div className="flex items-center gap-3">
              <ShoppingBagOpen size={20} className="text-[#3B7CB9]" />
              <span className="text-[14px] font-semibold text-[#17314B]">
                {labels.productTemplatesRow}
              </span>
            </div>
            <CaretRight size={18} className="text-[#64748B]" />
          </button>}

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="pressable w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F7F8FA]"
          >
            <div className="flex items-center gap-3">
              <Question size={20} className="text-[#64748B]" />
              <span className="text-[14px] font-semibold text-[#17314B]">
                {labels.helpSupportRow}
              </span>
            </div>
            <CaretRight size={18} className="text-[#64748B]" />
          </button>
        </section>

        {/* Usability Testing Demo Controls */}
        {!cloudSync && !save.cloud && <section className="space-y-2.5 pt-2 pb-4">
          <Button variant="secondary" onClick={() => setResetConfirmOpen(true)}>
            <ArrowCounterClockwise size={18} />
            <span>{labels.resetDemoData}</span>
          </Button>
          <Button variant="tertiary" onClick={restartOnboarding}>
            {labels.restartOnboarding}
          </Button>
        </section>}
      </main>

      <BottomSheet open={feedbackOpen} onClose={() => setFeedbackOpen(false)} title={shop.language === 'km' ? 'មតិយោបល់' : 'Pilot feedback'}>
        <div className="space-y-4">
          <label htmlFor="pilot-feedback" className="text-[14px] font-semibold">{shop.language === 'km' ? 'តើមានអ្វីត្រូវកែលម្អ?' : 'What should we improve?'}</label>
          <textarea id="pilot-feedback" rows={5} maxLength={2000} value={feedback} onChange={e => setFeedback(e.target.value)}
            className="w-full rounded-xl border border-[#CBD5E1] p-3 text-[14px]" />
          <Button disabled={sendingFeedback || !feedback.trim()} onClick={() => void sendFeedback()}>
            {shop.language === 'km' ? 'ផ្ញើមតិយោបល់' : 'Send feedback'}
          </Button>
        </div>
      </BottomSheet>

      {/* Edit Shop Profile Sheet */}
      <BottomSheet
        open={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
        title={labels.shopProfileSection}
      >
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <FormField
            label={labels.shopNameLabel}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
          />
          <div className="space-y-2">
            <p className="text-[14px] font-semibold text-[#17314B]">{labels.businessTypeLabel}</p>
            <div className="flex flex-wrap gap-2">
              {(['grocery', 'food', 'clothing', 'market', 'other'] as BusinessType[]).map((bt) => (
                <button
                  key={bt}
                  type="button"
                  onClick={() => setCategoryInput(bt)}
                  className={`pressable min-h-[38px] px-3 rounded-lg text-[13px] font-semibold border ${
                    categoryInput === bt
                      ? 'bg-[#3B7CB9] text-white border-[#3B7CB9]'
                      : 'bg-white text-[#17314B] border-[#E2E8F0]'
                  }`}
                >
                  {labels.businessTypes[bt]}
                </button>
              ))}
            </div>
          </div>
          <Button type="submit">{labels.saveChanges}</Button>
        </form>
      </BottomSheet>

      {/* Help Modal */}
      <BottomSheet open={helpOpen} onClose={() => setHelpOpen(false)} title={labels.helpModalTitle}>
        <div className="space-y-4">
          <p className="text-[14px] text-[#64748B] leading-relaxed">{labels.helpModalBody}</p>
          <Button variant="secondary" onClick={() => setHelpOpen(false)}>
            {labels.closeBtn}
          </Button>
        </div>
      </BottomSheet>

      {save.dialog}
      <ConfirmDialog
        open={resetConfirmOpen}
        title={labels.resetConfirmTitle}
        body={labels.resetConfirmBody}
        confirmLabel={labels.confirmReset}
        cancelLabel={labels.cancel}
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          setResetConfirmOpen(false);
          resetDemoData();
        }}
      />
    </div>
  );
};
