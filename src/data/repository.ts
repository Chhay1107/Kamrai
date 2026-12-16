import * as db from '../lib/db.ts';
import type { CartItem, Expense, Product, Sale, ShopProfile } from '../types/kamrai.ts';
import { formatMinor, fromMinor, toMinor } from './repositoryMoney.ts';

export interface FailedDraft { id: string; kind: 'sale' | 'expense'; description: string; error: string }
export type WriteStatus = 'synced' | 'queued';
export interface Repository {
  shopId: string;
  profile: ShopProfile;
  businessDate?: string;
  load(): Promise<{ products: Product[]; expenses: Expense[]; sales?: Sale[] }>;
  saveSale(cart: CartItem[], discount: number, payment: { paymentMethod: 'cash' | 'khqr'; cashReceived?: number; khqrConfirmed?: boolean }, id: string): Promise<{ sale: Sale; status: WriteStatus }>;
  addExpense(expense: Omit<Expense, 'id' | 'createdAt'>, id: string): Promise<{ expense: Expense; status: WriteStatus }>;
  voidExpense(id: string): Promise<void>;
  correctStock(itemId: string, qty: number): Promise<Product>;
  failedDrafts(): Promise<FailedDraft[]>;
  retryFailed(draft: FailedDraft): Promise<void>;
  discardFailed(draft: FailedDraft): Promise<void>;
  sync(): Promise<{ pending: number; failed: number }>;
}
export type RepositoryApi = Pick<typeof db, 'listItems' | 'listExpenses' | 'createSale' | 'addExpense' | 'voidExpense' | 'adjustStock' | 'flushQueue' | 'listQueuedSales' | 'listQueuedExpenses' | 'discardQueuedSale' | 'discardQueuedExpense'> & Partial<Pick<typeof db, 'listSales'>>;
export function productFromRow(row: db.Item, profile: ShopProfile): Product {
  if (row.currency !== profile.currency) throw new Error('bad_currency');
  if (!row.id || typeof row.name !== 'string' || !row.name.trim() || !Number.isSafeInteger(row.price_minor) || row.price_minor < 0 || (row.cost_minor !== null && (!Number.isSafeInteger(row.cost_minor) || row.cost_minor < 0)) || (row.track_stock && !Number.isSafeInteger(row.stock_qty))) throw new Error('bad_input');
  // Saved customization (migration 0014): category, visual, photo and flags come from the server row.
  return { id: row.id, name: row.name, nameKm: row.name_km || undefined, category: row.category || (profile.language === 'km' ? 'មិនមានប្រភេទ' : 'Uncategorized'),
    cost: row.cost_minor === null ? null : fromMinor(row.cost_minor, profile.currency, profile.exchangeRate),
    price: fromMinor(row.price_minor, profile.currency, profile.exchangeRate), stock: row.track_stock ? row.stock_qty : null,
    visual: (row.visual || 'package') as Product['visual'], photoUrl: row.photo_url ?? undefined, frequentlySold: row.frequently_sold ?? false,
    createdAt: row.created_at, archived: !row.active, verified: row.verified ?? true };
}
export function createPostgresRepository(shopId: string, profile: ShopProfile, api: RepositoryApi = db, businessDate?: string): Repository {
  const minor = (n: number) => toMinor(n, profile.currency, profile.exchangeRate);
  const amount = (n: number) => fromMinor(n, profile.currency, profile.exchangeRate);
  const repository: Repository = {
    shopId, profile, businessDate,
    async load() {
      const businessDate = repository.businessDate;   // the current server day; it can move while the app is open
      const [items, expenses, queuedExpenses, queuedSales] = await Promise.all([api.listItems(shopId), api.listExpenses(shopId, '1970-01-01', '9999-12-31'), api.listQueuedExpenses(), api.listQueuedSales()]);
      const pendingExpenses = queuedExpenses.filter(row => row.input.shopId === shopId && row.status === 'pending' && !expenses.some(e => e.id === row.id));
      const products = items.map(row => {
        const product = productFromRow(row, profile);
        // Only queued sales are previews; PostgreSQL remains authoritative after sync.
        if (typeof product.stock === 'number') product.stock -= queuedSales.filter(s => s.input.shopId === shopId && s.status === 'pending').reduce((n, s) => n + s.input.lines.filter(l => l.itemId === product.id).reduce((q, l) => q + l.qty, 0), 0);
        return product;
      });
      const storedSales = api.listSales && businessDate ? await api.listSales(shopId, '1970-01-01', businessDate, { limit: 200 }) : [];
      return { products, sales: storedSales.map(saleFromRow), expenses: [...pendingExpenses.map(row => ({ id: row.id, amount: amount(row.input.amountMinor), category: row.input.category, date: row.input.expenseDate!, note: row.input.note, createdAt: new Date(row.queuedAt).toISOString() })), ...expenses.filter(row => !row.voided_at).map(row => {
        if (row.currency !== profile.currency) throw new Error('bad_currency');
        return { id: row.id, amount: amount(row.amount_minor), category: row.category as Expense['category'], date: row.expense_date, note: row.note ?? undefined, createdAt: row.created_at };
      })] };
    },
    async saveSale(cart, discount, payment, id) {
      const result = await api.createSale({ id, shopId, currency: profile.currency, exchangeRate: profile.exchangeRate,
        paymentMethod: payment.paymentMethod, discountMinor: minor(discount), currencyPaid: profile.currency,
        paidMinor: payment.paymentMethod === 'cash' && payment.cashReceived !== undefined ? minor(payment.cashReceived) : undefined,
        lines: cart.map(line => ({ itemId: line.productId ?? undefined, name: line.productId ? undefined : line.name, qty: line.quantity,
          unitPriceMinor: minor(line.unitPrice), ...(!line.productId && line.unitCost !== null ? { unitCostMinor: minor(line.unitCost) } : {}) })) });
      if (result.status === 'rejected') throw new Error(result.error);
      const subtotal = cart.reduce((n, line) => n + minor(line.unitPrice) * line.quantity, 0);
      const total = result.status === 'synced' ? result.sale.total_minor : subtotal - minor(discount);
      return { status: result.status, sale: { id, items: cart.map(line => ({ ...line })), subtotal: amount(subtotal), discount: amount(minor(discount)), total: amount(total),
        ...payment, changeGiven: payment.paymentMethod === 'cash' && payment.cashReceived !== undefined ? amount(Math.max(0, minor(payment.cashReceived) - total)) : undefined,
        status: 'completed', authoritative: false, currency: profile.currency, exchangeRate: profile.exchangeRate, createdAt: result.status === 'synced' ? result.sale.created_at : new Date().toISOString() } };
    },
    async addExpense(expense, id) {
      const result = await api.addExpense({ id, shopId, currency: profile.currency, amountMinor: minor(expense.amount), category: expense.category,
        expenseDate: expense.date || repository.businessDate, note: expense.note });
      if (result.status === 'rejected') throw new Error(result.error);
      return { status: result.status, expense: result.status === 'synced'
        ? { id, amount: amount(result.expense.amount_minor), category: result.expense.category as Expense['category'], date: result.expense.expense_date, note: result.expense.note ?? undefined, createdAt: result.expense.created_at }
        : { ...expense, id, date: expense.date || db.phnomPenhToday(), createdAt: new Date().toISOString() } };
    },
    async voidExpense(id) { await api.voidExpense(id); },
    async correctStock(itemId, qty) { return productFromRow(await api.adjustStock(itemId, qty), profile); },
    async failedDrafts() {
      const [sales, expenses] = await Promise.all([api.listQueuedSales(), api.listQueuedExpenses()]);
      const failedSales = sales.filter(row => row.input.shopId === shopId && row.status === 'failed');
      // Inspect the durable queues first. A successful offline save must not wait
      // for a catalogue fetch merely to discover that there are no rejected drafts.
      const items = failedSales.length && !(typeof navigator !== 'undefined' && navigator.onLine === false)
        ? await api.listItems(shopId).catch(() => []) : [];
      return [
        ...failedSales.map(row => ({ id: row.id, kind: 'sale' as const,
          description: row.input.lines.map(line => `${line.qty} × ${line.name ?? items.find(item => item.id === line.itemId)?.name ?? '—'}`).join(', '), error: row.lastError ?? '' })),
        ...expenses.filter(row => row.input.shopId === shopId && row.status === 'failed').map(row => ({ id: row.id, kind: 'expense' as const,
          description: `${formatMinor(row.input.amountMinor, row.input.currency)} · ${row.input.expenseDate}`, error: row.lastError ?? '' })),
      ];
    },
    async retryFailed(draft) {
      if (draft.kind === 'sale') {
        const row = (await api.listQueuedSales()).find(row => row.id === draft.id && row.input.shopId === shopId && row.status === 'failed');
        if (!row) return;
        const result = await api.createSale(row.input);
        if (result.status === 'rejected') throw new Error(result.error);
      } else {
        const row = (await api.listQueuedExpenses()).find(row => row.id === draft.id && row.input.shopId === shopId && row.status === 'failed');
        if (!row) return;
        const result = await api.addExpense(row.input);
        if (result.status === 'rejected') throw new Error(result.error);
      }
    },
    async discardFailed(draft) {
      const rows = draft.kind === 'sale' ? await api.listQueuedSales() : await api.listQueuedExpenses();
      if (!rows.some(row => row.id === draft.id && row.input.shopId === shopId && row.status === 'failed')) return;
      if (draft.kind === 'sale') await api.discardQueuedSale(draft.id); else await api.discardQueuedExpense(draft.id);
    },
    async sync() {
      await api.flushQueue();
      const [sales, expenses] = await Promise.all([api.listQueuedSales(), api.listQueuedExpenses()]);
      const rows = [...sales, ...expenses].filter(row => row.input.shopId === shopId);
      return { pending: rows.filter(row => row.status === 'pending').length, failed: rows.filter(row => row.status === 'failed').length };
    },
  };
  return repository;
}

/** Preserve server totals, per-sale currency/rate and line allocations; no client profit calculation. */
export function saleFromRow(row: db.SaleWithLines): Sale {
  if (!['KHR', 'USD'].includes(row.currency) || !Number.isFinite(row.exchange_rate) || row.exchange_rate <= 0 || !Array.isArray(row.lines)) throw new Error('bad_input');
  const currency = row.currency as ShopProfile['currency'];
  const amount = (n: number) => fromMinor(n, currency, row.exchange_rate);
  const subtotal = row.lines.reduce((n, line) => n + line.qty * line.unit_price_minor, 0);
  return { id: row.id, items: row.lines.map(line => ({ productId: line.item_id, name: line.name, quantity: line.qty,
    unitPrice: amount(line.unit_price_minor), unitCost: line.unit_cost_minor === null ? null : amount(line.unit_cost_minor),
    saleLineId: line.id, discountMinor: line.discount_minor })), subtotal: amount(subtotal),
    discount: amount(row.lines.reduce((n, line) => n + line.discount_minor, 0)), total: amount(row.total_minor),
    paymentMethod: row.payment_method === 'khqr' ? 'khqr' : 'cash', status: row.status as Sale['status'],
    cashReceived: row.paid_minor === null ? undefined : fromMinor(row.paid_minor, (row.currency_paid ?? currency) as ShopProfile['currency'], row.exchange_rate),
    currency, exchangeRate: row.exchange_rate, businessDate: row.business_date ?? undefined, authoritative: true, createdAt: row.created_at };
}
