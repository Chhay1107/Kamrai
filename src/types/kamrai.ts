export type Language = 'en' | 'km';
export type Currency = 'USD' | 'KHR';
export type BusinessType = 'grocery' | 'food' | 'clothing' | 'market' | 'other';
export type PaymentMethod = 'cash' | 'khqr';
export type ExpenseCategory = 'transportation' | 'rent' | 'electricity' | 'packaging' | 'other' | 'owner_withdrawal';
export type DateRangeKey = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

export type ProductVisualType =
  | 'water'
  | 'noodles'
  | 'soda'
  | 'coffee'
  | 'chips'
  | 'milk'
  | 'eggs'
  | 'rice'
  | 'food'
  | 'shirt'
  | 'bag'
  | 'package';

export interface Product {
  id: string;
  name: string;
  nameKm?: string;
  category: string;
  cost: number | null; // stored in USD base; null means missing cost
  price: number; // stored in USD base
  stock?: number | null;
  visual: ProductVisualType;
  photoUrl?: string;
  frequentlySold?: boolean;
  verified?: boolean; // template items require explicit merchant verification
  archived?: boolean;
  createdAt: string;
}

export interface CartItem {
  productId: string | null; // null for Quick Sale
  name: string;
  nameKm?: string;
  unitPrice: number;
  unitCost: number | null;
  quantity: number;
  visual?: ProductVisualType;
  saleLineId?: string;
  discountMinor?: number;
}

export interface Sale {
  id: string;
  items: CartItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethod;
  cashReceived?: number;
  changeGiven?: number;
  khqrConfirmed?: boolean;
  status: 'completed' | 'voided' | 'refunded';
  currency?: Currency;
  exchangeRate?: number;
  businessDate?: string;
  authoritative?: boolean;
  createdAt: string; // ISO string
}

export interface Expense {
  id: string;
  amount: number;
  category: ExpenseCategory;
  date: string; // YYYY-MM-DD local date
  note?: string;
  createdAt: string;
}

export interface TelegramSettings {
  connected: boolean;
  accountName: string;
  dailyReportEnabled: boolean;
  deliveryTime: string;
  reportLanguage: Language;
  reportLanguageChosen?: boolean;
  dailyPdfEnabled?: boolean;
}

export interface InvoiceTemplate {
  businessName: string;
  phone: string;
  footer: string;
  accent: 'green' | 'ink' | 'blue';
  showSignature: boolean;
  language: Language;
}

export interface ShopProfile {
  name: string;
  businessType: BusinessType;
  currency: Currency;
  exchangeRate: number; // 1 USD = 4000 KHR
  language: Language;
  onboardingComplete: boolean;
  invoiceTemplate?: InvoiceTemplate;
}

export interface ShopState {
  shop: ShopProfile;
  products: Product[];
  sales: Sale[];
  expenses: Expense[];
  telegram: TelegramSettings;
}

export type ScreenId =
  | 'welcome'           // Screen 01
  | 'create-shop'       // Screen 02
  | 'choose-start'      // Screen 03
  | 'setup-complete'    // Screen 04
  | 'daily-review'
  | 'capture-review'    // Capture to Entries: review a notebook page read by the bot
  | 'actions'
  | 'home'              // Screen 05
  | 'pos'               // Screen 06
  | 'review-sale'       // Screen 07
  | 'payment-method'    // Screen 08
  | 'sale-success'      // Screen 09
  | 'sales-history'     // Screen 10
  | 'transaction-detail'// Screen 11
  | 'products'          // Screen 12
  | 'add-product'       // Screen 13
  | 'product-detail'    // Screen 14
  | 'add-expense'       // Screen 15
  | 'expense-history'   // Screen 16
  | 'reports'           // Screen 17
  | 'profit-by-product' // Screen 18
  | 'profit-calc'       // Screen 19
  | 'telegram'          // Screen 20
  | 'telegram-preview'  // Screen 21
  | 'settings'          // Screen 22
  | 'invoice-template';

export interface FinancialSummary {
  totalSales: number;
  knownProductCost: number;
  grossProfit: number; // computed from sales where cost is known; partial if incomplete
  businessExpenses: number;
  estimatedNetProfit: number;
  transactionCount: number;
  cashTotal: number;
  khqrTotal: number;
  hasMissingCosts: boolean;
  missingCostSaleCount: number;
  unknownCostRevenue: number;
  profitMarginPct: number;
}
