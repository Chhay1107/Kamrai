import { validateSnapshot } from './report.mjs';

const visualTypes = ['water','noodles','soda','coffee','chips','milk','eggs','rice','food','shirt','bag','package'];
const categories = ['transportation','rent','electricity','packaging','other'];
const businessTypes = ['grocery','food','clothing','market','other'];
const fail = () => { throw Object.assign(new Error('Invalid shop data. Your changes were not saved.'), { status: 400 }); };
const text = (value, max = 240) => typeof value === 'string' && value.length <= max;
const amount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e9;
const date = value => text(value, 40) && !Number.isNaN(Date.parse(value));
const unique = list => new Set(list.map(item => item.id)).size === list.length;

export function newShopState() {
  return { shop: { name: 'ហាងរបស់ខ្ញុំ', businessType: 'grocery', currency: 'USD', exchangeRate: 4000,
    language: 'km', onboardingComplete: false }, products: [], sales: [], expenses: [],
    telegram: { connected: false, accountName: '', dailyReportEnabled: true, deliveryTime: '20:00',
      reportLanguage: 'km', dailyPdfEnabled: true } };
}

/** Full POS data is separate from the reduced reporting snapshot. */
export function validateShopState(raw) {
  const report = validateSnapshot(raw);
  if (!businessTypes.includes(raw.shop.businessType) || !['en', 'km'].includes(raw.shop.language)
    || typeof raw.shop.onboardingComplete !== 'boolean' || !Array.isArray(raw.products) || raw.products.length > 10000) fail();
  const products = raw.products.map(product => {
    if (!product || !text(product.id, 120) || !product.id || !text(product.name) || !product.name.trim()
      || (product.nameKm !== undefined && !text(product.nameKm)) || !text(product.category, 120)
      || (product.cost !== null && !amount(product.cost)) || !amount(product.price) || !visualTypes.includes(product.visual)
      || !date(product.createdAt) || (product.stock != null && (!Number.isSafeInteger(product.stock) || product.stock < 0))) fail();
    for (const field of ['archived','frequentlySold','verified']) if (product[field] !== undefined && typeof product[field] !== 'boolean') fail();
    if (product.photoUrl !== undefined && (!text(product.photoUrl, 700000)
      || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(product.photoUrl))) fail();
    return { id: product.id, name: product.name.trim(), ...(product.nameKm ? { nameKm: product.nameKm } : {}),
      category: product.category, cost: product.cost, price: product.price, visual: product.visual,
      createdAt: product.createdAt, stock: product.stock ?? null, archived: Boolean(product.archived),
      verified: product.verified !== false, frequentlySold: Boolean(product.frequentlySold),
      ...(product.photoUrl ? { photoUrl: product.photoUrl } : {}) };
  });
  const sales = report.sales.map((sale, index) => ({ ...sale,
    items: sale.items.map((item, i) => {
      const original = raw.sales[index].items[i];
      if (original.productId !== undefined && original.productId !== null && !text(original.productId, 120)) fail();
      if (original.visual !== undefined && !visualTypes.includes(original.visual)) fail();
      return { ...item, productId: original.productId || null, ...(original.visual ? { visual: original.visual } : {}) };
    }),
    ...(typeof raw.sales[index].khqrConfirmed === 'boolean' ? { khqrConfirmed: raw.sales[index].khqrConfirmed } : {}),
  }));
  const expenses = report.expenses.map((expense, index) => {
    const original = raw.expenses[index];
    if (!text(original.id, 120) || !original.id || !categories.includes(original.category)
      || !date(original.createdAt) || (original.note !== undefined && !text(original.note, 1000))) fail();
    return { ...expense, id: original.id, category: original.category, createdAt: original.createdAt,
      ...(original.note ? { note: original.note } : {}) };
  });
  if (!unique(products) || !unique(sales) || !unique(expenses)) fail();
  return { shop: { ...report.shop, language: raw.shop.language, businessType: raw.shop.businessType,
    onboardingComplete: raw.shop.onboardingComplete }, products, sales, expenses,
    telegram: { ...report.telegram, connected: false, accountName: '', reportLanguageChosen: raw.telegram.reportLanguageChosen === true } };
}
