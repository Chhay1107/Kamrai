import { parseLaunchTarget } from '../data/launchTarget';
import { useCloudSave } from '../hooks/useApproval';
import { useRef } from 'react';
import { restockItem } from '../lib/db';
import { weightedAverageCost } from '../lib/profit';
import { formatMinor, toMinor } from '../data/repositoryMoney';
import { parsePrice } from '../onboarding/money';
import { connectedText } from '../i18n/connected';
import type { Product } from '../types/kamrai';
import * as cloudWrites from '../data/cloudWrites';
import { writeError } from '../i18n/profitExperience';
import React, { useMemo, useState } from 'react';
import {
  Archive,
  Camera,
  MagnifyingGlass,
  Package,
  Plus,
  TrendUp,
  WarningCircle,
} from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { t, fmtTemplate } from '../i18n/translations';
import { readProductPhoto } from '../utils/productPhoto';
import type { ProductVisualType } from '../types/kamrai';
import {
  formatMoney,
  getDisplayProductName,
  parseMoneyInputToUsd,
  roundCents,
  toLocalDateKey,
  getOffsetDateKey,
  usdToInputValue,
} from '../utils/calculations';
import { BottomNav } from '../components/BottomNav';
import { ProductVisual } from '../components/ProductVisual';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FilterChips,
  FormField,
  StatusBadge,
  TopHeader,
} from '../components/ui';

export const VISUAL_CHOICES: ProductVisualType[] = [
  'water',
  'noodles',
  'soda',
  'coffee',
  'chips',
  'milk',
  'eggs',
  'rice',
  'food',
  'shirt',
  'bag',
  'package',
];

export const CATEGORY_PRESETS = ['Drinks', 'Food', 'Snacks', 'Groceries', 'General'];

/* ---------------- SCREEN 12: PRODUCTS ---------------- */
export const ProductsScreen: React.FC = () => {
  const { shop, products, navigate, setSelectedProductId } = useApp();
  const labels = t(shop.language);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');

  const activeProducts = useMemo(() => products.filter((p) => !p.archived), [products]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(activeProducts.map((p) => p.category)));
    return [
      { value: 'all', label: labels.allCategories },
      ...cats.map((c) => ({ value: c, label: c })),
    ];
  }, [activeProducts, labels.allCategories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter((p) => {
      const matchCat = category === 'all' || p.category === category;
      const matchQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.nameKm && p.nameKm.toLowerCase().includes(q));
      return matchCat && matchQ;
    });
  }, [activeProducts, category, search]);

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] overflow-hidden">
      <header className="shrink-0 bg-white border-b border-[#E2E8F0] px-4 py-3 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-extrabold text-[#17314B]">{labels.productsTitle}</h1>
          <p className="text-[12px] text-[#64748B]">
            {fmtTemplate(labels.totalProductsCount, { count: activeProducts.length })}
          </p>
        </div>
        <Button
          fullWidth={false}
          size="md"
          onClick={() => navigate('add-product')}
          className="px-3.5"
        >
          <Plus size={17} weight="bold" />
          <span>{labels.addProductBtn}</span>
        </Button>
      </header>

      {activeProducts.length > 0 && (
        <div className="shrink-0 bg-white border-b border-[#E2E8F0] px-4 py-2.5 space-y-2.5">
          <div className="flex items-center gap-2 bg-[#F7F8FA] border border-[#E2E8F0] rounded-xl px-3 min-h-[44px]">
            <MagnifyingGlass size={18} className="text-[#64748B] shrink-0" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={labels.searchProducts}
              className="w-full bg-transparent text-[14px] text-[#17314B] focus:outline-none py-2"
            />
          </div>
          <FilterChips options={categories} value={category} onChange={setCategory} />
        </div>
      )}

      <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-2.5">
        {activeProducts.length === 0 ? (
          <EmptyState
            icon={<Package size={24} />}
            title={labels.noProductsYet}
            description={labels.noProductsYetDesc}
            action={
              <Button fullWidth={false} className="px-5" onClick={() => navigate('add-product')}>
                <Plus size={17} weight="bold" />
                <span>{labels.addProductBtn}</span>
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <p className="text-center py-10 text-[14px] text-[#64748B]">
            {labels.noMatchingProducts}
          </p>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((p) => {
              const hasCost = p.cost !== null && p.cost !== undefined;
              const profit = hasCost ? roundCents(p.price - (p.cost ?? 0)) : null;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedProductId(p.id);
                    navigate('product-detail');
                  }}
                  className={`pressable w-full card-elevated rounded-2xl p-3.5 text-left flex items-center justify-between gap-3 hover:border-[#3B7CB9] ${
                    !hasCost ? 'border-[#FDE68A] bg-[#FFFBEB]/60' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ProductVisual visual={p.visual} photoUrl={p.photoUrl} size="md" />
                    <div className="min-w-0">
                      <p className="text-[15px] font-bold text-[#17314B] truncate">
                        {getDisplayProductName(p, shop.language)}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 text-[12px] text-[#64748B] tabular-nums">
                        <span>
                          {labels.priceLabel}:{' '}
                          <strong className="text-[#17314B]">
                            {formatMoney(p.price, shop.currency, shop.exchangeRate)}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          {labels.costLabel}:{' '}
                          {hasCost
                            ? formatMoney(p.cost!, shop.currency, shop.exchangeRate)
                            : '—'}
                        </span>
                      </div>
                      <div className="mt-1.5">
                        {hasCost && profit !== null ? (
                          <StatusBadge tone={profit >= 0 ? 'success' : 'error'}>
                            {fmtTemplate(labels.profitPerItem, {
                              amount: formatMoney(profit, shop.currency, shop.exchangeRate),
                            })}
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="warning">{labels.addCostPrompt}</StatusBadge>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      <BottomNav />
    </div>
  );
};

/* ---------------- SCREEN 13: ADD PRODUCT ---------------- */
export const AddProductScreen: React.FC = () => {
  const { shop, addProduct, applyServerProduct, goBack, showToast } = useApp();
  const save = useCloudSave();
  const [createId] = useState(() => crypto.randomUUID());
  const labels = t(shop.language);

  const [name, setName] = useState('');
  const [costRaw, setCostRaw] = useState('');
  const [priceRaw, setPriceRaw] = useState('');
  const [category, setCategory] = useState('Drinks');
  const [stockRaw, setStockRaw] = useState('');
  const [visual, setVisual] = useState<ProductVisualType>('package');
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [errors, setErrors] = useState<{ name?: string; cost?: string; price?: string }>({});

  const costUsd = costRaw.trim()
    ? parseMoneyInputToUsd(costRaw, shop.currency, shop.exchangeRate)
    : null;
  const priceUsd = priceRaw.trim()
    ? parseMoneyInputToUsd(priceRaw, shop.currency, shop.exchangeRate)
    : null;

  const hasPreview = costUsd !== null && priceUsd !== null && priceUsd > 0;
  const profitUsd = hasPreview ? roundCents(priceUsd! - costUsd!) : 0;
  const marginPct = hasPreview && priceUsd! > 0 ? Math.round((profitUsd / priceUsd!) * 100) : 0;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try { setPhotoUrl(await readProductPhoto(file)); }
    catch { showToast(shop.language === 'km' ? 'សូមជ្រើសរើសរូបភាពតូចជាងនេះ។' : 'Please choose a smaller image.', 'error'); }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErr: typeof errors = {};
    if (!name.trim()) {
      nextErr.name = shop.language === 'km' ? 'សូមបញ្ចូលឈ្មោះទំនិញ' : 'Please enter a product name';
    }
    if (!costRaw.trim() || costUsd === null || costUsd < 0) {
      nextErr.cost = shop.language === 'km' ? 'សូមបញ្ចូលថ្លៃដើម' : 'Please enter cost per item';
    }
    if (!priceRaw.trim() || priceUsd === null || priceUsd <= 0) {
      nextErr.price = shop.language === 'km' ? 'សូមបញ្ចូលថ្លៃលក់' : 'Please enter selling price';
    }

    if (Object.keys(nextErr).length > 0) {
      setErrors(nextErr);
      return;
    }

    const draft = {
      name: name.trim(),
      category: category.trim() || 'General',
      cost: costUsd!,
      price: priceUsd!,
      stock: stockRaw.trim() ? Math.max(0, parseInt(stockRaw, 10) || 0) : null,
      visual,
      photoUrl,
      frequentlySold: false,
    };
    if (save.cloud) {
      const money = (n: number) => formatMoney(n, shop.currency, shop.exchangeRate);
      save.ask(labels.addProductTitle, `${draft.name}: ${labels.sellingPriceLabel} ${money(draft.price)} · ${labels.costPerItemLabel} ${money(draft.cost)}`, async () => {
        applyServerProduct(await cloudWrites.createProduct(save.shopId, shop, draft, createId));
        goBack();
      });
      return;
    }
    addProduct({ ...draft, verified: true });
    goBack();
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader title={labels.addProductTitle} onBack={goBack} />

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        <FormField
          label={labels.productNameLabel}
          placeholder={labels.productNamePlaceholder}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (errors.name) setErrors((er) => ({ ...er, name: undefined }));
          }}
          error={errors.name}
          autoFocus
        />

        <FormField
          label={labels.costPerItemLabel}
          helper={labels.costHelper}
          prefix={shop.currency === 'USD' ? '$' : '៛'}
          type="number"
          step={shop.currency === 'USD' ? '0.01' : '100'}
          min="0"
          placeholder={shop.currency === 'USD' ? '0.30' : '1200'}
          value={costRaw}
          onChange={(e) => {
            setCostRaw(e.target.value);
            if (errors.cost) setErrors((er) => ({ ...er, cost: undefined }));
          }}
          error={errors.cost}
          className="tabular-nums font-bold"
        />

        <FormField
          label={labels.sellingPriceLabel}
          helper={labels.sellingPriceHelper}
          prefix={shop.currency === 'USD' ? '$' : '៛'}
          type="number"
          step={shop.currency === 'USD' ? '0.01' : '100'}
          min="0"
          placeholder={shop.currency === 'USD' ? '0.50' : '2000'}
          value={priceRaw}
          onChange={(e) => {
            setPriceRaw(e.target.value);
            if (errors.price) setErrors((er) => ({ ...er, price: undefined }));
          }}
          error={errors.price}
          className="tabular-nums font-bold"
        />

        {/* Live Profit Preview Card */}
        <div
          className={`rounded-2xl border p-4 transition-colors ${
            !hasPreview
              ? 'bg-white border-[#E2E8F0]'
              : profitUsd >= 0
              ? 'bg-[#E6F0FA]/55 border-[#3B7CB9]/40'
              : 'bg-[#FEE2E2] border-[#FECACA]'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] font-bold uppercase tracking-wider text-[#64748B]">
              {labels.liveProfitPreview}
            </span>
            <TrendUp
              size={18}
              weight="bold"
              className={profitUsd >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]'}
            />
          </div>

          {hasPreview ? (
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <span className="text-[14px] font-semibold text-[#17314B]">
                  {labels.youEarnPerItem}
                </span>
                <span
                  className={`text-[20px] font-extrabold tabular-nums ${
                    profitUsd >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]'
                  }`}
                >
                  {formatMoney(profitUsd, shop.currency, shop.exchangeRate)}{' '}
                  <span className="text-[12px] font-semibold">{labels.perItemSuffix}</span>
                </span>
              </div>
              <div className="flex items-center justify-between text-[13px] text-[#64748B]">
                <span>{labels.profitMarginLabel}</span>
                <span className="font-bold tabular-nums text-[#17314B]">{marginPct}%</span>
              </div>
              {profitUsd < 0 && (
                <p className="text-[12px] text-[#991B1B] font-semibold pt-1 flex items-center gap-1">
                  <WarningCircle size={15} weight="fill" />
                  <span>{labels.lossWarning}</span>
                </p>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-[#64748B]">
              {shop.language === 'km'
                ? 'បញ្ចូលថ្លៃដើម និងថ្លៃលក់ដើម្បីមើលចំណេញ'
                : 'Enter cost and selling price above to see your profit per item.'}
            </p>
          )}
        </div>

        {/* Category */}
        <div className="space-y-2">
          <p className="text-[14px] font-semibold text-[#17314B]">{labels.categoryLabel}</p>
          <div className="flex flex-wrap gap-2">
            {CATEGORY_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`pressable min-h-[38px] px-3 rounded-lg text-[13px] font-semibold border ${
                  category === c
                    ? 'bg-[#3B7CB9] text-white border-[#3B7CB9]'
                    : 'bg-white text-[#17314B] border-[#E2E8F0]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Stock (optional) */}
        <FormField
          label={labels.stockOptionalLabel}
          type="number"
          min="0"
          placeholder="0"
          value={stockRaw}
          onChange={(e) => setStockRaw(e.target.value)}
          className="tabular-nums"
        />

        {/* Icon / Photo Picker */}
        <div className="space-y-2 pb-2">
          <div className="flex items-center justify-between">
            <p className="text-[14px] font-semibold text-[#17314B]">{labels.photoOptionalLabel}</p>
            <label className="pressable min-h-[36px] px-3 rounded-lg bg-white border border-[#E2E8F0] text-[12px] font-semibold text-[#3B7CB9] inline-flex items-center gap-1.5 cursor-pointer">
              <Camera size={15} weight="bold" />
              <span>{shop.language === 'km' ? 'បញ្ចូលរូប' : 'Upload photo'}</span>
              <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
            </label>
          </div>

          <div className="grid grid-cols-6 gap-2">
            {VISUAL_CHOICES.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  setVisual(v);
                  setPhotoUrl(undefined);
                }}
                className={`pressable p-1.5 rounded-xl border flex items-center justify-center ${
                  !photoUrl && visual === v
                    ? 'border-[#3B7CB9] bg-[#E6F0FA]/40 ring-1 ring-[#3B7CB9]'
                    : 'border-[#E2E8F0] bg-white'
                }`}
              >
                <ProductVisual visual={v} size="sm" />
              </button>
            ))}
          </div>
        </div>

        <div className="pt-2 pb-4">
          <Button type="submit">{labels.saveProduct}</Button>
        </div>
      </form>
      {save.dialog}
    </div>
  );
};

/* ---------------- SCREEN 14: PRODUCT DETAILS & EDIT ---------------- */
export const ProductDetailScreen: React.FC = () => {
  const {
    shop,
    products,
    sales,
    selectedProductId,
    updateProduct,
    archiveProduct,
    applyServerProduct,
    showToast,
    goBack,
  } = useApp();
  const save = useCloudSave();
  const labels = t(shop.language);

  // Bot buttons open ?go=item:<id>; a tap in the list sets selectedProductId.
  const product = products.find((p) => p.id === (selectedProductId ?? parseLaunchTarget(new URLSearchParams(location.search).get('go')).itemId));

  const [name, setName] = useState(product?.name || '');
  const [costRaw, setCostRaw] = useState(
    product ? usdToInputValue(product.cost, shop.currency, shop.exchangeRate) : ''
  );
  const [priceRaw, setPriceRaw] = useState(
    product ? usdToInputValue(product.price, shop.currency, shop.exchangeRate) : ''
  );
  const [stockRaw, setStockRaw] = useState(
    product?.stock !== null && product?.stock !== undefined ? String(product.stock) : ''
  );
  const [archiveConfirm, setArchiveConfirm] = useState(false);

  const todayStats = useMemo(() => {
    if (!product) return { qty: 0, profit: 0 };
    const todayKey = getOffsetDateKey(0);
    let qty = 0;
    let profit = 0;
    for (const s of sales) {
      if (s.status !== 'completed') continue;
      if (toLocalDateKey(s.createdAt) !== todayKey) continue;
      for (const it of s.items) {
        if (it.productId === product.id) {
          qty += it.quantity;
          if (it.unitCost !== null) {
            profit += (it.unitPrice - it.unitCost) * it.quantity;
          }
        }
      }
    }
    return { qty, profit: roundCents(profit) };
  }, [product, sales]);

  if (!product) {
    return (
      <div className="flex-1 flex flex-col bg-[#F7F8FA]">
        <TopHeader title={labels.editProductTitle} onBack={goBack} />
      </div>
    );
  }

  const costUsd = costRaw.trim()
    ? parseMoneyInputToUsd(costRaw, shop.currency, shop.exchangeRate)
    : null;
  const priceUsd = parseMoneyInputToUsd(priceRaw, shop.currency, shop.exchangeRate);
  const previewProfit = costUsd !== null ? roundCents(priceUsd - costUsd) : null;
  const previewMargin =
    previewProfit !== null && priceUsd > 0 ? Math.round((previewProfit / priceUsd) * 100) : 0;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || priceUsd <= 0) return;
    const draft = {
      name: name.trim(),
      cost: costUsd,
      price: priceUsd,
      stock: stockRaw.trim() ? Math.max(0, parseInt(stockRaw, 10) || 0) : null,
    };
    if (save.cloud) {
      const money = (n: number | null) => n === null ? '—' : formatMoney(n, shop.currency, shop.exchangeRate);
      const changes = [
        draft.price !== product.price && `${labels.sellingPriceLabel}: ${money(product.price)} → ${money(draft.price)}`,
        draft.cost !== product.cost && `${labels.costPerItemLabel}: ${money(product.cost)} → ${money(draft.cost)}${shop.language === 'km' ? ' (អនុវត្តចំពោះការលក់ថ្មីប៉ុណ្ណោះ)' : ' (applies to new sales only)'}`,
        draft.stock !== product.stock && draft.stock !== null && `${shop.language === 'km' ? 'ស្តុក' : 'Stock'}: ${product.stock ?? '—'} → ${draft.stock}`,
      ].filter(Boolean).join('\n');
      save.ask(labels.editProductTitle, `${draft.name}\n${changes}`, async () => {
        applyServerProduct(await cloudWrites.editProduct(shop, product, draft));
        goBack();
      });
      return;
    }
    updateProduct(product.id, { ...draft, verified: true });
    goBack();
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7F8FA] animate-screen-enter overflow-hidden">
      <TopHeader title={labels.editProductTitle} onBack={goBack} />

      <form onSubmit={handleSave} className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
        {/* Product Overview Card */}
        <section className="card-elevated rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-3">
            <ProductVisual visual={product.visual} photoUrl={product.photoUrl} size="lg" />
            <div className="min-w-0">
              <h2 className="text-[17px] font-extrabold text-[#17314B] truncate">
                {getDisplayProductName(product, shop.language)}
              </h2>
              <p className="text-[12px] text-[#64748B]">{product.category}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#E2E8F0]">
            <div className="rounded-xl bg-[#F7F8FA] p-2.5">
              <p className="text-[11px] font-semibold text-[#64748B]">{labels.soldTodayLabel}</p>
              <p className="text-[18px] font-extrabold text-[#17314B] tabular-nums mt-0.5">
                {todayStats.qty}
              </p>
            </div>
            <div className="rounded-xl bg-[#E6F0FA]/50 p-2.5">
              <p className="text-[11px] font-semibold text-[#1F4E7A]">
                {labels.profitGeneratedToday}
              </p>
              <p className="text-[18px] font-extrabold text-[#3B7CB9] tabular-nums mt-0.5">
                {formatMoney(todayStats.profit, shop.currency, shop.exchangeRate)}
              </p>
            </div>
          </div>
        </section>

        {/* Edit Fields */}
        <section className="card-elevated rounded-2xl p-4 space-y-3.5">
          <FormField
            label={labels.productNameLabel}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />

          <FormField
            label={labels.costPerItemLabel}
            helper={labels.costHelper}
            prefix={shop.currency === 'USD' ? '$' : '៛'}
            type="number"
            step={shop.currency === 'USD' ? '0.01' : '100'}
            min="0"
            value={costRaw}
            onChange={(e) => setCostRaw(e.target.value)}
            className="tabular-nums font-bold"
          />

          <FormField
            label={labels.sellingPriceLabel}
            helper={labels.sellingPriceHelper}
            prefix={shop.currency === 'USD' ? '$' : '៛'}
            type="number"
            step={shop.currency === 'USD' ? '0.01' : '100'}
            min="0"
            value={priceRaw}
            onChange={(e) => setPriceRaw(e.target.value)}
            className="tabular-nums font-bold"
          />

          <FormField
            label={labels.stockOptionalLabel}
            type="number"
            min="0"
            value={stockRaw}
            onChange={(e) => setStockRaw(e.target.value)}
            className="tabular-nums"
          />

          {previewProfit !== null && (
            <div className="rounded-xl bg-[#E6F0FA]/50 border border-[#3B7CB9]/30 p-3 flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[#1F4E7A]">
                {labels.youEarnPerItem} ({previewMargin}%)
              </span>
              <span className="text-[16px] font-extrabold text-[#3B7CB9] tabular-nums">
                {formatMoney(previewProfit, shop.currency, shop.exchangeRate)}
              </span>
            </div>
          )}

          <p className="text-[12px] text-[#64748B] leading-snug">{labels.pastSalesSafeNote}</p>
        </section>

        {save.cloud && <RestockCard product={product} />}

        <div className="space-y-2.5 pb-4">
          <Button type="submit">{labels.saveChanges}</Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setArchiveConfirm(true)}
            className="text-[#DC2626]"
          >
            <Archive size={18} />
            <span>{labels.archiveProduct}</span>
          </Button>
        </div>
      </form>

      {save.dialog}
      <ConfirmDialog
        open={archiveConfirm}
        title={labels.archiveConfirmTitle}
        body={labels.archiveConfirmBody}
        confirmLabel={labels.confirmArchive}
        cancelLabel={labels.cancel}
        destructive
        onCancel={() => setArchiveConfirm(false)}
        onConfirm={() => {
          setArchiveConfirm(false);
          if (save.cloud) {
            void cloudWrites.archiveProduct(shop, product.id)
              .then((p) => { applyServerProduct(p); goBack(); })
              .catch((err) => showToast(writeError(err, shop.language), 'error'));
            return;
          }
          archiveProduct(product.id);
          goBack();
        }}
      />
    </div>
  );
};

/** Cloud shop: restock with quantity and total purchase cost. The server updates stock and the
 *  weighted-average unit cost; the owner sees the new cost and confirms before anything is saved. */
function RestockCard({ product }: { product: Product }) {
  const { shop, reloadRepository } = useApp();
  const save = useCloudSave();
  const copy = connectedText(shop.language);
  const [qty, setQty] = useState('');
  const [total, setTotal] = useState('');
  const op = useRef<{ key: string; id: string } | null>(null);
  const currency = shop.currency;
  const purchaseQty = /^\d+$/.test(qty) && Number(qty) >= 1 && Number(qty) <= 100_000 ? Number(qty) : null;
  const totalMinor = parsePrice(total, currency);
  const costMinor = product.cost === null ? null : toMinor(product.cost, currency, shop.exchangeRate);
  const average = purchaseQty !== null && totalMinor !== null ? weightedAverageCost(product.stock ?? 0, costMinor, purchaseQty, totalMinor) : null;
  const shown = (n: number | null) => n === null ? copy.unknown : formatMinor(n, currency);
  return (
    <section className="card-elevated rounded-2xl p-4 space-y-3.5">
      <h2 className="text-[15px] font-extrabold text-[#17314B]">{copy.restock}</h2>
      <p className="text-[12px] text-[#64748B]">{copy.purchaseHint}</p>
      <FormField label={copy.quantity} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="tabular-nums" />
      <FormField label={`${copy.totalCost} (${currency})`} inputMode={currency === 'USD' ? 'decimal' : 'numeric'} value={total} onChange={(e) => setTotal(e.target.value)} className="tabular-nums" />
      <p className="text-[13px] text-[#17314B]" data-testid="restock-average">{copy.afterCost}: <b className="tabular-nums">{shown(average)}</b></p>
      <Button type="button" variant="secondary" disabled={purchaseQty === null || totalMinor === null}
        onClick={() => save.ask(copy.restock, `${product.name}: ${purchaseQty} · ${shown(totalMinor)}\n${copy.afterCost}: ${shown(average)}`, async () => {
          const key = `${product.id}:${qty}:${total}`;
          if (op.current?.key !== key) op.current = { key, id: crypto.randomUUID() };
          await restockItem({ id: op.current.id, itemId: product.id, qty: purchaseQty!, totalCostMinor: totalMinor! });
          await reloadRepository(); op.current = null; setQty(''); setTotal('');
        })}>{copy.restock}</Button>
      {save.dialog}
    </section>
  );
}
