import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle,
  Coffee,
  Package,
  ShoppingCart,
  Storefront,
  Trash,
  TShirt,
  Translate,
  WarningCircle,
} from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t, fmtTemplate } from '../i18n/translations';
import { getTemplatesForCategory } from '../data/seedData';
import type { BusinessType, Currency, Product } from '../types/kamrai';
import { Button, FormField, TopHeader } from '../components/ui';
import { ProductVisual } from '../components/ProductVisual';
import {
  formatMoney,
  getDisplayProductName,
  parseMoneyInputToUsd,
  usdToInputValue,
} from '../utils/calculations';

/* ---------------- SCREEN 01: WELCOME ---------------- */
export const WelcomeScreen: React.FC = () => {
  const { shop, setLanguage, navigate, enterDemoShop } = useApp();
  const labels = t(shop.language);

  return (
    <div className="flex-1 flex flex-col justify-between bg-surface px-5 pt-4 pb-6 safe-bottom animate-screen-enter overflow-y-auto no-scrollbar">
      {/* Top bar with Brand + Language Switcher */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-brand flex items-center justify-center text-white font-extrabold text-[17px]">
            ក
          </div>
          <div>
            <span className="text-[17px] font-extrabold text-ink tracking-tight">
              {labels.appName}
            </span>
            <span className="ml-1.5 text-[13px] font-semibold text-ink-muted">
              {labels.appKhmer}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setLanguage(shop.language === 'en' ? 'km' : 'en')}
          className="pressable min-h-[40px] px-3 rounded-xl border border-line bg-canvas text-[13px] font-semibold text-ink flex items-center gap-1.5"
        >
          <Translate size={16} weight="bold" className="text-brand" />
          <span>{shop.language === 'en' ? 'ខ្មែរ' : 'English'}</span>
        </button>
      </div>

      {/* Notebook -> Digital App Illustration */}
      <div className="my-5 flex flex-col items-center">
        <div className="w-full max-w-[310px] rounded-2xl bg-canvas border border-line p-5 flex items-center justify-center">
          <svg
            viewBox="0 0 280 156"
            className="w-full h-auto"
            role="img"
            aria-label="Paper notebook transforming into Kamrai mobile shop app"
          >
            {/* Left: Paper Notebook */}
            <rect x="14" y="24" width="82" height="106" rx="8" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
            <line x1="28" y1="24" x2="28" y2="130" stroke="#FCA5A5" strokeWidth="1.5" />
            <line x1="36" y1="48" x2="82" y2="48" stroke="#E2E8F0" strokeWidth="2" strokeLinecap="round" />
            <line x1="36" y1="64" x2="76" y2="64" stroke="#E2E8F0" strokeWidth="2" strokeLinecap="round" />
            <line x1="36" y1="80" x2="80" y2="80" stroke="#E2E8F0" strokeWidth="2" strokeLinecap="round" />
            <line x1="36" y1="96" x2="68" y2="96" stroke="#E2E8F0" strokeWidth="2" strokeLinecap="round" />
            <text x="36" y="42" fill="#64748B" fontSize="9" fontWeight="600" fontFamily="Inter, sans-serif">
              Sales?
            </text>
            {/* Spiral binding */}
            <circle cx="14" cy="40" r="3" fill="#94A3B8" />
            <circle cx="14" cy="60" r="3" fill="#94A3B8" />
            <circle cx="14" cy="80" r="3" fill="#94A3B8" />
            <circle cx="14" cy="100" r="3" fill="#94A3B8" />

            {/* Transformation Arrow */}
            <path
              d="M108 78 H144 M137 70 L146 78 L137 86"
              fill="none"
              stroke="#15803D"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Right: Smartphone with Kamrai Profit Card */}
            <rect x="158" y="12" width="106" height="132" rx="16" fill="#17211B" />
            <rect x="164" y="20" width="94" height="116" rx="11" fill="#F7F8FA" />
            {/* Profit Card inside phone */}
            <rect x="171" y="29" width="80" height="46" rx="8" fill="#15803D" />
            <text x="178" y="44" fill="#DCFCE7" fontSize="8" fontWeight="600" fontFamily="Inter, sans-serif">
              Today&apos;s profit
            </text>
            <text x="178" y="64" fill="#FFFFFF" fontSize="16" fontWeight="800" fontFamily="Inter, sans-serif">
              $26.00
            </text>
            {/* Mini KHQR & Cash Pills */}
            <rect x="171" y="83" width="38" height="22" rx="6" fill="#FFFFFF" stroke="#E2E8F0" />
            <text x="177" y="97" fill="#17211B" fontSize="8" fontWeight="700" fontFamily="Inter, sans-serif">
              Cash
            </text>
            <rect x="213" y="83" width="38" height="22" rx="6" fill="#FFFFFF" stroke="#E2E8F0" />
            <image
              href={`${import.meta.env.BASE_URL}assets/khqr/KHQR%20Logo%20red.svg`}
              x="217" y="90" width="30" height="8"
              aria-hidden="true"
            />
            {/* Action bar */}
            <rect x="171" y="112" width="80" height="16" rx="6" fill="#DCFCE7" />
            <text x="191" y="123" fill="#14532D" fontSize="8" fontWeight="700" fontFamily="Inter, sans-serif">
              + New sale
            </text>
          </svg>
        </div>

        <div className="mt-6 text-center px-1">
          <h1 className="text-[26px] font-extrabold text-ink tracking-tight leading-[1.2]">
            {labels.welcomeHeading}
          </h1>
          <p className="mt-3 text-[15px] text-ink-muted leading-relaxed">
            {labels.welcomeDesc}
          </p>
        </div>
      </div>

      {/* CTAs */}
      <div className="flex flex-col gap-2.5 pt-2">
        <Button onClick={() => navigate('create-shop')}>
          <span>{labels.getStarted}</span>
          <ArrowRight size={18} weight="bold" />
        </Button>
        <Button variant="secondary" onClick={enterDemoShop}>
          {labels.alreadyHaveShop}
        </Button>
      </div>
    </div>
  );
};

/* ---------------- SCREEN 02: CREATE YOUR SHOP ---------------- */
export const CreateShopScreen: React.FC = () => {
  const { shop, onboardingDraft, setOnboardingDraft, navigate, goBack } = useApp();
  const labels = t(shop.language);
  const [nameError, setNameError] = useState('');

  const businessOptions: { id: BusinessType; Icon: React.ElementType }[] = [
    { id: 'grocery', Icon: ShoppingCart },
    { id: 'food', Icon: Coffee },
    { id: 'clothing', Icon: TShirt },
    { id: 'market', Icon: Storefront },
    { id: 'other', Icon: Package },
  ];

  const handleNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onboardingDraft.name.trim()) {
      setNameError(shop.language === 'km' ? 'សូមបញ្ចូលឈ្មោះហាង' : 'Please enter your shop name');
      return;
    }
    setNameError('');
    navigate('choose-start');
  };

  return (
    <div className="flex-1 flex flex-col bg-canvas animate-screen-enter overflow-hidden">
      <TopHeader
        title={labels.createShopTitle}
        subtitle={fmtTemplate(labels.stepOf, { current: 1, total: 2 })}
        onBack={goBack}
      />

      {/* Progress bar */}
      <div className="h-1 bg-line">
        <div className="h-full w-1/2 bg-brand transition-all duration-200" />
      </div>

      <form onSubmit={handleNext} className="flex-1 overflow-y-auto no-scrollbar px-4 py-5 space-y-6">
        <p className="text-[14px] text-ink-muted">{labels.createShopSubtitle}</p>

        <FormField
          label={labels.shopNameLabel}
          placeholder={labels.shopNamePlaceholder}
          value={onboardingDraft.name}
          onChange={(e) => {
            setOnboardingDraft((d) => ({ ...d, name: e.target.value }));
            if (nameError) setNameError('');
          }}
          error={nameError}
          autoFocus
        />

        <div className="space-y-2">
          <p className="text-[14px] font-semibold text-ink">{labels.businessTypeLabel}</p>
          <div className="grid grid-cols-2 gap-2.5">
            {businessOptions.map(({ id, Icon }) => {
              const selected = onboardingDraft.businessType === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setOnboardingDraft((d) => ({ ...d, businessType: id }))}
                  className={`pressable min-h-[68px] p-3 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                    selected
                      ? 'bg-brand-soft/60 border-brand text-brand-strong'
                      : 'bg-surface border-line text-ink hover:bg-canvas'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                      selected ? 'bg-brand text-white' : 'bg-canvas text-ink-muted'
                    }`}
                  >
                    <Icon size={20} weight={selected ? 'fill' : 'regular'} />
                  </div>
                  <span className="text-[13px] font-semibold leading-snug">
                    {labels.businessTypes[id]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[14px] font-semibold text-ink">{labels.currencyLabel}</p>
          <div className="flex flex-col gap-2">
            {(['USD', 'KHR'] as Currency[]).map((curr) => {
              const selected = onboardingDraft.currency === curr;
              return (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setOnboardingDraft((d) => ({ ...d, currency: curr }))}
                  className={`pressable min-h-[52px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between text-left ${
                    selected
                      ? 'bg-brand-soft/50 border-brand'
                      : 'bg-surface border-line'
                  }`}
                >
                  <div>
                    <p className="text-[14px] font-bold text-ink">{curr}</p>
                    <p className="text-[12px] text-ink-muted">
                      {curr === 'USD' ? labels.currencyUsdNote : labels.currencyKhrNote}
                    </p>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                      selected ? 'border-brand bg-brand' : 'border-line-strong'
                    }`}
                  >
                    {selected && <Check size={12} weight="bold" className="text-white" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-2 pb-4">
          <Button type="submit">
            <span>{labels.continueBtn}</span>
            <ArrowRight size={18} weight="bold" />
          </Button>
        </div>
      </form>
    </div>
  );
};

/* ---------------- SCREEN 03: CHOOSE HOW TO GET STARTED ---------------- */
export const ChooseStartScreen: React.FC = () => {
  const { shop, onboardingDraft, finishOnboarding, goBack, navigate } = useApp();
  const labels = t(shop.language);
  const currency = onboardingDraft.currency;
  const rate = shop.exchangeRate;

  const [mode, setMode] = useState<'select' | 'template'>('select');
  const [templateItems, setTemplateItems] = useState<Product[]>(() =>
    getTemplatesForCategory(onboardingDraft.businessType)
  );
  const [showUnverifiedError, setShowUnverifiedError] = useState(false);

  useEffect(() => {
    setTemplateItems(getTemplatesForCategory(onboardingDraft.businessType));
  }, [onboardingDraft.businessType]);

  const unconfirmedCount = templateItems.filter((p) => !p.verified).length;

  const updateItemField = (id: string, field: 'cost' | 'price', rawVal: string) => {
    const usdVal = parseMoneyInputToUsd(rawVal, currency, rate);
    setTemplateItems((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, [field]: usdVal, verified: false } : p
      )
    );
  };

  const toggleConfirmItem = (id: string) => {
    setTemplateItems((prev) =>
      prev.map((p) => (p.id === id ? { ...p, verified: !p.verified } : p))
    );
    setShowUnverifiedError(false);
  };

  const removeItem = (id: string) => {
    setTemplateItems((prev) => prev.filter((p) => p.id !== id));
    setShowUnverifiedError(false);
  };

  const handleCompleteWithTemplate = () => {
    if (templateItems.some((p) => !p.verified)) {
      setShowUnverifiedError(true);
      return;
    }
    finishOnboarding(templateItems, 'setup-complete');
  };

  return (
    <div className="flex-1 flex flex-col bg-canvas animate-screen-enter overflow-hidden">
      <TopHeader
        title={labels.chooseStartTitle}
        subtitle={fmtTemplate(labels.stepOf, { current: 2, total: 2 })}
        onBack={() => (mode === 'template' ? setMode('select') : goBack())}
      />

      <div className="h-1 bg-line">
        <div className="h-full w-full bg-brand transition-all duration-200" />
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-5 space-y-4">
        {mode === 'select' ? (
          <>
            <p className="text-[14px] text-ink-muted">{labels.chooseStartSubtitle}</p>

            <button
              type="button"
              onClick={() => setMode('template')}
              className="pressable w-full card-elevated rounded-2xl p-4 text-left flex items-start gap-3.5 hover:border-brand"
            >
              <div className="w-11 h-11 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                <ShoppingCart size={22} weight="duotone" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-ink">
                    {labels.optionTemplateTitle}
                  </h2>
                  <ArrowRight size={18} className="text-brand shrink-0" />
                </div>
                <p className="text-[13px] text-ink-muted mt-1 leading-snug">
                  {labels.optionTemplateDesc}
                </p>
                <span className="inline-block mt-2.5 text-[12px] font-semibold text-brand bg-brand-soft/70 px-2.5 py-0.5 rounded-md">
                  {labels.businessTypes[onboardingDraft.businessType]} ({templateItems.length})
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => finishOnboarding([], 'setup-complete')}
              className="pressable w-full card-elevated rounded-2xl p-4 text-left flex items-start gap-3.5 hover:border-ink"
            >
              <div className="w-11 h-11 rounded-xl bg-canvas-alt text-ink-muted flex items-center justify-center shrink-0">
                <Package size={22} weight="duotone" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-ink">
                    {labels.optionOwnTitle}
                  </h2>
                  <ArrowRight size={18} className="text-ink-muted shrink-0" />
                </div>
                <p className="text-[13px] text-ink-muted mt-1 leading-snug">
                  {labels.optionOwnDesc}
                </p>
              </div>
            </button>
          </>
        ) : (
          <>
            {/* Verification notice */}
            <div className="rounded-xl bg-warn-soft border border-warn-line p-3.5 flex items-start gap-2.5">
              <WarningCircle size={20} weight="fill" className="text-warn-accent shrink-0 mt-0.5" />
              <p className="text-[13px] text-warn leading-snug font-medium">
                {labels.verifyTemplateBanner}
              </p>
            </div>

            {showUnverifiedError && (
              <div className="rounded-xl bg-loss-soft border border-loss-line p-3 text-[13px] text-loss-strong font-semibold">
                {labels.confirmPromptWarning} ({unconfirmedCount})
              </div>
            )}

            {/* Editable Template Items */}
            <div className="space-y-3">
              {templateItems.map((item) => {
                const cost = item.cost ?? 0;
                const profit = item.price - cost;
                return (
                  <div
                    key={item.id}
                    className={`card-elevated rounded-2xl p-3.5 transition-colors ${
                      item.verified ? 'border-gain/50 bg-brand-soft/15' : 'border-line'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ProductVisual visual={item.visual} size="sm" />
                        <div className="min-w-0">
                          <p className="text-[14px] font-bold text-ink truncate">
                            {getDisplayProductName(item, shop.language)}
                          </p>
                          <p className="text-[12px] font-medium text-brand tabular-nums">
                            {fmtTemplate(labels.profitPerItem, {
                              amount: formatMoney(profit, currency, rate),
                            })}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        aria-label={labels.removeItem}
                        className="pressable w-10 h-10 rounded-lg flex items-center justify-center text-ink-muted hover:text-loss hover:bg-loss-soft/50"
                      >
                        <Trash size={18} />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 mb-3">
                      <div>
                        <label className="block text-[12px] font-semibold text-ink-muted mb-1">
                          {labels.costLabel} ({currency === 'USD' ? '$' : '៛'})
                        </label>
                        <input
                          type="number"
                          step={currency === 'USD' ? '0.05' : '100'}
                          min="0"
                          defaultValue={usdToInputValue(item.cost, currency, rate)}
                          onChange={(e) => updateItemField(item.id, 'cost', e.target.value)}
                          className="w-full min-h-[42px] px-3 rounded-lg border border-line bg-surface text-[14px] font-semibold tabular-nums focus:outline-none focus:border-brand"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-semibold text-ink-muted mb-1">
                          {labels.priceLabel} ({currency === 'USD' ? '$' : '៛'})
                        </label>
                        <input
                          type="number"
                          step={currency === 'USD' ? '0.05' : '100'}
                          min="0"
                          defaultValue={usdToInputValue(item.price, currency, rate)}
                          onChange={(e) => updateItemField(item.id, 'price', e.target.value)}
                          className="w-full min-h-[42px] px-3 rounded-lg border border-line bg-surface text-[14px] font-semibold tabular-nums focus:outline-none focus:border-brand"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleConfirmItem(item.id)}
                      className={`pressable w-full min-h-[42px] rounded-xl text-[13px] font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                        item.verified
                          ? 'bg-brand-soft border-gain/40 text-brand-strong'
                          : 'bg-surface border-brand text-brand hover:bg-brand-soft/30'
                      }`}
                    >
                      <CheckCircle size={17} weight={item.verified ? 'fill' : 'regular'} />
                      <span>{item.verified ? labels.priceConfirmed : labels.confirmItemPrice}</span>
                    </button>
                  </div>
                );
              })}
            </div>

            {templateItems.length === 0 && (
              <div className="text-center py-6 text-[13px] text-ink-muted">
                <Button variant="secondary" onClick={() => finishOnboarding([], 'setup-complete')}>
                  {labels.skipWithOwn}
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {mode === 'template' && templateItems.length > 0 && (
        <div className="bg-surface border-t border-line px-4 pt-3 pb-4 safe-bottom space-y-2">
          <Button onClick={handleCompleteWithTemplate}>
            <span>
              {unconfirmedCount === 0
                ? labels.continueBtn
                : `${labels.continueBtn} (${templateItems.length - unconfirmedCount}/${templateItems.length})`}
            </span>
            <ArrowRight size={18} weight="bold" />
          </Button>
        </div>
      )}
    </div>
  );
};

/* ---------------- SCREEN 04: SETUP COMPLETE ---------------- */
export const SetupCompleteScreen: React.FC = () => {
  const { shop, navigate } = useApp();
  const labels = t(shop.language);

  return (
    <div className="flex-1 flex flex-col justify-between bg-surface px-5 py-8 safe-bottom animate-screen-enter">
      <div />
      <div className="flex flex-col items-center text-center">
        <div className="animate-pop-in w-20 h-20 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mb-6">
          <CheckCircle size={48} weight="fill" />
        </div>
        <span className="text-[12px] font-bold uppercase tracking-wider text-brand bg-brand-soft/70 px-3 py-1 rounded-full mb-3">
          {shop.name}
        </span>
        <h1 className="text-[24px] font-extrabold text-ink tracking-tight">
          {labels.setupCompleteTitle}
        </h1>
        <p className="mt-2.5 text-[15px] text-ink-muted leading-relaxed max-w-[290px]">
          {labels.setupCompleteDesc}
        </p>
      </div>

      <div className="flex flex-col gap-2.5">
        <Button onClick={() => navigate('home', { replace: true })}>
          {labels.goToShop}
        </Button>
        <Button variant="secondary" onClick={() => navigate('pos', { replace: true })}>
          {labels.recordFirstSale}
        </Button>
      </div>
    </div>
  );
};
