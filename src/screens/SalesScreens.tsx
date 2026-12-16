import { voidSale as cloudVoidSale } from '../data/cloudWrites';
import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle,
  ClockCounterClockwise,
  Lightning,
  MagnifyingGlass,
  Minus,
  Plus,
  Receipt,
  ShieldCheck,
  Tag,
  Trash,
  Wallet,
  WarningCircle,
} from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t, fmtTemplate } from '../i18n/translations';
import type { DateRangeKey, PaymentMethod, Product } from '../types/kamrai';
import {
  computeSaleProfit,
  formatDateHeading,
  formatMoney as legacyFormatMoney,
  formatTimeShort,
  getDisplayProductName,
  isDateInRange,
  parseMoneyInputToUsd,
  roundCents,
  toLocalDateKey,
} from '../utils/calculations';
import { CheckoutSafety, useCheckoutSafety } from '../components/CheckoutSafety';
import { cartAmounts, displayMoney } from '../data/repositoryMoney';
import { experience, writeError } from '../i18n/profitExperience';
import { BottomNav } from '../components/BottomNav';
import { ProductVisual } from '../components/ProductVisual';
import { KhqrBadgeImg, KhqrPaymentCard } from '../components/KhqrAssets';
import { InvoicePanel } from '../components/InvoicePanel';
import {
  BottomSheet,
  Button,
  ConfirmDialog,
  EmptyState,
  FilterChips,
  FormField,
  NumericKeypad,
  QuantityStepper,
  SegmentedControl,
  StatusBadge,
  TopHeader,
} from '../components/ui';

/* ---------------- SCREEN 06: SALES / POS ---------------- */
export const PosScreen: React.FC = () => {
  const {
    shop,
    products,
    cart,
    addToCart,
    addQuickSaleToCart,
    updateCartQty,
    navigate,
  } = useApp();
  const labels = t(shop.language);
  const { repositoryMode } = useApp();
  const formatMoney = repositoryMode ? displayMoney : legacyFormatMoney;

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [flashId, setFlashId] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);

  // Quick sale form state
  const [quickName, setQuickName] = useState('');
  const [quickPriceRaw, setQuickPriceRaw] = useState('');
  const [quickCostRaw, setQuickCostRaw] = useState('');
  const [quickError, setQuickError] = useState('');

  const activeProducts = useMemo(() => products.filter((p) => !p.archived), [products]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(activeProducts.map((p) => p.category)));
    return [
      { value: 'all', label: labels.allCategories },
      ...cats.map((c) => ({ value: c, label: c })),
    ];
  }, [activeProducts, labels.allCategories]);

  const frequentProducts = useMemo(
    () => activeProducts.filter((p) => p.frequentlySold),
    [activeProducts]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter((p) => {
      const matchCat = category === 'all' || p.category === category;
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.nameKm && p.nameKm.toLowerCase().includes(q));
      return matchCat && matchSearch;
    });
  }, [activeProducts, category, search]);

  const cartItemCount = cart.reduce((s, i) => s + i.quantity, 0);
  const cartTotal = repositoryMode ? cartAmounts(cart, 0, shop).subtotal : roundCents(cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0));

  const getCartQty = (productId: string) =>
    cart.find((c) => c.productId === productId)?.quantity || 0;

  const handleTapProduct = (p: Product) => {
    addToCart(p);
    setFlashId(p.id);
    setTimeout(() => setFlashId((cur) => (cur === p.id ? null : cur)), 280);
  };

  const handleAddQuickSale = (e: React.FormEvent) => {
    e.preventDefault();
    const priceUsd = parseMoneyInputToUsd(quickPriceRaw, shop.currency, shop.exchangeRate);
    if (priceUsd <= 0) {
      setQuickError(shop.language === 'km' ? 'សូមបញ្ចូលទឹកប្រាក់លក់' : 'Please enter a valid sale amount');
      return;
    }
    const costUsd = quickCostRaw.trim()
      ? parseMoneyInputToUsd(quickCostRaw, shop.currency, shop.exchangeRate)
      : null;
    addQuickSaleToCart(quickName, priceUsd, costUsd);
    setQuickName('');
    setQuickPriceRaw('');
    setQuickCostRaw('');
    setQuickError('');
    setQuickOpen(false);
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] overflow-hidden relative">
      {/* Header */}
      <header className="shrink-0 bg-white border-b border-[#E2E8F0] px-4 py-3 flex items-center justify-between gap-2">
        <h1 className="text-[18px] font-extrabold text-[#17314B]">{labels.newSale}</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickOpen(true)}
            className="pressable min-h-[40px] px-3 rounded-xl bg-[#E6F0FA] text-[#1F4E7A] text-[13px] font-bold flex items-center gap-1.5"
          >
            <Lightning size={16} weight="fill" />
            <span>{labels.quickSale}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('sales-history')}
            aria-label={labels.salesHistoryTitle}
            className="pressable w-10 h-10 rounded-xl border border-[#E2E8F0] bg-[#F7F8FA] flex items-center justify-center text-[#17314B]"
          >
            <ClockCounterClockwise size={20} />
          </button>
        </div>
      </header>

      {/* Search & Category Filters */}
      <div className="shrink-0 bg-white border-b border-[#E2E8F0] px-4 py-2.5 space-y-2.5">
        <div className="flex items-center gap-2 bg-[#F7F8FA] border border-[#E2E8F0] rounded-xl px-3 min-h-[44px] focus-within:border-[#3B7CB9]">
          <MagnifyingGlass size={18} className="text-[#64748B] shrink-0" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={labels.searchProducts}
            className="w-full bg-transparent text-[14px] text-[#17314B] placeholder:text-[#94A3B8] focus:outline-none py-2"
          />
        </div>
        <FilterChips options={categories} value={category} onChange={setCategory} />
      </div>

      {/* Product Catalog */}
      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-3 space-y-4">
        {!search && category === 'all' && frequentProducts.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-[12px] font-bold uppercase tracking-wider text-[#64748B]">
              {labels.frequentlySold}
            </h2>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {frequentProducts.map((p) => {
                const qty = getCartQty(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleTapProduct(p)}
                    className={`pressable shrink-0 min-w-[128px] rounded-xl bg-white border p-2.5 text-left flex items-center gap-2 ${
                      qty > 0 ? 'border-[#3B7CB9] bg-[#E6F0FA]/25' : 'border-[#E2E8F0]'
                    }`}
                  >
                    <ProductVisual visual={p.visual} photoUrl={p.photoUrl} size="sm" />
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold text-[#17314B] truncate max-w-[78px]">
                        {getDisplayProductName(p, shop.language)}
                      </p>
                      <p className="text-[12px] font-bold text-[#3B7CB9] tabular-nums">
                        {formatMoney(p.price, shop.currency, shop.exchangeRate)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {filteredProducts.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <p className="text-[14px] text-[#64748B]">{labels.noMatchingProducts}</p>
            <Button variant="secondary" fullWidth={false} onClick={() => setQuickOpen(true)}>
              <Lightning size={16} weight="fill" className="text-[#3B7CB9]" />
              <span>{labels.quickSale}</span>
            </Button>
          </div>
        ) : (
          <section className="grid grid-cols-2 gap-2.5 pb-4">
            {filteredProducts.map((p) => {
              const qty = getCartQty(p.id);
              const cartIdx = cart.findIndex((c) => c.productId === p.id);
              const isFlashing = flashId === p.id;
              return (
                <div
                  key={p.id}
                  className={`card-elevated rounded-2xl p-3 flex flex-col justify-between transition-colors ${
                    qty > 0 ? 'border-[#3B7CB9] bg-[#E6F0FA]/15' : ''
                  } ${isFlashing ? 'animate-added-flash' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => handleTapProduct(p)}
                    className="pressable text-left flex flex-col gap-2.5 w-full"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <ProductVisual visual={p.visual} photoUrl={p.photoUrl} size="md" />
                      {qty > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#3B7CB9] text-white text-[11px] font-bold tabular-nums">
                          {qty}x
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-[14px] font-bold text-[#17314B] leading-snug line-clamp-2">
                        {getDisplayProductName(p, shop.language)}
                      </p>
                      <p className="text-[15px] font-extrabold text-[#3B7CB9] tabular-nums mt-0.5">
                        {formatMoney(p.price, shop.currency, shop.exchangeRate)}
                      </p>
                    </div>
                  </button>

                  {qty > 0 && cartIdx >= 0 && (
                    <div className="mt-2.5 pt-2 border-t border-[#E2E8F0] flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => updateCartQty(cartIdx, -1)}
                        aria-label="Decrease"
                        className="pressable w-9 h-9 rounded-lg bg-white border border-[#E2E8F0] flex items-center justify-center text-[#17314B]"
                      >
                        <Minus size={14} weight="bold" />
                      </button>
                      <span className="text-[14px] font-bold tabular-nums">{qty}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(cartIdx, 1)}
                        aria-label="Increase"
                        className="pressable w-9 h-9 rounded-lg bg-[#3B7CB9] text-white flex items-center justify-center"
                      >
                        <Plus size={14} weight="bold" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}
      </main>

      {/* Persistent Bottom Cart Bar */}
      {cartItemCount > 0 ? (
        <div className="shrink-0 bg-white border-t border-[#E2E8F0] px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-[#64748B]">
              {cartItemCount === 1
                ? labels.itemSelected
                : fmtTemplate(labels.itemsSelected, { count: cartItemCount })}
            </p>
            <p className="text-[18px] font-extrabold text-[#17314B] tabular-nums leading-tight">
              {formatMoney(cartTotal, shop.currency, shop.exchangeRate)}
            </p>
          </div>
          <Button
            fullWidth={false}
            className="px-5"
            onClick={() => navigate('review-sale')}
          >
            {labels.viewCart}
          </Button>
        </div>
      ) : (
        <div className="shrink-0 bg-white/90 border-t border-[#E2E8F0] px-4 py-2 text-center">
          <p className="text-[12px] text-[#64748B] font-medium">{labels.tapToAdd}</p>
        </div>
      )}

      <BottomNav />

      {/* Quick Sale Bottom Sheet */}
      <BottomSheet open={quickOpen} onClose={() => setQuickOpen(false)} title={labels.quickSale}>
        <form onSubmit={handleAddQuickSale} className="space-y-4">
          <p className="text-[13px] text-[#64748B]">{labels.quickSaleDesc}</p>

          <FormField
            label={labels.productNameLabel}
            placeholder={shop.language === 'km' ? 'ឧ. ទំនិញផ្សេងៗ' : 'e.g. Custom item'}
            value={quickName}
            onChange={(e) => setQuickName(e.target.value)}
          />

          <FormField
            label={labels.saleAmount}
            prefix={shop.currency === 'USD' ? '$' : '៛'}
            type="number"
            step={repositoryMode ? (shop.currency === 'USD' ? '0.01' : '1') : (shop.currency === 'USD' ? '0.05' : '100')}
            min="0"
            placeholder="0.00"
            value={quickPriceRaw}
            onChange={(e) => {
              setQuickPriceRaw(e.target.value);
              if (quickError) setQuickError('');
            }}
            error={quickError}
            className="tabular-nums font-bold"
            autoFocus
          />

          <FormField
            label={labels.optionalCost}
            prefix={shop.currency === 'USD' ? '$' : '៛'}
            type="number"
            step={repositoryMode ? (shop.currency === 'USD' ? '0.01' : '1') : (shop.currency === 'USD' ? '0.05' : '100')}
            min="0"
            placeholder="0.00"
            value={quickCostRaw}
            onChange={(e) => setQuickCostRaw(e.target.value)}
            className="tabular-nums font-semibold"
          />

          {!quickCostRaw.trim() && (
            <div className="rounded-xl bg-[#FEF3C7] border border-[#FDE68A] p-3 flex items-start gap-2">
              <WarningCircle size={18} weight="fill" className="text-[#D97706] shrink-0 mt-0.5" />
              <p className="text-[12px] text-[#92400E] leading-snug">
                {labels.missingCostQuickWarn}
              </p>
            </div>
          )}

          <Button type="submit">{labels.addToSale}</Button>
        </form>
      </BottomSheet>
    </div>
  );
};

/* ---------------- SCREEN 07: REVIEW SALE ---------------- */
export const ReviewSaleScreen: React.FC = () => {
  const {
    shop,
    cart,
    cartDiscount,
    setCartDiscount,
    updateCartQty,
    removeCartItem,
    navigate,
    goBack,
  } = useApp();
  const labels = t(shop.language);
  const { repositoryMode } = useApp();
  const formatMoney = repositoryMode ? displayMoney : legacyFormatMoney;

  const [showDiscountInput, setShowDiscountInput] = useState(cartDiscount > 0);
  const [discountRaw, setDiscountRaw] = useState(() =>
    cartDiscount > 0 ? String(shop.currency === 'KHR' ? cartDiscount * shop.exchangeRate : cartDiscount) : ''
  );

  const connectedAmounts = cartAmounts(cart, cartDiscount, shop);
  const subtotal = repositoryMode ? connectedAmounts.subtotal : roundCents(cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0));
  const appliedDiscount = Math.min(subtotal, Math.max(0, cartDiscount));
  const total = repositoryMode ? connectedAmounts.total : roundCents(Math.max(0, subtotal - appliedDiscount));

  const handleDiscountChange = (raw: string) => {
    setDiscountRaw(raw);
    const usd = parseMoneyInputToUsd(raw, shop.currency, shop.exchangeRate);
    setCartDiscount(usd);
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader title={labels.reviewSaleTitle} onBack={goBack} />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {cart.length === 0 ? (
          <EmptyState
            icon={<Receipt size={24} />}
            title={labels.cartEmpty}
            description={labels.tapToAdd}
            action={
              <Button fullWidth={false} className="px-5" onClick={() => navigate('pos')}>
                {labels.addItemsBtn}
              </Button>
            }
          />
        ) : (
          <>
            <div className="card-elevated rounded-2xl divide-y divide-[#E2E8F0] overflow-hidden">
              {cart.map((item, idx) => (
                <div key={`${item.productId || 'quick'}-${idx}`} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ProductVisual visual={item.visual} size="sm" />
                      <div className="min-w-0">
                        <p className="text-[14px] font-bold text-[#17314B] truncate">
                          {getDisplayProductName(item, shop.language)}
                        </p>
                        <p className="text-[12px] text-[#64748B] tabular-nums">
                          {formatMoney(item.unitPrice, shop.currency, shop.exchangeRate)} × {item.quantity}
                        </p>
                        {item.unitCost === null && (
                          <span className="inline-block mt-0.5 text-[11px] font-semibold text-[#D97706]">
                            {labels.costNotEntered}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-[15px] font-bold text-[#17314B] tabular-nums shrink-0">
                      {formatMoney(item.unitPrice * item.quantity, shop.currency, shop.exchangeRate)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => removeCartItem(idx)}
                      className="pressable min-h-[38px] px-2.5 rounded-lg text-[12px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2]/50 inline-flex items-center gap-1"
                    >
                      <Trash size={15} />
                      <span>{labels.removeItem}</span>
                    </button>

                    <QuantityStepper
                      compact
                      quantity={item.quantity}
                      onDecrease={() => updateCartQty(idx, -1)}
                      onIncrease={() => updateCartQty(idx, 1)}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Progressive Disclosure Discount */}
            <div className="card-elevated rounded-2xl p-4 space-y-3">
              {!showDiscountInput ? (
                <button
                  type="button"
                  onClick={() => setShowDiscountInput(true)}
                  className="pressable w-full min-h-[40px] flex items-center justify-between text-[14px] font-semibold text-[#3B7CB9]"
                >
                  <span className="flex items-center gap-2">
                    <Tag size={18} />
                    <span>{labels.addDiscount}</span>
                  </span>
                  <Plus size={16} weight="bold" />
                </button>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-[#17314B]">{labels.discount}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountRaw('');
                        setCartDiscount(0);
                        setShowDiscountInput(false);
                      }}
                      className="text-[12px] font-semibold text-[#DC2626]"
                    >
                      {labels.removeDiscount}
                    </button>
                  </div>
                  <FormField
                    label={labels.discount}
                    prefix={shop.currency === 'USD' ? '$' : '៛'}
                    type="number"
                    step={repositoryMode ? (shop.currency === 'USD' ? '0.01' : '1') : (shop.currency === 'USD' ? '0.05' : '100')}
                    min="0"
                    placeholder="0.00"
                    value={discountRaw}
                    onChange={(e) => handleDiscountChange(e.target.value)}
                    className="tabular-nums font-bold"
                  />
                </div>
              )}

              <div className="pt-2 border-t border-[#E2E8F0] space-y-1.5 text-[14px]">
                <div className="flex items-center justify-between text-[#64748B]">
                  <span>{labels.subtotal}</span>
                  <span className="tabular-nums font-semibold text-[#17314B]">
                    {formatMoney(subtotal, shop.currency, shop.exchangeRate)}
                  </span>
                </div>
                {appliedDiscount > 0 && (
                  <div className="flex items-center justify-between text-[#D97706]">
                    <span>{labels.discount}</span>
                    <span className="tabular-nums font-semibold">
                      -{formatMoney(appliedDiscount, shop.currency, shop.exchangeRate)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0] text-[17px] font-extrabold text-[#17314B]">
                  <span>{labels.totalLabel}</span>
                  <span className="tabular-nums text-[#3B7CB9]">
                    {formatMoney(total, shop.currency, shop.exchangeRate)}
                  </span>
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      {cart.length > 0 && (
        <div className="shrink-0 bg-white border-t border-[#E2E8F0] px-4 pt-3 pb-4 safe-bottom">
          <Button onClick={() => navigate('payment-method')}>
            {labels.continueToPayment}
          </Button>
        </div>
      )}
    </div>
  );
};

/* ---------------- SCREEN 08: PAYMENT METHOD ---------------- */
export const PaymentMethodScreen: React.FC = () => {
  const { shop, cart, cartDiscount, completeSale, navigate, goBack } = useApp();
  const labels = t(shop.language);
  const { repositoryMode } = useApp();
  const formatMoney = repositoryMode ? displayMoney : legacyFormatMoney;

  const connectedAmounts = cartAmounts(cart, cartDiscount, shop);
  const subtotal = repositoryMode ? connectedAmounts.subtotal : roundCents(cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0));
  const discount = Math.min(subtotal, Math.max(0, cartDiscount));
  const total = repositoryMode ? connectedAmounts.total : roundCents(Math.max(0, subtotal - discount));

  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cashRaw, setCashRaw] = useState('');
  const [showKeypad, setShowKeypad] = useState(false);
  const [khqrConfirmed, setKhqrConfirmed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const [saveError, setSaveError] = useState('');
  const safety = useCheckoutSafety();
  const copy = experience(shop.language);

  const cashReceivedUsd = cashRaw.trim()
    ? parseMoneyInputToUsd(cashRaw, shop.currency, shop.exchangeRate)
    : total;
  const changeUsd = repositoryMode ? cashReceivedUsd - total : roundCents(cashReceivedUsd - total);

  const quickCashOptions =
    shop.currency === 'USD'
      ? [1, 5, 10, 20]
      : [4000, 10000, 20000, 50000];

  const handleSetExact = () => {
    if (shop.currency === 'USD') {
      setCashRaw(total.toFixed(2));
    } else {
      setCashRaw(String(repositoryMode ? Math.round(total * shop.exchangeRate) : Math.round((total * shop.exchangeRate) / 100) * 100));
    }
  };

  const handleComplete = async () => {
    if (submitting.current || cart.length === 0 || safety.shortages.length > 0) return;
    if (method === 'khqr' && !khqrConfirmed) return;
    if (method === 'cash' && cashReceivedUsd < total) return;
    submitting.current = true; setIsSubmitting(true); setSaveError('');
    try {
      const sale = await completeSale({ paymentMethod: method,
        cashReceived: method === 'cash' ? cashReceivedUsd : undefined,
        khqrConfirmed: method === 'khqr' ? khqrConfirmed : undefined });
      if (sale) navigate('sale-success', { replace: true });
    } catch (error) { setSaveError(writeError(error, shop.language)); }
    finally { submitting.current = false; setIsSubmitting(false); }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader title={labels.paymentTitle} onBack={goBack} />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {/* Amount Banner */}
        <div className="card-elevated rounded-2xl p-4 text-center">
          <p className="text-[13px] font-semibold text-[#64748B]">{labels.amountToPay}</p>
          <p className="text-[34px] font-extrabold text-[#17314B] tabular-nums mt-0.5">
            {formatMoney(total, shop.currency, shop.exchangeRate)}
          </p>
        </div>

        <CheckoutSafety safety={safety} onEdit={() => navigate('review-sale')} />
        {saveError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{saveError}</p>}
        {/* Two Payment Method Cards */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setMethod('cash')}
            aria-pressed={method === 'cash'}
            className={`pressable min-h-[96px] rounded-2xl border p-3.5 text-left flex flex-col justify-between transition-colors ${
              method === 'cash'
                ? 'bg-[#E6F0FA]/60 border-[#3B7CB9] ring-1 ring-[#3B7CB9]'
                : 'bg-white border-[#E2E8F0]'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                method === 'cash' ? 'bg-[#3B7CB9] text-white' : 'bg-[#F7F8FA] text-[#64748B]'
              }`}
            >
              <Wallet size={22} weight={method === 'cash' ? 'fill' : 'regular'} />
            </div>
            <div>
              <p className="text-[15px] font-bold text-[#17314B]">{labels.cash}</p>
              <p className="text-[12px] text-[#64748B]">{labels.cashDesc}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setMethod('khqr')}
            aria-pressed={method === 'khqr'}
            className={`pressable min-h-[96px] rounded-2xl border p-3.5 text-left flex flex-col justify-between transition-colors ${
              method === 'khqr'
                ? 'bg-[#FEF2F2] border-[#E21A1A] ring-1 ring-[#E21A1A]'
                : 'bg-white border-[#E2E8F0]'
            }`}
          >
            <div className="h-10 flex items-center">
              <KhqrBadgeImg className="h-8 w-auto" decorative />
            </div>
            <div>
              <p className="text-[15px] font-bold text-[#17314B]">{labels.khqr}</p>
              <p className="text-[12px] text-[#64748B]">{labels.khqrDesc}</p>
            </div>
          </button>
        </div>

        {/* Cash Details */}
        {method === 'cash' ? (
          <div className="card-elevated rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] font-semibold text-[#17314B]">{labels.cashReceived}</span>
              <button
                type="button"
                onClick={handleSetExact}
                className="pressable px-2.5 py-1 rounded-lg bg-[#E6F0FA] text-[#1F4E7A] text-[12px] font-bold"
              >
                {labels.exactAmount}
              </button>
            </div>

            <div className="flex items-center bg-[#F7F8FA] border border-[#E2E8F0] rounded-xl px-3.5 min-h-[48px]">
              <span className="text-[16px] font-bold text-[#64748B] mr-2">
                {shop.currency === 'USD' ? '$' : '៛'}
              </span>
              <input
                aria-label={labels.cashReceived}
                inputMode={shop.currency === 'USD' ? 'decimal' : 'numeric'}
                type="number"
                step={repositoryMode ? (shop.currency === 'USD' ? '0.01' : '1') : (shop.currency === 'USD' ? '0.05' : '100')}
                min="0"
                value={cashRaw}
                onChange={(e) => setCashRaw(e.target.value)}
                placeholder={
                  shop.currency === 'USD'
                    ? total.toFixed(2)
                    : String(repositoryMode ? Math.round(total * shop.exchangeRate) : Math.round((total * shop.exchangeRate) / 100) * 100)
                }
                className="w-full bg-transparent text-[18px] font-extrabold tabular-nums text-[#17314B] focus:outline-none py-2"
              />
            </div>

            {/* Quick Note Chips */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {quickCashOptions.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setCashRaw(String(amt))}
                  className="pressable shrink-0 min-h-[38px] px-3 rounded-lg bg-[#F7F8FA] border border-[#E2E8F0] text-[13px] font-bold tabular-nums text-[#17314B]"
                >
                  {shop.currency === 'USD' ? `$${amt}` : `${amt.toLocaleString()} ៛`}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowKeypad((v) => !v)}
                className="pressable shrink-0 min-h-[38px] px-3 rounded-lg bg-white border border-[#E2E8F0] text-[12px] font-semibold text-[#64748B]"
              >
                {showKeypad ? 'Hide pad' : 'Keypad'}
              </button>
            </div>

            {showKeypad && (
              <NumericKeypad
                value={cashRaw}
                onChange={setCashRaw}
                allowDecimal={shop.currency === 'USD'}
              />
            )}

            {/* Change calculation */}
            <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between">
              <span className="text-[14px] font-semibold text-[#64748B]">
                {changeUsd >= 0 ? labels.changeToGive : labels.shortAmount}
              </span>
              <span
                className={`text-[18px] font-extrabold tabular-nums ${
                  changeUsd >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]'
                }`}
              >
                {formatMoney(Math.abs(changeUsd), shop.currency, shop.exchangeRate)}
              </span>
            </div>
          </div>
        ) : (
          /* KHQR Manual Confirmation */
          <div className="card-elevated rounded-2xl p-4 space-y-3.5">
            <KhqrPaymentCard
              shopName={shop.name}
              amountUsd={total}
              currency={shop.currency}
              exchangeRate={shop.exchangeRate}
            />

            <div className="rounded-xl bg-[#FEF3C7] border border-[#FDE68A] p-3 flex items-start gap-2.5">
              <WarningCircle size={18} weight="fill" className="text-[#D97706] shrink-0 mt-0.5" />
              <div>
                <p className="text-[13px] font-bold text-[#92400E]">{labels.khqrReminderTitle}</p>
                <p className="text-[12px] text-[#92400E] leading-snug mt-0.5">
                  {labels.khqrReminderBody}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setKhqrConfirmed((v) => !v)}
              className={`pressable w-full min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                khqrConfirmed
                  ? 'bg-[#E6F0FA] border-[#3B7CB9] text-[#1F4E7A]'
                  : 'bg-white border-[#E2E8F0] text-[#17314B]'
              }`}
            >
              <div
                className={`w-6 h-6 rounded-md border-2 flex items-center justify-center shrink-0 ${
                  khqrConfirmed ? 'bg-[#3B7CB9] border-[#3B7CB9] text-white' : 'border-[#CBD5E1]'
                }`}
              >
                {khqrConfirmed && <ShieldCheck size={16} weight="bold" />}
              </div>
              <span className="text-[13px] font-semibold leading-snug">
                {labels.confirmKhqrLabel}
              </span>
            </button>
          </div>
        )}
      </main>

      <div className="shrink-0 bg-white border-t border-[#E2E8F0] px-4 pt-3 pb-4 safe-bottom">
        <Button
          disabled={isSubmitting || cart.length === 0 || safety.shortages.length > 0 || (method === 'cash' && cashReceivedUsd < total) || (method === 'khqr' && !khqrConfirmed)}
          onClick={handleComplete}
        >
          {isSubmitting ? copy.saving : safety.warnings.some(w => w.kind === 'below_cost') ? copy.sellAnyway : safety.warnings.length ? copy.acknowledge : labels.completeSale}
        </Button>
      </div>
    </div>
  );
};

/* ---------------- SCREEN 09: SALE SUCCESSFUL ---------------- */
export const SaleSuccessScreen: React.FC = () => {
  const { shop, sales, lastCompletedSaleId, lastWriteStatus, navigate } = useApp();
  const labels = t(shop.language);
  const { repositoryMode } = useApp();
  const formatMoney = repositoryMode ? displayMoney : legacyFormatMoney;
  const [receiptOpen, setReceiptOpen] = useState(false);

  const sale = sales.find((s) => s.id === lastCompletedSaleId) || sales[0];
  if (!sale) return null;

  const breakdown = computeSaleProfit(sale);

  return (
    <div className="flex-1 flex flex-col justify-between bg-white px-5 py-6 safe-bottom animate-screen-enter overflow-y-auto no-scrollbar">
      <div className="flex flex-col items-center text-center pt-4">
        <div className="animate-pop-in w-20 h-20 rounded-2xl bg-[#E6F0FA] text-[#3B7CB9] flex items-center justify-center mb-4">
          <CheckCircle size={48} weight="fill" />
        </div>
        <h1 className="text-[24px] font-extrabold text-[#17314B]">{labels.saleRecordedTitle}</h1>
        <p role="status" className="text-[14px] text-[#64748B] mt-1">{repositoryMode && lastWriteStatus === 'queued' ? experience(shop.language).provisional : labels.saleRecordedDesc}</p>

        {repositoryMode ? <p className="my-4 text-sm text-[#64748B]">{experience(shop.language).financialPending}</p> : <>
        {/* Financial Summary Card */}
        <div className="w-full card-elevated rounded-2xl p-4 mt-6 space-y-3 text-left">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-[#64748B] font-medium">{labels.saleTotal}</span>
            <span className="text-[20px] font-extrabold text-[#17314B] tabular-nums">
              {formatMoney(sale.total, shop.currency, shop.exchangeRate)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[13px] text-[#64748B] font-medium">{labels.paidWith}</span>
            <StatusBadge tone={sale.paymentMethod === 'khqr' ? 'khqr' : 'success'}>
              {sale.paymentMethod === 'khqr' ? labels.khqr : labels.cash}
            </StatusBadge>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0]">
            <span className="text-[13px] text-[#64748B] font-medium">{labels.productCostsLabel}</span>
            {breakdown.knownCost !== null ? (
              <span className="text-[14px] font-semibold text-[#17314B] tabular-nums">
                {formatMoney(breakdown.knownCost, shop.currency, shop.exchangeRate)}
              </span>
            ) : (
              <StatusBadge tone="warning">{labels.costNotEntered}</StatusBadge>
            )}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#17314B]">{labels.estimatedGrossProfit}</span>
            {breakdown.knownGrossProfit !== null ? (
              <span className="text-[17px] font-extrabold text-[#3B7CB9] tabular-nums">
                +{formatMoney(breakdown.knownGrossProfit, shop.currency, shop.exchangeRate)}
                {breakdown.hasMissingCost ? '*' : ''}
              </span>
            ) : (
              <span className="text-[13px] font-semibold text-[#D97706]">—</span>
            )}
          </div>

          {breakdown.hasMissingCost && (
            <p className="text-[11px] text-[#92400E] bg-[#FEF3C7] rounded-lg px-2.5 py-1.5">
              {labels.incompleteProfitNote}
            </p>
          )}
        </div>

        </>}
        {!repositoryMode && <button
          type="button"
          onClick={() => setReceiptOpen(true)}
          className="pressable mt-4 min-h-[44px] px-4 rounded-xl text-[14px] font-semibold text-[#3B7CB9] inline-flex items-center gap-1.5 hover:bg-[#E6F0FA]/40"
        >
          <Receipt size={18} />
          <span>{labels.viewReceipt}</span>
        </button>}
      </div>

      <div className="flex flex-col gap-2.5 pt-4">
        <Button onClick={() => navigate('pos', { replace: true })}>{labels.newSale}</Button>
        <Button variant="secondary" onClick={() => navigate('home', { replace: true })}>
          {labels.backToHome}
        </Button>
      </div>

      <BottomSheet open={receiptOpen} onClose={() => setReceiptOpen(false)} title={labels.receiptTitle}>
        <div className="space-y-4">
          <InvoicePanel sale={sale} expanded />
          <Button variant="secondary" onClick={() => setReceiptOpen(false)}>{labels.closeBtn}</Button>
        </div>
      </BottomSheet>
    </div>
  );
};

/* ---------------- SCREEN 10: SALES HISTORY ---------------- */
export const SalesHistoryScreen: React.FC = () => {
  const { shop, sales, navigate, goBack, setSelectedSaleId } = useApp();
  const labels = t(shop.language);
  const { repositoryMode } = useApp();
  const formatMoney = repositoryMode ? displayMoney : legacyFormatMoney;

  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'yesterday' | 'week'>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...sales]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .filter((s) => {
        const dKey = toLocalDateKey(s.createdAt);
        const matchDate =
          dateFilter === 'all' || isDateInRange(dKey, dateFilter as DateRangeKey);
        const matchMethod = methodFilter === 'all' || s.paymentMethod === methodFilter;
        const matchQuery =
          !q ||
          s.id.toLowerCase().includes(q) ||
          s.items.some(
            (i) =>
              i.name.toLowerCase().includes(q) ||
              (i.nameKm && i.nameKm.toLowerCase().includes(q))
          );
        return matchDate && matchMethod && matchQuery;
      });
  }, [sales, dateFilter, methodFilter, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof filtered>();
    for (const s of filtered) {
      const k = toLocalDateKey(s.createdAt);
      const list = map.get(k) || [];
      list.push(s);
      map.set(k, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader title={labels.salesHistoryTitle} onBack={goBack} />

      <div className="shrink-0 bg-white border-b border-[#E2E8F0] px-4 py-3 space-y-2.5">
        <div className="flex items-center gap-2 bg-[#F7F8FA] border border-[#E2E8F0] rounded-xl px-3 min-h-[44px]">
          <MagnifyingGlass size={18} className="text-[#64748B] shrink-0" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={labels.searchSales}
            className="w-full bg-transparent text-[14px] text-[#17314B] focus:outline-none py-2"
          />
        </div>

        <SegmentedControl
          value={dateFilter}
          onChange={setDateFilter}
          options={[
            { value: 'all', label: labels.allCategories },
            { value: 'today', label: labels.today },
            { value: 'yesterday', label: labels.yesterday },
            { value: 'week', label: labels.thisWeek },
          ]}
        />

        <FilterChips
          value={methodFilter}
          onChange={setMethodFilter}
          options={[
            { value: 'all', label: labels.allMethods },
            { value: 'cash', label: labels.cash },
            { value: 'khqr', label: labels.khqr },
          ]}
        />
      </div>

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {grouped.length === 0 ? (
          <EmptyState
            icon={<Receipt size={24} />}
            title={labels.noTransactionsFound}
            description={labels.noSalesYetDesc}
          />
        ) : (
          grouped.map(([dateKey, list]) => (
            <section key={dateKey} className="space-y-2">
              <h2 className="text-[13px] font-bold text-[#64748B] px-1">
                {formatDateHeading(dateKey, shop.language)}
              </h2>
              <div className="card-elevated rounded-2xl divide-y divide-[#E2E8F0] overflow-hidden">
                {list.map((sale) => {
                  const breakdown = computeSaleProfit(sale);
                  const firstItem = sale.items[0];
                  const extraCount = sale.items.length - 1;
                  return (
                    <button
                      key={sale.id}
                      type="button"
                      onClick={() => {
                        setSelectedSaleId(sale.id);
                        navigate('transaction-detail');
                      }}
                      className="pressable w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8FA]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[15px] font-bold text-[#17314B] tabular-nums">
                            {formatMoney(sale.total, shop.currency, shop.exchangeRate)}
                          </span>
                          <StatusBadge tone={sale.paymentMethod === 'khqr' ? 'khqr' : 'success'}>
                            {sale.paymentMethod === 'khqr' ? labels.khqr : labels.cash}
                          </StatusBadge>
                          {sale.status === 'voided' ? (
                            <StatusBadge tone="error">{labels.voidedBadge}</StatusBadge>
                          ) : breakdown.hasMissingCost ? (
                            <StatusBadge tone="warning">{labels.incompleteCostBadge}</StatusBadge>
                          ) : null}
                        </div>
                        <p className="text-[12px] text-[#64748B] mt-0.5 truncate">
                          {formatTimeShort(sale.createdAt, shop.language)} ·{' '}
                          {firstItem ? getDisplayProductName(firstItem, shop.language) : sale.id}
                          {extraCount > 0 ? ` +${extraCount}` : ''}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        {sale.status === 'voided' ? (
                          <span className="text-[12px] font-semibold text-[#DC2626] line-through tabular-nums">
                            {formatMoney(sale.total, shop.currency, shop.exchangeRate)}
                          </span>
                        ) : breakdown.knownGrossProfit !== null ? (
                          <span className="text-[13px] font-bold text-[#3B7CB9] tabular-nums">
                            +{formatMoney(breakdown.knownGrossProfit, shop.currency, shop.exchangeRate)}
                          </span>
                        ) : (
                          <span className="text-[12px] text-[#D97706] font-semibold">—</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </main>
    </div>
  );
};

/* ---------------- SCREEN 11: TRANSACTION DETAILS ---------------- */
export const TransactionDetailScreen: React.FC = () => {
  const { shop, sales, selectedSaleId, voidSale, goBack, reloadRepository, showToast, businessDate } = useApp();
  const [voiding, setVoiding] = useState(false);
  const labels = t(shop.language);
  const { repositoryMode } = useApp();
  const formatMoney = repositoryMode ? displayMoney : legacyFormatMoney;
  const [confirmVoidOpen, setConfirmVoidOpen] = useState(false);

  const sale = sales.find((s) => s.id === selectedSaleId);
  if (!sale) {
    return (
      <div className="flex-1 flex flex-col bg-[#F7F8FA]">
        <TopHeader title={labels.transactionDetailTitle} onBack={goBack} />
      </div>
    );
  }

  const breakdown = computeSaleProfit(sale);

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader
        title={labels.transactionDetailTitle}
        subtitle={`${sale.id} · ${formatTimeShort(sale.createdAt, shop.language)}`}
        onBack={goBack}
      />

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {sale.status === 'voided' && (
          <div className="rounded-xl bg-[#FEE2E2] border border-[#FECACA] p-3.5 text-[13px] font-semibold text-[#991B1B]">
            {labels.saleIsVoidedNotice}
          </div>
        )}

        {/* Summary Card */}
        <section className="card-elevated rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-[#64748B] font-medium">{labels.saleTotal}</span>
            <span className="text-[24px] font-extrabold text-[#17314B] tabular-nums">
              {formatMoney(sale.total, shop.currency, shop.exchangeRate)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[13px] text-[#64748B] font-medium">{labels.paidWith}</span>
            <StatusBadge tone={sale.paymentMethod === 'khqr' ? 'khqr' : 'success'}>
              {sale.paymentMethod === 'khqr' ? labels.khqr : labels.cash}
            </StatusBadge>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0]">
            <span className="text-[13px] text-[#64748B] font-medium">{labels.productCostsLabel}</span>
            <span className="text-[14px] font-semibold tabular-nums text-[#17314B]">
              {breakdown.knownCost !== null
                ? formatMoney(breakdown.knownCost, shop.currency, shop.exchangeRate)
                : labels.costNotEntered}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[14px] font-bold text-[#17314B]">{labels.grossProfit}</span>
            <span className="text-[17px] font-extrabold text-[#3B7CB9] tabular-nums">
              {breakdown.knownGrossProfit !== null
                ? formatMoney(breakdown.knownGrossProfit, shop.currency, shop.exchangeRate)
                : '—'}
            </span>
          </div>

          {breakdown.hasMissingCost && (
            <p className="text-[12px] text-[#92400E] bg-[#FEF3C7] rounded-lg px-3 py-2">
              {labels.incompleteProfitNote}
            </p>
          )}
        </section>

        <InvoicePanel sale={sale} expanded />

        {/* Line Items */}
        <section className="space-y-2">
          <h2 className="text-[14px] font-bold text-[#17314B]">{labels.itemsPurchased}</h2>
          <div className="card-elevated rounded-2xl divide-y divide-[#E2E8F0] overflow-hidden">
            {sale.items.map((it, idx) => (
              <div key={idx} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-[#17314B] truncate">
                    {getDisplayProductName(it, shop.language)} × {it.quantity}
                  </p>
                  <p className="text-[12px] text-[#64748B] tabular-nums">
                    {labels.unitPrice}: {formatMoney(it.unitPrice, shop.currency, shop.exchangeRate)} ·{' '}
                    {labels.unitCost}:{' '}
                    {it.unitCost !== null
                      ? formatMoney(it.unitCost, shop.currency, shop.exchangeRate)
                      : labels.costNotEntered}
                  </p>
                </div>
                <p className="text-[14px] font-bold text-[#17314B] tabular-nums shrink-0">
                  {formatMoney(it.unitPrice * it.quantity, shop.currency, shop.exchangeRate)}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Cloud shop: the server voids only sales of the current business day (SQL void_sale). */}
        {sale.status === 'completed' && (!repositoryMode || (sale.businessDate ?? businessDate) === businessDate) && (
          <div className="pt-2">
            <Button variant="destructive" onClick={() => setConfirmVoidOpen(true)}>
              {labels.voidTransaction}
            </Button>
          </div>
        )}
      </main>

      <ConfirmDialog
        open={confirmVoidOpen}
        title={labels.voidConfirmTitle}
        body={labels.voidConfirmBody}
        confirmLabel={labels.confirmVoid}
        cancelLabel={labels.cancel}
        destructive
        onCancel={() => setConfirmVoidOpen(false)}
        busy={voiding}
        onConfirm={() => {
          if (repositoryMode) {
            // Cloud shop: the server records the void (and its reason) and corrects stock and reports.
            if (voiding) return;
            setVoiding(true);
            void cloudVoidSale(sale.id)
              .then(() => reloadRepository())
              .then(() => { setConfirmVoidOpen(false); showToast(labels.toastSaleVoided, 'info'); })
              .catch((err) => showToast(writeError(err, shop.language), 'error'))
              .finally(() => setVoiding(false));
            return;
          }
          voidSale(sale.id);
          setConfirmVoidOpen(false);
        }}
      />
    </div>
  );
};
