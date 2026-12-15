import * as api from '../lib/db';
import { productFromRow } from './repository';
import { toMinor } from './repositoryMoney';
import type { BusinessType, Product, ShopProfile } from '../types/kamrai';

/**
 * Server writes for the old screens in a cloud shop. Each call goes through the same
 * PostgreSQL functions the cloud screens use, so cost, stock and void history stay
 * server-authoritative (cost changes apply to future sales only; stock edits are audited).
 */
export type ProductDraft = Pick<Product, 'name' | 'price' | 'cost' | 'stock'> & Partial<Pick<Product, 'nameKm' | 'category' | 'visual' | 'photoUrl' | 'frequentlySold'>>;

const metadata = (d: ProductDraft): api.ItemMetadataPatch => ({
  ...(d.nameKm !== undefined ? { name_km: d.nameKm } : {}), ...(d.category !== undefined ? { category: d.category } : {}),
  ...(d.visual !== undefined ? { visual: d.visual } : {}), ...(d.photoUrl !== undefined ? { photo_url: d.photoUrl } : {}),
  ...(d.frequentlySold !== undefined ? { frequently_sold: d.frequentlySold } : {}),
});

export async function createProduct(shopId: string, shop: ShopProfile, d: ProductDraft, id: string): Promise<Product> {
  const m = (n: number) => toMinor(n, shop.currency, shop.exchangeRate);
  // Retry-safe: a second confirm after a lost reply finds the row instead of adding a duplicate.
  const existing = (await api.listItems(shopId, { includeInactive: true })).find(p => p.id === id);
  let row = existing ?? await api.createItem({ id, shop_id: shopId, name: d.name.trim(), currency: shop.currency, price_minor: m(d.price),
    cost_minor: d.cost === null ? null : m(d.cost), track_stock: typeof d.stock === 'number', stock_qty: d.stock ?? 0 });
  const meta = metadata(d);
  if (Object.keys(meta).length) row = await api.setItemMetadata(row.id, meta);
  return productFromRow(row, shop);
}

export async function editProduct(shop: ShopProfile, before: Product, d: ProductDraft): Promise<Product> {
  const m = (n: number) => toMinor(n, shop.currency, shop.exchangeRate);
  let row = await api.updateItem(before.id, { name: d.name.trim(), price_minor: m(d.price), ...(typeof d.stock === 'number' && before.stock == null ? { track_stock: true } : {}) });
  const costBefore = before.cost === null ? null : m(before.cost), costAfter = d.cost === null ? null : m(d.cost);
  if (costAfter !== costBefore) row = await api.setItemCost(before.id, costAfter, 'Owner confirmed');
  if (typeof d.stock === 'number' && d.stock !== before.stock) row = await api.adjustStock(before.id, d.stock);
  const meta = metadata(d);
  if (Object.keys(meta).length) row = await api.setItemMetadata(before.id, meta);
  return productFromRow(row, shop);
}

export async function archiveProduct(shop: ShopProfile, id: string): Promise<Product> {
  return productFromRow(await api.updateItem(id, { active: false }), shop);
}

export const voidSale = (saleId: string) => api.voidSale(saleId, 'Owner voided');

const shopType = (b: BusinessType) => b === 'food' ? 'drinks_food' : b === 'clothing' ? 'accessories_goods' : 'general';
export const saveShopProfile = (shopId: string, name: string, type: BusinessType) => api.updateShopCustomization(shopId, { name: name.trim(), shop_type: shopType(type) });
export const saveLanguage = (shopId: string, language: ShopProfile['language']) => api.updateShopCustomization(shopId, { language });
