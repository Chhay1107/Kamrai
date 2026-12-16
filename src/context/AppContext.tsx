import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import type {
  BusinessType,
  CartItem,
  Currency,
  DateRangeKey,
  Expense,
  Language,
  PaymentMethod,
  Product,
  Sale,
  ScreenId,
  ShopProfile,
  TelegramSettings,
  ShopState,
} from '../types/kamrai';
import {
  INITIAL_TELEGRAM_SETTINGS,
  SOKHA_MART_EXPENSES,
  SOKHA_MART_PRODUCTS,
  SOKHA_MART_PROFILE,
  SOKHA_MART_SALES,
  getTemplatesForCategory,
} from '../data/seedData';
import { roundCents } from '../utils/calculations';
import { t } from '../i18n/translations';
import { useTelegram } from '../hooks/useTelegram';
import { useShopSync } from '../hooks/useShopSync';
import type { MiniAppBootstrap } from '../services/miniapp';
import { draftMatchesSale, resolveVoiceEntry, type VoiceCartDraft } from '../services/voice';
import type { FailedDraft, Repository, WriteStatus } from '../data/repository';
import { cartAmounts, fromMinor, toMinor } from '../data/repositoryMoney';
import { writeError } from '../i18n/profitExperience';
import { useConnected } from './ConnectedContext';
import { openSellOnce } from '../onboarding/handoff';

const STORAGE_KEY = 'kamrai_prototype_v1';

type PersistedState = ShopState;

interface ToastMessage {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

interface AppContextValue {
  repositoryMode: boolean;
  businessDate?: string;
  reloadRepository: () => Promise<void>;
  applyServerProduct: (product: Product) => void;
  repositoryStatus: 'saved' | 'saving' | 'pending' | 'failed';
  lastWriteStatus: WriteStatus;
  failedDrafts: FailedDraft[];
  resolveFailedDraft: (draft: FailedDraft, discard: boolean) => Promise<void>;
  retryRepository: () => Promise<void>;
  correctStock: (id: string, qty: number) => Promise<void>;
  // Persisted state
  shop: ShopProfile;
  products: Product[];
  sales: Sale[];
  expenses: Expense[];
  telegram: TelegramSettings;

  // Navigation
  telegramIntegration: ReturnType<typeof useTelegram>;
  cloudSync: ReturnType<typeof useShopSync>;
  screen: ScreenId;
  screenHistory: ScreenId[];
  navigate: (to: ScreenId, options?: { replace?: boolean }) => void;
  goBack: () => void;

  // Selection state across screens
  selectedSaleId: string | null;
  setSelectedSaleId: (id: string | null) => void;
  selectedProductId: string | null;
  setSelectedProductId: (id: string | null) => void;
  editingExpenseId: string | null;
  setEditingExpenseId: (id: string | null) => void;
  reportRange: DateRangeKey;
  setReportRange: (range: DateRangeKey) => void;
  customStart: string;
  setCustomStart: (d: string) => void;
  customEnd: string;
  setCustomEnd: (d: string) => void;

  // Cart & POS flow
  cart: CartItem[];
  cartDiscount: number;
  setCartDiscount: (amount: number) => void;
  addToCart: (product: Product) => void;
  addQuickSaleToCart: (name: string, price: number, cost: number | null) => void;
  updateCartQty: (index: number, delta: number) => void;
  removeCartItem: (index: number) => void;
  clearCart: () => void;
  /** Voice entry "Edit": fill the cart from the bot's draft and remember which entry to resolve on save. */
  prefillCartFromVoice: (draft: VoiceCartDraft, lines: { product: Product; qty: number }[]) => void;
  lastCompletedSaleId: string | null;
  completeSale: (params: {
    paymentMethod: PaymentMethod;
    cashReceived?: number;
    khqrConfirmed?: boolean;
  }) => Promise<Sale | null>;

  // Onboarding helpers
  onboardingDraft: {
    name: string;
    businessType: BusinessType;
    currency: Currency;
  };
  setOnboardingDraft: React.Dispatch<
    React.SetStateAction<{
      name: string;
      businessType: BusinessType;
      currency: Currency;
    }>
  >;
  finishOnboarding: (initialProducts: Product[], nextScreen?: ScreenId) => void;
  enterDemoShop: () => void;

  // Product actions
  addProduct: (p: Omit<Product, 'id' | 'createdAt'>) => Product;
  updateProduct: (id: string, patch: Partial<Product>) => void;
  archiveProduct: (id: string) => void;
  applyProductTemplate: (businessType: BusinessType) => void;

  // Sale actions
  voidSale: (saleId: string) => void;

  // Expense actions
  addExpense: (e: Omit<Expense, 'id' | 'createdAt'>) => Promise<Expense>;
  updateExpense: (id: string, patch: Partial<Expense>) => void;
  deleteExpense: (id: string) => Promise<void>;

  // Settings & Telegram
  updateShop: (patch: Partial<ShopProfile>) => void;
  setLanguage: (lang: Language) => void;
  updateTelegram: (patch: Partial<TelegramSettings>) => void;
  resetDemoData: () => void;
  restartOnboarding: () => void;

  // Toasts
  toasts: ToastMessage[];
  showToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function createInitialPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed && parsed.shop && Array.isArray(parsed.products)) {
        parsed.telegram = { ...INITIAL_TELEGRAM_SETTINGS, ...parsed.telegram,
          reportLanguage: parsed.telegram?.reportLanguageChosen ? parsed.telegram.reportLanguage : 'km' };
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    shop: { ...SOKHA_MART_PROFILE, onboardingComplete: false },
    products: SOKHA_MART_PRODUCTS,
    sales: SOKHA_MART_SALES,
    expenses: SOKHA_MART_EXPENSES,
    telegram: INITIAL_TELEGRAM_SETTINGS,
  };
}

export const AppProvider: React.FC<{ children: React.ReactNode; account?: MiniAppBootstrap; repository?: Repository; initialState?: ShopState; initialScreen?: ScreenId }> = ({ children, account, repository, initialState, initialScreen }) => {
  const connected = useConnected();
  const [persisted, setPersisted] = useState<PersistedState>(() => initialState || account?.state || createInitialPersistedState());
  const cloudSync = useShopSync(persisted, repository ? undefined : account);
  const telegramIntegration = useTelegram({ shop: persisted.shop, sales: persisted.sales,
    expenses: persisted.expenses, telegram: persisted.telegram }, !repository);

  const [{ screen, screenHistory }, setNavigation] = useState<{ screen: ScreenId; screenHistory: ScreenId[] }>(() => ({
    screen: initialScreen ?? (repository ? 'pos' : persisted.shop.onboardingComplete ? (openSellOnce() ? 'pos' : 'home') : 'welcome'), screenHistory: [],
  }));

  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [reportRange, setReportRange] = useState<DateRangeKey>('today');
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartDiscount, setCartDiscount] = useState<number>(0);
  const [lastCompletedSaleId, setLastCompletedSaleId] = useState<string | null>(null);
  const voiceDraftRef = useRef<VoiceCartDraft | null>(null);

  const [onboardingDraft, setOnboardingDraft] = useState<{
    name: string;
    businessType: BusinessType;
    currency: Currency;
  }>({
    name: '',
    businessType: 'grocery',
    currency: 'USD',
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    try {
      if (!account && !repository) localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch {
      // ignore quota errors
    }
  }, [persisted, account, repository]);

  const showToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 2600);
  }, []);

  const [repositoryStatus, setRepositoryStatus] = useState<'saved' | 'saving' | 'pending' | 'failed'>(repository ? 'saving' : 'saved');
  const [lastWriteStatus, setLastWriteStatus] = useState<WriteStatus>('synced');
  const [failedDrafts, setFailedDrafts] = useState<FailedDraft[]>([]);
  const saleAttempt = useRef<{ key: string; id: string } | null>(null);
  const expenseAttempt = useRef<{ key: string; id: string } | null>(null);
  const writing = useRef(false);
  const syncing = useRef(false);
  const mutationVersion = useRef(0);
  const retryRepository = useCallback(async () => {
    if (!repository || writing.current || syncing.current) return;
    syncing.current = true;
    const version = mutationVersion.current;
    try {
      const result = await repository.sync();
      const [loaded, failures] = await Promise.all([repository.load(), repository.failedDrafts()]);
      if (version !== mutationVersion.current) return;
      setFailedDrafts(failures);
      setPersisted(prev => ({ ...prev, ...loaded }));
      setRepositoryStatus(result.failed ? 'failed' : result.pending ? 'pending' : 'saved');
      if (!result.pending && !result.failed) setLastWriteStatus('synced');
    } catch { if (version === mutationVersion.current) setRepositoryStatus('pending'); }
    finally { syncing.current = false; }
  }, [repository]);
  // Keep the repository on the server's current business day (sales list range, default expense date).
  useEffect(() => { if (repository && connected?.businessDate) repository.businessDate = connected.businessDate; }, [repository, connected?.businessDate]);
  const reloadRepository = useCallback(async () => {
    if (!repository) return;
    const version = ++mutationVersion.current;
    const loaded = await repository.load();
    if (version === mutationVersion.current) setPersisted(prev => ({ ...prev, ...loaded }));
  }, [repository]);
  const applyServerProduct = useCallback((product: Product) => {
    mutationVersion.current++;
    setPersisted(prev => ({ ...prev, products: [product, ...prev.products.filter(p => p.id !== product.id)] }));
    setCart(prev => prev.map(line => line.productId === product.id ? { ...line, name: product.name, unitPrice: product.price, unitCost: product.cost } : line));
  }, []);
  const resolveFailedDraft = useCallback(async (draft: FailedDraft, discard: boolean) => {
    if (!repository) return;
    if (discard) await repository.discardFailed(draft); else await repository.retryFailed(draft);
    // A removed/retried draft must not remain the cart's retry identity.
    if (saleAttempt.current?.id === draft.id) {
      saleAttempt.current = null;
      if (!discard) { setCart([]); setCartDiscount(0); setNavigation({ screen: 'pos', screenHistory: [] }); }
    }
    if (expenseAttempt.current?.id === draft.id) {
      expenseAttempt.current = null;
      if (!discard) setNavigation({ screen: 'expense-history', screenHistory: [] });
    }
    await retryRepository();
  }, [repository, retryRepository]);
  useEffect(() => {
    if (!repository) return;
    const run = () => { void retryRepository(); };
    const timer = setInterval(run, 30_000);
    window.addEventListener('online', run);
    run();
    return () => { clearInterval(timer); window.removeEventListener('online', run); };
  }, [repository, retryRepository]);
  const correctStock = useCallback(async (id: string, qty: number) => {
    if (!repository || !navigator.onLine) throw new Error('network');
    const queue = await repository.sync();
    if (queue.pending || queue.failed) throw new Error('pending_sync');
    mutationVersion.current++;
    const product = await repository.correctStock(id, qty);
    setPersisted(prev => ({ ...prev, products: prev.products.map(p => p.id === id ? product : p) }));
  }, [repository]);

  const navigate = useCallback((to: ScreenId, options?: { replace?: boolean }) => {
    setNavigation(current => {
      if (current.screen === to) return current;
      const topLevelTabs: ScreenId[] = ['home', 'pos', 'products', 'reports'];
      return { screen: to, screenHistory: options?.replace ? current.screenHistory
        : topLevelTabs.includes(to) ? [] : [...current.screenHistory, current.screen] };
    });
  }, []);

  const goBack = useCallback(() => {
    setNavigation(current => ({
      screen: current.screenHistory.at(-1) || (persisted.shop.onboardingComplete ? 'home' : 'welcome'),
      screenHistory: current.screenHistory.slice(0, -1),
    }));
  }, [persisted.shop.onboardingComplete]);

  // Cart actions
  const addToCart = useCallback((product: Product) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = { ...updated[idx], quantity: updated[idx].quantity + 1 };
        return updated;
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          nameKm: product.nameKm,
          unitPrice: product.price,
          unitCost: product.cost,
          quantity: 1,
          visual: product.visual,
        },
      ];
    });
  }, []);

  const addQuickSaleToCart = useCallback((name: string, price: number, cost: number | null) => {
    setCart((prev) => [
      ...prev,
      {
        productId: null,
        name: name.trim() || 'Quick item',
        unitPrice: repository ? fromMinor(toMinor(price, persisted.shop.currency, persisted.shop.exchangeRate), persisted.shop.currency, persisted.shop.exchangeRate) : roundCents(price),
        unitCost: cost === null ? null : repository ? cost : roundCents(cost),
        quantity: 1,
        visual: 'package',
      },
    ]);
  }, [repository, persisted.shop.currency, persisted.shop.exchangeRate]);

  const updateCartQty = useCallback((index: number, delta: number) => {
    setCart((prev) => {
      const item = prev[index];
      if (!item) return prev;
      const nextQty = item.quantity + delta;
      if (nextQty <= 0) {
        return prev.filter((_, i) => i !== index);
      }
      const copy = [...prev];
      copy[index] = { ...item, quantity: nextQty };
      return copy;
    });
  }, []);

  const removeCartItem = useCallback((index: number) => {
    setCart((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setCartDiscount(0);
    voiceDraftRef.current = null;                 // the owner abandoned the voice draft
  }, []);

  const prefillCartFromVoice = useCallback((draft: VoiceCartDraft, lines: { product: Product; qty: number }[]) => {
    setCart(lines.map(({ product, qty }) => ({
      productId: product.id, name: product.name, nameKm: product.nameKm,
      unitPrice: product.price, unitCost: product.cost, quantity: qty, visual: product.visual,   // prices from the product, never from speech
    })));
    setCartDiscount(0);
    voiceDraftRef.current = draft;
  }, []);

  const completeSale = useCallback(
    async ({
      paymentMethod,
      cashReceived,
      khqrConfirmed,
    }: {
      paymentMethod: PaymentMethod;
      cashReceived?: number;
      khqrConfirmed?: boolean;
    }) => {
      if (cart.length === 0) return null;
      if (repository) {
        if (writing.current) return null;
        writing.current = true; mutationVersion.current++;
        setRepositoryStatus('saving');
        const amounts = cartAmounts(cart, cartDiscount, persisted.shop);
        const key = JSON.stringify({ cart, discount: amounts.discount, paymentMethod, cashReceived, khqrConfirmed });
        const replacedId = saleAttempt.current?.key !== key ? saleAttempt.current?.id : undefined;
        if (saleAttempt.current?.key !== key) saleAttempt.current = { key, id: crypto.randomUUID() };
        try {
          const result = await repository.saveSale(cart, amounts.discount, { paymentMethod, cashReceived, khqrConfirmed }, saleAttempt.current.id);
          setPersisted(prev => ({ ...prev, sales: [result.sale, ...prev.sales.filter(s => s.id !== result.sale.id)],
            products: prev.products.map(p => typeof p.stock === 'number' ? { ...p, stock: p.stock - cart.filter(line => line.productId === p.id).reduce((qty, line) => qty + line.quantity, 0) } : p) }));
          if (replacedId) await repository.discardFailed({ id: replacedId, kind: 'sale', description: '', error: '' }).catch(() => {});
          setFailedDrafts(await repository.failedDrafts().catch(() => []));
          setLastWriteStatus(result.status);
          setRepositoryStatus(result.status === 'queued' ? 'pending' : 'saved');
          setLastCompletedSaleId(result.sale.id);
          setCart([]); setCartDiscount(0); saleAttempt.current = null;
          return result.sale;
        } catch (error) {
          setRepositoryStatus('failed');
          void repository.failedDrafts().then(setFailedDrafts).catch(() => {});
          showToast(writeError(error, persisted.shop.language), 'error');
          throw error;
        } finally { writing.current = false; }
      }
      const subtotal = roundCents(cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0));
      const discount = Math.min(subtotal, Math.max(0, roundCents(cartDiscount)));
      const total = roundCents(Math.max(0, subtotal - discount));

      const newSale: Sale = {
        id: `KM-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        items: cart.map((i) => ({ ...i })),
        subtotal,
        discount,
        total,
        paymentMethod,
        cashReceived: paymentMethod === 'cash' ? cashReceived : undefined,
        changeGiven:
          paymentMethod === 'cash' && cashReceived !== undefined
            ? roundCents(Math.max(0, cashReceived - total))
            : undefined,
        khqrConfirmed: paymentMethod === 'khqr' ? Boolean(khqrConfirmed) : undefined,
        status: 'completed',
        createdAt: new Date().toISOString(),
      };

      setPersisted((prev) => {
        // Deduct stock where tracked
        const updatedProducts = prev.products.map((p) => {
          const soldQty = cart
            .filter((ci) => ci.productId === p.id)
            .reduce((sum, ci) => sum + ci.quantity, 0);
          if (soldQty > 0 && typeof p.stock === 'number') {
            return { ...p, stock: Math.max(0, p.stock - soldQty) };
          }
          return p;
        });
        return {
          ...prev,
          products: updatedProducts,
          sales: [newSale, ...prev.sales],
        };
      });

      setLastCompletedSaleId(newSale.id);
      setCart([]);
      setCartDiscount(0);

      const voice = voiceDraftRef.current;
      if (voice) {                                   // sale came from a voice draft: report whether it was changed
        voiceDraftRef.current = null;
        const corrected = !draftMatchesSale(voice, cart, paymentMethod);
        resolveVoiceEntry(voice.entryId, corrected)
          .then((status) => { if (status === 'confirmed') showToast(t(persisted.shop.language).voiceAlsoConfirmed, 'info'); })
          .catch(() => undefined);                   // statistics only: never block or undo the sale
      }
      return newSale;
    },
    [cart, cartDiscount, persisted.shop, repository, showToast]
  );

  // Onboarding
  const finishOnboarding = useCallback(
    (initialProducts: Product[], nextScreen: ScreenId = 'home') => {
      setPersisted((prev) => ({
        ...prev,
        shop: {
          ...prev.shop,
          name: onboardingDraft.name.trim() || 'My Shop',
          businessType: onboardingDraft.businessType,
          currency: onboardingDraft.currency,
          onboardingComplete: true,
        },
        products: initialProducts.map((p) => ({ ...p, verified: true })),
        sales: [],
        expenses: [],
      }));
      setCart([]);
      setCartDiscount(0);
      setNavigation({ screen: nextScreen, screenHistory: [] });
    },
    [onboardingDraft]
  );

  const enterDemoShop = useCallback(() => {
    setPersisted((prev) => ({
      shop: { ...SOKHA_MART_PROFILE, language: prev.shop.language, onboardingComplete: true },
      products: SOKHA_MART_PRODUCTS,
      sales: SOKHA_MART_SALES,
      expenses: SOKHA_MART_EXPENSES,
      telegram: INITIAL_TELEGRAM_SETTINGS,
    }));
    setCart([]);
    setCartDiscount(0);
    setNavigation({ screen: 'home', screenHistory: [] });
  }, []);

  // Product actions
  const addProduct = useCallback(
    (p: Omit<Product, 'id' | 'createdAt'>) => {
      const created: Product = {
        ...p,
        id: `prod-${crypto.randomUUID()}`,
        verified: true,
        createdAt: new Date().toISOString(),
      };
      setPersisted((prev) => ({
        ...prev,
        products: [created, ...prev.products],
      }));
      showToast(t(persisted.shop.language).toastProductAdded);
      return created;
    },
    [persisted.shop.language, showToast]
  );

  const updateProduct = useCallback(
    (id: string, patch: Partial<Product>) => {
      setPersisted((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }));
      showToast(t(persisted.shop.language).toastProductUpdated);
    },
    [persisted.shop.language, showToast]
  );

  const archiveProduct = useCallback(
    (id: string) => {
      setPersisted((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === id ? { ...p, archived: true } : p)),
      }));
      showToast(t(persisted.shop.language).toastProductArchived, 'info');
    },
    [persisted.shop.language, showToast]
  );

  const applyProductTemplate = useCallback(
    (businessType: BusinessType) => {
      const templateItems = getTemplatesForCategory(businessType);
      setPersisted((prev) => {
        const existingNames = new Set(prev.products.map((p) => p.name.toLowerCase()));
        const additions = templateItems
          .filter((item) => !existingNames.has(item.name.toLowerCase()))
          .map((item) => ({ ...item, id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, verified: true }));
        return {
          ...prev,
          products: [...prev.products, ...additions],
        };
      });
      showToast(t(persisted.shop.language).toastSaved);
    },
    [persisted.shop.language, showToast]
  );

  // Sale actions
  const voidSale = useCallback(
    (saleId: string) => {
      setPersisted((prev) => ({
        ...prev,
        sales: prev.sales.map((s) => (s.id === saleId ? { ...s, status: 'voided' } : s)),
      }));
      showToast(t(persisted.shop.language).toastSaleVoided, 'info');
    },
    [persisted.shop.language, showToast]
  );

  // Expense actions
  const addExpense = useCallback(
    async (e: Omit<Expense, 'id' | 'createdAt'>) => {
      if (repository) e = { ...e, date: e.date || connected?.businessDate || repository.businessDate || '' };
      if (repository) {
        if (writing.current) throw new Error('busy');
        writing.current = true; mutationVersion.current++; setRepositoryStatus('saving');
        const key = JSON.stringify(e);
        const replacedId = expenseAttempt.current?.key !== key ? expenseAttempt.current?.id : undefined;
        if (expenseAttempt.current?.key !== key) expenseAttempt.current = { key, id: crypto.randomUUID() };
        try {
          const result = await repository.addExpense(e, expenseAttempt.current.id);
          if (replacedId) await repository.discardFailed({ id: replacedId, kind: 'expense', description: '', error: '' }).catch(() => {});
          setFailedDrafts(await repository.failedDrafts().catch(() => []));
          setPersisted(prev => ({ ...prev, expenses: [result.expense, ...prev.expenses.filter(ex => ex.id !== result.expense.id)] }));
          setRepositoryStatus(result.status === 'queued' ? 'pending' : 'saved');
          expenseAttempt.current = null; return result.expense;
        } catch (error) { setRepositoryStatus('failed'); void repository.failedDrafts().then(setFailedDrafts).catch(() => {}); throw error; }
        finally { writing.current = false; }
      }
      const created: Expense = {
        ...e,
        id: `exp-${crypto.randomUUID()}`,
        createdAt: new Date().toISOString(),
      };
      setPersisted((prev) => ({
        ...prev,
        expenses: [created, ...prev.expenses],
      }));
      showToast(t(persisted.shop.language).toastExpenseSaved);
      return created;
    },
    [persisted.shop.language, showToast, repository, connected?.businessDate]
  );

  const updateExpense = useCallback(
    (id: string, patch: Partial<Expense>) => {
      setPersisted((prev) => ({
        ...prev,
        expenses: prev.expenses.map((ex) => (ex.id === id ? { ...ex, ...patch } : ex)),
      }));
      showToast(t(persisted.shop.language).toastSaved);
    },
    [persisted.shop.language, showToast]
  );

  const deleteExpense = useCallback(
    async (id: string) => {
      if (repository) {
        if (!navigator.onLine) throw new Error('network');
        await repository.voidExpense(id);
      }
      setPersisted((prev) => ({
        ...prev,
        expenses: prev.expenses.filter((ex) => ex.id !== id),
      }));
      showToast(t(persisted.shop.language).toastExpenseDeleted, 'info');
    },
    [persisted.shop.language, showToast, repository]
  );

  // Settings & Telegram
  const updateShop = useCallback((patch: Partial<ShopProfile>) => {
    setPersisted((prev) => ({
      ...prev,
      shop: { ...prev.shop, ...patch },
    }));
  }, []);

  const setLanguage = useCallback((lang: Language) => {
    setPersisted((prev) => ({
      ...prev,
      shop: { ...prev.shop, language: lang },
    }));
  }, []);

  const updateTelegram = useCallback((patch: Partial<TelegramSettings>) => {
    setPersisted((prev) => ({
      ...prev,
      telegram: { ...prev.telegram, ...patch,
        ...(patch.reportLanguage ? { reportLanguageChosen: true } : {}) },
    }));
  }, []);

  const resetDemoData = useCallback(() => {
    setPersisted((prev) => ({
      shop: { ...SOKHA_MART_PROFILE, language: prev.shop.language, onboardingComplete: true },
      products: SOKHA_MART_PRODUCTS,
      sales: SOKHA_MART_SALES,
      expenses: SOKHA_MART_EXPENSES,
      telegram: INITIAL_TELEGRAM_SETTINGS,
    }));
    setCart([]);
    setCartDiscount(0);
    setReportRange('today');
    setNavigation({ screen: 'home', screenHistory: [] });
    showToast(t(persisted.shop.language).toastDemoReset);
  }, [persisted.shop.language, showToast]);

  const restartOnboarding = useCallback(() => {
    setPersisted((prev) => ({
      ...prev,
      shop: { ...prev.shop, onboardingComplete: false },
    }));
    setOnboardingDraft({ name: '', businessType: 'grocery', currency: 'USD' });
    setCart([]);
    setCartDiscount(0);
    setNavigation({ screen: 'welcome', screenHistory: [] });
  }, []);

  return (
    <AppContext.Provider
      value={{
        repositoryMode: Boolean(repository), businessDate: connected?.businessDate ?? repository?.businessDate, reloadRepository, applyServerProduct, repositoryStatus, lastWriteStatus, failedDrafts, resolveFailedDraft, retryRepository, correctStock,
        shop: persisted.shop,
        products: persisted.products,
        sales: persisted.sales,
        expenses: persisted.expenses,
        telegram: { ...persisted.telegram,
          // Cloud shop: the owner signed in through Telegram; reports go to that chat.
          connected: repository ? true : telegramIntegration.status?.connected ?? false,
          accountName: repository ? persisted.shop.name : telegramIntegration.status?.accountName ?? '' },
        telegramIntegration,
        cloudSync,
        screen,
        screenHistory,
        navigate,
        goBack,
        selectedSaleId,
        setSelectedSaleId,
        selectedProductId,
        setSelectedProductId,
        editingExpenseId,
        setEditingExpenseId,
        reportRange,
        setReportRange,
        customStart,
        setCustomStart,
        customEnd,
        setCustomEnd,
        cart,
        cartDiscount,
        setCartDiscount,
        addToCart,
        addQuickSaleToCart,
        updateCartQty,
        removeCartItem,
        clearCart,
        prefillCartFromVoice,
        lastCompletedSaleId,
        completeSale,
        onboardingDraft,
        setOnboardingDraft,
        finishOnboarding,
        enterDemoShop,
        addProduct,
        updateProduct,
        archiveProduct,
        applyProductTemplate,
        voidSale,
        addExpense,
        updateExpense,
        deleteExpense,
        updateShop,
        setLanguage,
        updateTelegram,
        resetDemoData,
        restartOnboarding,
        toasts,
        showToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
