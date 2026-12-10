import type {
  BusinessType,
  Expense,
  Product,
  Sale,
  ShopProfile,
  TelegramSettings,
} from '../types/kamrai';
import { getOffsetDateKey } from '../utils/calculations';

function makeTodayIso(hour: number, minute: number, daysAgo = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export const SOKHA_MART_PRODUCTS: Product[] = [
  {
    id: 'p1',
    name: 'Bottled water',
    nameKm: 'ទឹកសុទ្ធ',
    category: 'Drinks',
    cost: 0.25,
    price: 0.50,
    stock: 48,
    visual: 'water',
    frequentlySold: true,
    verified: true,
    createdAt: makeTodayIso(7, 0, 10),
  },
  {
    id: 'p2',
    name: 'Instant noodles',
    nameKm: 'មីកញ្ចប់',
    category: 'Food',
    cost: 0.35,
    price: 0.60,
    stock: 36,
    visual: 'noodles',
    frequentlySold: true,
    verified: true,
    createdAt: makeTodayIso(7, 5, 10),
  },
  {
    id: 'p3',
    name: 'Coca-Cola',
    nameKm: 'កូកាកូឡា',
    category: 'Drinks',
    cost: 0.40,
    price: 0.75,
    stock: 24,
    visual: 'soda',
    frequentlySold: true,
    verified: true,
    createdAt: makeTodayIso(7, 10, 10),
  },
  {
    id: 'p4',
    name: 'Iced coffee',
    nameKm: 'កាហ្វេទឹកកក',
    category: 'Drinks',
    cost: 0.60,
    price: 1.25,
    stock: 20,
    visual: 'coffee',
    frequentlySold: true,
    verified: true,
    createdAt: makeTodayIso(7, 15, 10),
  },
  {
    id: 'p5',
    name: 'Potato chips',
    nameKm: 'ដំឡូងបំពងកញ្ចប់',
    category: 'Snacks',
    cost: 0.50,
    price: 0.80,
    stock: 18,
    visual: 'chips',
    frequentlySold: false,
    verified: true,
    createdAt: makeTodayIso(7, 20, 10),
  },
  {
    id: 'p6',
    name: 'Fresh milk',
    nameKm: 'ទឹកដោះគោស្រស់',
    category: 'Drinks',
    cost: 0.80,
    price: 1.20,
    stock: 14,
    visual: 'milk',
    frequentlySold: false,
    verified: true,
    createdAt: makeTodayIso(7, 25, 10),
  },
  {
    id: 'p7',
    name: 'Eggs, pack',
    nameKm: 'ពងទា (១ កញ្ចប់)',
    category: 'Groceries',
    cost: 1.50,
    price: 2.00,
    stock: 12,
    visual: 'eggs',
    frequentlySold: true,
    verified: true,
    createdAt: makeTodayIso(7, 30, 10),
  },
  {
    id: 'p8',
    name: 'Rice, 1kg',
    nameKm: 'អង្ករ (១ គីឡូ)',
    category: 'Groceries',
    cost: 0.80,
    price: 1.10,
    stock: 30,
    visual: 'rice',
    frequentlySold: false,
    verified: true,
    createdAt: makeTodayIso(7, 35, 10),
  },
];

const byId = Object.fromEntries(SOKHA_MART_PRODUCTS.map((p) => [p.id, p]));

function item(id: string, quantity: number) {
  const p = byId[id];
  return {
    productId: p.id,
    name: p.name,
    nameKm: p.nameKm,
    unitPrice: p.price,
    unitCost: p.cost,
    quantity,
    visual: p.visual,
  };
}

function buildSale(
  seq: number,
  hour: number,
  minute: number,
  daysAgo: number,
  paymentMethod: 'cash' | 'khqr',
  items: ReturnType<typeof item>[]
): Sale {
  const subtotal = Math.round(items.reduce((s, i) => s + i.unitPrice * i.quantity, 0) * 100) / 100;
  return {
    id: `KM-${daysAgo === 0 ? '10' : daysAgo === 1 ? '09' : '0' + (10 - daysAgo)}${String(seq).padStart(2, '0')}`,
    items,
    subtotal,
    discount: 0,
    total: subtotal,
    paymentMethod,
    cashReceived: paymentMethod === 'cash' ? subtotal : undefined,
    changeGiven: paymentMethod === 'cash' ? 0 : undefined,
    khqrConfirmed: paymentMethod === 'khqr' ? true : undefined,
    status: 'completed',
    createdAt: makeTodayIso(hour, minute, daysAgo),
  };
}

/**
 * 24 Today Transactions reconciling EXACTLY to:
 * Total sales: $85.00 | Product cost: $51.00 | Gross profit: $34.00
 * Cash: $30.00 (9 txns) | KHQR: $55.00 (15 txns)
 */
const TODAY_SALES: Sale[] = [
  // Morning to afternoon, newest first when sorted
  buildSale(24, 13, 52, 0, 'khqr', [item('p7', 2), item('p4', 1), item('p3', 1), item('p1', 2)]), // 7.00 / 4.50
  buildSale(23, 13, 38, 0, 'cash', [item('p7', 2), item('p4', 1), item('p5', 1), item('p2', 1)]), // 6.65 / 4.45
  buildSale(22, 13, 15, 0, 'khqr', [item('p4', 1), item('p2', 1), item('p1', 2)]),               // 2.85 / 1.45
  buildSale(21, 12, 50, 0, 'khqr', [item('p4', 1), item('p3', 2), item('p1', 2)]),               // 3.75 / 1.90
  buildSale(20, 12, 34, 0, 'cash', [item('p8', 2), item('p1', 2), item('p6', 1)]),               // 4.40 / 2.90
  buildSale(19, 12, 18, 0, 'khqr', [item('p1', 3), item('p3', 2)]),                              // 3.00 / 1.55
  buildSale(18, 11, 55, 0, 'khqr', [item('p5', 2), item('p6', 1), item('p4', 1)]),               // 4.05 / 2.40
  buildSale(17, 11, 41, 0, 'cash', [item('p2', 4), item('p7', 1)]),                              // 4.40 / 2.90
  buildSale(16, 11, 20, 0, 'khqr', [item('p7', 1), item('p2', 2), item('p1', 1)]),               // 3.70 / 2.45
  buildSale(15, 11, 4, 0, 'khqr',  [item('p4', 2), item('p3', 2)]),                              // 4.00 / 2.00
  buildSale(14, 10, 48, 0, 'cash', [item('p6', 2), item('p4', 1)]),                              // 3.65 / 2.20
  buildSale(13, 10, 32, 0, 'khqr', [item('p7', 2), item('p2', 2)]),                              // 5.20 / 3.70
  buildSale(12, 10, 15, 0, 'khqr', [item('p6', 1), item('p8', 1), item('p3', 1)]),               // 3.05 / 2.00
  buildSale(11, 9, 54, 0, 'cash',  [item('p1', 3), item('p5', 2)]),                              // 3.10 / 1.75
  buildSale(10, 9, 40, 0, 'khqr',  [item('p2', 3), item('p1', 2)]),                              // 2.80 / 1.55
  buildSale(9, 9, 25, 0, 'khqr',   [item('p4', 2), item('p5', 1)]),                              // 3.30 / 1.70
  buildSale(8, 9, 10, 0, 'cash',   [item('p7', 1), item('p8', 1)]),                              // 3.10 / 2.30
  buildSale(7, 8, 52, 0, 'khqr',   [item('p4', 2), item('p1', 2)]),                              // 3.50 / 1.70
  buildSale(6, 8, 38, 0, 'khqr',   [item('p1', 3), item('p5', 2)]),                              // 3.10 / 1.75
  buildSale(5, 8, 22, 0, 'cash',   [item('p2', 2), item('p3', 1)]),                              // 1.95 / 1.10
  buildSale(4, 8, 10, 0, 'khqr',   [item('p7', 1), item('p2', 2)]),                              // 3.20 / 2.20
  buildSale(3, 7, 50, 0, 'cash',   [item('p4', 1), item('p1', 1)]),                              // 1.75 / 0.85
  buildSale(2, 7, 35, 0, 'khqr',   [item('p4', 2)]),                                             // 2.50 / 1.20
  buildSale(1, 7, 15, 0, 'cash',   [item('p1', 2)]),                                             // 1.00 / 0.50
];

// Historical days (Yesterday + earlier this week) for realistic multi-day reports
const HISTORICAL_SALES: Sale[] = [
  // Yesterday
  buildSale(5, 17, 40, 1, 'khqr', [item('p7', 3), item('p8', 4), item('p4', 2)]),
  buildSale(4, 15, 15, 1, 'cash', [item('p1', 6), item('p3', 4), item('p5', 3)]),
  buildSale(3, 12, 30, 1, 'khqr', [item('p4', 4), item('p6', 3), item('p2', 5)]),
  buildSale(2, 10, 5, 1, 'khqr',  [item('p7', 2), item('p8', 3), item('p3', 4)]),
  buildSale(1, 8, 20, 1, 'cash',  [item('p1', 4), item('p2', 6), item('p4', 2)]),
  // 2 days ago
  buildSale(3, 16, 45, 2, 'khqr', [item('p7', 4), item('p6', 3), item('p8', 5)]),
  buildSale(2, 12, 10, 2, 'cash', [item('p4', 5), item('p3', 6), item('p1', 5)]),
  buildSale(1, 9, 0, 2, 'khqr',   [item('p2', 8), item('p5', 4), item('p7', 2)]),
  // 3 days ago
  buildSale(3, 18, 10, 3, 'khqr', [item('p8', 6), item('p7', 3), item('p4', 3)]),
  buildSale(2, 14, 0, 3, 'cash',  [item('p1', 8), item('p2', 5), item('p3', 4)]),
  buildSale(1, 10, 15, 3, 'khqr', [item('p6', 4), item('p5', 4), item('p4', 2)]),
  // 4 days ago
  buildSale(2, 15, 30, 4, 'khqr', [item('p7', 3), item('p4', 4), item('p3', 5)]),
  buildSale(1, 9, 45, 4, 'cash',  [item('p8', 4), item('p1', 6), item('p2', 4)]),
  // 5 days ago
  buildSale(2, 17, 0, 5, 'cash',  [item('p7', 2), item('p6', 4), item('p5', 3)]),
  buildSale(1, 11, 20, 5, 'khqr', [item('p4', 5), item('p1', 6), item('p8', 3)]),
];

export const SOKHA_MART_SALES: Sale[] = [...TODAY_SALES, ...HISTORICAL_SALES];

export const SOKHA_MART_EXPENSES: Expense[] = [
  {
    id: 'exp-1',
    amount: 3.00,
    category: 'packaging',
    date: getOffsetDateKey(0),
    note: 'Ice & plastic bags for drinks',
    createdAt: makeTodayIso(8, 5, 0),
  },
  {
    id: 'exp-2',
    amount: 5.00,
    category: 'transportation',
    date: getOffsetDateKey(0),
    note: 'Tuk-tuk restock delivery',
    createdAt: makeTodayIso(11, 30, 0),
  },
  {
    id: 'exp-3',
    amount: 6.50,
    category: 'electricity',
    date: getOffsetDateKey(1),
    note: 'Fridge & shop lighting share',
    createdAt: makeTodayIso(18, 0, 1),
  },
  {
    id: 'exp-4',
    amount: 4.00,
    category: 'packaging',
    date: getOffsetDateKey(3),
    note: 'Straws & takeaway cups',
    createdAt: makeTodayIso(10, 0, 3),
  },
];

export const SOKHA_MART_PROFILE: ShopProfile = {
  name: 'Sokha Mart',
  businessType: 'grocery',
  currency: 'USD',
  exchangeRate: 4000,
  language: 'en',
  onboardingComplete: true,
};

export const INITIAL_TELEGRAM_SETTINGS: TelegramSettings = {
  connected: false,
  accountName: '@Sokha_PhnomPenh',
  dailyReportEnabled: true,
  deliveryTime: '20:00',
  reportLanguage: 'km',
  dailyPdfEnabled: true,
};

/** Product templates per business category (verified = false by default so merchant must verify!) */
export function getTemplatesForCategory(businessType: BusinessType): Product[] {
  const now = new Date().toISOString();
  const templates: Record<BusinessType, Omit<Product, 'id' | 'createdAt' | 'verified'>[]> = {
    grocery: [
      { name: 'Bottled water', nameKm: 'ទឹកសុទ្ធ', category: 'Drinks', cost: 0.25, price: 0.50, visual: 'water', frequentlySold: true },
      { name: 'Instant noodles', nameKm: 'មីកញ្ចប់', category: 'Food', cost: 0.35, price: 0.60, visual: 'noodles', frequentlySold: true },
      { name: 'Coca-Cola', nameKm: 'កូកាកូឡា', category: 'Drinks', cost: 0.40, price: 0.75, visual: 'soda', frequentlySold: true },
      { name: 'Iced coffee', nameKm: 'កាហ្វេទឹកកក', category: 'Drinks', cost: 0.60, price: 1.25, visual: 'coffee', frequentlySold: true },
      { name: 'Eggs, pack', nameKm: 'ពងទា (១ កញ្ចប់)', category: 'Groceries', cost: 1.50, price: 2.00, visual: 'eggs' },
      { name: 'Rice, 1kg', nameKm: 'អង្ករ (១ គីឡូ)', category: 'Groceries', cost: 0.80, price: 1.10, visual: 'rice' },
    ],
    food: [
      { name: 'Iced coffee', nameKm: 'កាហ្វេទឹកកក', category: 'Drinks', cost: 0.55, price: 1.25, visual: 'coffee', frequentlySold: true },
      { name: 'Iced milk tea', nameKm: 'តែទឹកដោះគោ', category: 'Drinks', cost: 0.65, price: 1.50, visual: 'milk', frequentlySold: true },
      { name: 'Pork & rice plate', nameKm: 'បាយសាច់ជ្រូក', category: 'Meals', cost: 1.10, price: 2.00, visual: 'food', frequentlySold: true },
      { name: 'Fried noodles', nameKm: 'មីឆា', category: 'Meals', cost: 0.90, price: 1.75, visual: 'noodles' },
      { name: 'Bottled water', nameKm: 'ទឹកសុទ្ធ', category: 'Drinks', cost: 0.25, price: 0.50, visual: 'water' },
    ],
    clothing: [
      { name: 'Cotton T-shirt', nameKm: 'អាវយឺត', category: 'Tops', cost: 3.50, price: 6.00, visual: 'shirt', frequentlySold: true },
      { name: 'Casual shorts', nameKm: 'ខោខ្លី', category: 'Bottoms', cost: 4.00, price: 7.50, visual: 'shirt' },
      { name: 'Canvas tote bag', nameKm: 'កាបូបស្ពាយ', category: 'Accessories', cost: 2.50, price: 5.00, visual: 'bag', frequentlySold: true },
      { name: 'Socks (3 pairs)', nameKm: 'ស្រោមជើង (៣ គូ)', category: 'Accessories', cost: 1.20, price: 2.50, visual: 'package' },
    ],
    market: [
      { name: 'Fresh fruit pack', nameKm: 'ផ្លែឈើស្រស់ (១ កញ្ចប់)', category: 'Produce', cost: 1.00, price: 1.75, visual: 'food', frequentlySold: true },
      { name: 'Rice, 5kg', nameKm: 'អង្ករ (៥ គីឡូ)', category: 'Staples', cost: 3.80, price: 5.00, visual: 'rice', frequentlySold: true },
      { name: 'Bottled water', nameKm: 'ទឹកសុទ្ធ', category: 'Drinks', cost: 0.25, price: 0.50, visual: 'water' },
      { name: 'Snack pack', nameKm: 'នំកញ្ចប់', category: 'Snacks', cost: 0.45, price: 0.80, visual: 'chips' },
    ],
    other: [
      { name: 'Popular item A', nameKm: 'ទំនិញពេញនិយម A', category: 'General', cost: 1.00, price: 1.75, visual: 'package', frequentlySold: true },
      { name: 'Popular item B', nameKm: 'ទំនិញពេញនិយម B', category: 'General', cost: 2.00, price: 3.50, visual: 'bag', frequentlySold: true },
      { name: 'Bottled water', nameKm: 'ទឹកសុទ្ធ', category: 'Drinks', cost: 0.25, price: 0.50, visual: 'water' },
    ],
  };

  return templates[businessType].map((tpl, idx) => ({
    ...tpl,
    id: `tpl-${businessType}-${idx + 1}`,
    verified: false,
    createdAt: now,
  }));
}
