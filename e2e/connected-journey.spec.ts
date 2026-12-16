import { test, expect, type Page } from '@playwright/test';
import { createBackend, installTelegram } from './mock';
import { connectedText } from '../src/i18n/connected';
import { experience } from '../src/i18n/profitExperience';
import { t } from '../src/i18n/translations';

/**
 * Cloud (Supabase) shop on the old 4-tab screens (founder decision 2026-12-15).
 * Same guarantees as before: figures come from the server, every change to real records
 * is explained and confirmed first, and nothing falls back to the legacy local store.
 */
const ITEM = '00000000-0000-4000-8000-000000000001';
const C = connectedText('en'), L = t('en');
async function shop(page: Page, opts: { cost?: number | null; price?: number; stock?: number; lang?: 'km' | 'en'; go?: string } = {}) {
  const backend = createBackend({ lang: opts.lang ?? 'en' });
  backend.state.user = { id: 'test-owner', consentAt: '2026-12-12T00:00:00Z' };
  backend.state.shops.push({ id: 'test-shop', name: 'Pilot test shop', type: 'general', currency: 'KHR', default_exchange_rate: 4100, language: opts.lang ?? 'en', report_hour: 20, completedAt: '2026-12-12T00:00:00Z' });
  backend.state.items.push({ id: ITEM, shop_id: 'test-shop', name: 'Pilot item', currency: 'KHR', price_minor: opts.price ?? 2500, cost_minor: opts.cost === undefined ? 3000 : opts.cost, stock_qty: opts.stock ?? 20, track_stock: true, active: true });
  await backend.install(page); await installTelegram(page, { lang: opts.lang ?? 'en' });
  const legacy: string[] = [];
  page.on('request', r => { if (/\/api\/miniapp|\/api\/telegram/.test(r.url())) legacy.push(r.url()); });
  await page.goto(`/${opts.go ? `?go=${encodeURIComponent(opts.go)}` : ''}`);
  if (!opts.go) await expect(page.getByTestId('profit-figure')).toBeVisible();
  return { backend, legacy };
}
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
async function sale(page: Page, acknowledgement = L.completeSale) {
  await tab(page, L.navSales);
  await page.getByText('Pilot item', { exact: true }).first().click();
  await page.getByRole('button', { name: L.viewCart, exact: true }).click();
  await page.getByRole('button', { name: L.continueToPayment, exact: true }).click();
  await page.getByRole('button', { name: acknowledgement, exact: true }).click();
  await expect(page.getByText(L.saleRecordedTitle, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: L.backToHome, exact: true }).click();
}
const confirm = (page: Page) => page.getByRole('alertdialog').getByRole('button', { name: C.confirm, exact: true }).click();
const profit = (page: Page) => page.getByTestId('profit-figure');
const guardian = (page: Page) => page.getByRole('button').filter({ hasText: C.actions }).first();

test('normal merchant journey: loss evidence, approved price, next POS sale, review and Telegram settings', async ({ page }) => {
  const { backend, legacy } = await shop(page);
  await sale(page, experience('en').sellAnyway);
  await expect(profit(page)).toHaveText('-500 ៛');
  await expect(guardian(page)).toContainText(C.price_below_cost);
  await guardian(page).click();
  const action = page.locator('article').filter({ has: page.getByRole('heading', { name: C.price_below_cost, exact: true }) });
  await action.getByRole('button', { name: C.inspect }).click();
  await expect(page.getByRole('dialog').getByText(`${C.unitShortfall}: 500 ៛`, { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByText(`${C.cost}: 3,000 ៛`, { exact: true })).toBeVisible();
  await page.getByRole('dialog').getByLabel(C.price, { exact: true }).fill('3500');
  await page.getByRole('dialog').getByRole('button', { name: C.savePrice }).click();
  expect(backend.state.items[0].price_minor).toBe(2500);
  await confirm(page);
  await expect.poll(() => backend.state.items[0].price_minor).toBe(3500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await sale(page);
  expect(backend.state.sales[0].lines[0].unit_price_minor).toBe(2500);
  expect(backend.state.sales[1].lines[0].unit_price_minor).toBe(3500);
  await expect(profit(page)).toHaveText('0 ៛');
  // Daily review is still reached from Profit Guardian and from the bot's review link.
  await page.goto('/?go=review');
  await page.getByLabel(C.confirmReview).check();
  await page.getByRole('button', { name: C.finishReview }).click();
  expect(backend.state.reviews['2026-12-12']).toBeUndefined();
  await confirm(page);
  await expect.poll(() => backend.state.reviews['2026-12-12']).toBeTruthy();
  // Old Telegram screen: each change is confirmed, then saved on the server.
  await page.goto('/');
  await page.getByRole('button', { name: L.settingsTitle }).first().click();
  await page.getByRole('button', { name: /Telegram daily reports/ }).click();
  await page.getByRole('button', { name: '19:00', exact: true }).click();
  expect(backend.state.shops[0].report_hour).toBe(20);
  await confirm(page);
  await expect.poll(() => backend.state.shops[0].report_hour).toBe(19);
  await page.getByRole('switch').click();
  expect(backend.state.shops[0].digest_enabled).not.toBe(false);
  await confirm(page);
  await expect.poll(() => backend.state.shops[0].digest_enabled).toBe(false);
  expect(legacy).toEqual([]);
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).not.toContain('mock-token'); expect(stored).not.toContain('kamrai_prototype_v1'); expect(stored).not.toContain('kamrai_onboarding_handoff');
});

test('missing cost stays incomplete until the owner confirms the evidence backfill', async ({ page }) => {
  const { backend } = await shop(page, { cost: null, price: 5000 });
  await sale(page, experience('en').acknowledge);
  await expect(guardian(page)).toContainText(C.missing_cost);
  await guardian(page).click();
  const action = page.locator('article').filter({ has: page.getByRole('heading', { name: C.missing_cost }) });
  await expect(action.getByText(C.dismiss)).toHaveCount(0);
  await action.getByRole('button', { name: C.inspect }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(C.cost, { exact: true }).fill('3000');
  await expect(dialog.getByText(/2026-12-12 · Pilot item × 1/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: C.backfill })).toBeDisabled();
  await dialog.getByLabel(C.evidenceHint).check();
  await dialog.getByRole('button', { name: C.backfill }).click();
  expect(backend.state.sales[0].lines[0].unit_cost_minor).toBeNull();
  await confirm(page);
  await expect.poll(() => backend.state.sales[0].lines[0].unit_cost_minor).toBe(3000);
  await page.goto('/');
  await expect(profit(page)).toHaveText('2,000 ៛');
});

test('restock from a bot link: preview uses the weighted average and requires confirmation', async ({ page }) => {
  const { backend } = await shop(page, { price: 5000, stock: 10, go: `item:${ITEM}` });
  await page.getByLabel(C.quantity, { exact: true }).fill('10');
  await page.getByLabel(`${C.totalCost} (KHR)`, { exact: true }).fill('40000');
  await expect(page.getByTestId('restock-average')).toContainText('3,500 ៛');
  await page.getByRole('button', { name: C.restock, exact: true }).click();
  expect(backend.state.items[0].stock_qty).toBe(10);
  await confirm(page);
  await expect.poll(() => backend.state.items[0].stock_qty).toBe(20);
  expect(backend.state.items[0].cost_minor).toBe(3500);
  expect(backend.state.expenses).toHaveLength(0);
  expect(backend.state.purchases).toHaveLength(1);
});

test('read failures show retry, never zeros as real figures, and never fall back to a separate shop', async ({ page }) => {
  const { backend, legacy } = await shop(page, { price: 5000 });
  await sale(page);
  await expect(profit(page)).toHaveText('2,000 ៛');
  backend.state.failNext = { fn: 'profit_summary', times: 1 };
  await page.getByRole('tab', { name: L.yesterday, exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('alert').getByRole('button', { name: experience('en').retry, exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(legacy).toEqual([]);
});

test('invalid launch target falls back to Home; Khmer old Home fits 360px', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await shop(page, { lang: 'km', go: 'item:../other-shop' });
  await expect(profit(page)).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('button', { name: t('km').navHome })).toBeVisible();
  await page.screenshot({ path: info.outputPath('khmer-home.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  const K = connectedText('km');
  await page.goto('/?go=review');
  await expect(page.getByLabel(K.review, { exact: true })).toHaveValue('2026-12-12');
});

test('bootstrap failure retries safely and a non-owner never enters the owner POS', async ({ page }) => {
  const { backend, legacy } = await shop(page);
  backend.state.failNext = { fn: 'shop_bootstrap', times: 1 };
  await page.reload();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('button', { name: experience('en').retry, exact: true }).click();
  await expect(profit(page)).toBeVisible();
  backend.state.role = 'staff';
  await page.reload();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  expect(backend.state.calls).not.toContain('create_sale');
  expect(legacy).toEqual([]);
});

test('reopen shows the saved sale; void requires confirmation, is recorded on the server and refreshes profit', async ({ page }) => {
  const { backend } = await shop(page, { price: 5000 });
  await sale(page);
  await page.reload();
  await expect(profit(page)).toHaveText('2,000 ៛');
  await tab(page, L.navReports);
  await page.getByRole('button', { name: L.salesHistoryLink }).click();
  await page.getByRole('button').filter({ hasText: 'Pilot item' }).first().click();
  await page.getByRole('button', { name: L.voidTransaction, exact: true }).click();
  expect(backend.state.sales[0].status).toBe('completed');
  await page.getByRole('alertdialog').getByRole('button', { name: L.confirmVoid, exact: true }).click();
  await expect.poll(() => backend.state.sales[0].status).toBe('voided');
  await page.goto('/');
  await expect(profit(page)).toHaveText('0 ៛');
});

test('sales history lists every saved sale, including rows that share a timestamp', async ({ page }) => {
  const { backend } = await shop(page, { price: 5000 });
  backend.state.sales.push(...Array.from({ length: 51 }, (_, index) => ({
    id: `00000000-0000-4000-9000-${String(index + 1).padStart(12, '0')}`, shop_id: 'test-shop',
    business_date: '2026-12-12', created_at: '2026-12-12T10:00:00Z', total_minor: 5000, discount_minor: 0,
    currency: 'KHR', exchange_rate: 4100, payment_method: 'cash', status: 'completed',
    lines: [{ id: `line-${index}`, item_id: ITEM, name: `Historical item ${index + 1}`, qty: 1, unit_price_minor: 5000,
      unit_cost_minor: 3000, line_cost_minor: 3000, discount_minor: 0, line_net_minor: 5000 }],
  })));
  await page.reload();
  await expect(profit(page)).toBeVisible();
  await tab(page, L.navReports);
  await page.getByRole('button', { name: L.salesHistoryLink }).click();
  for (const n of [1, 2, 26, 50, 51]) await expect(page.getByText(new RegExp(`Historical item ${n}\\b`)).first()).toBeAttached();
});

test('product creation and future cost are explicit; past sale costs remain unchanged', async ({ page }) => {
  const { backend } = await shop(page, { price: 5000 });
  await sale(page);
  await tab(page, L.navProducts);
  await page.getByRole('button', { name: L.addProductBtn }).first().click();
  await page.getByLabel(L.productNameLabel).fill('New rice');
  await page.getByLabel(L.costPerItemLabel).fill('0');
  await page.getByLabel(L.sellingPriceLabel).fill('2000');
  await page.getByLabel(L.stockOptionalLabel).fill('5');
  await page.getByRole('button', { name: L.saveProduct, exact: true }).click();
  expect(backend.state.items).toHaveLength(1);
  await confirm(page);
  await expect.poll(() => backend.state.items.length).toBe(2);
  expect(backend.state.items[1]).toMatchObject({ name: 'New rice', price_minor: 2000, cost_minor: 0, stock_qty: 5 });
  await page.getByText('Pilot item', { exact: true }).first().click();
  await page.getByLabel(L.costPerItemLabel).fill('3500');
  await page.getByRole('button', { name: L.saveChanges, exact: true }).click();
  await expect(page.getByRole('alertdialog')).toContainText('3,000 ៛ → 3,500 ៛');
  expect(backend.state.items[0].cost_minor).toBe(3000);
  await confirm(page);
  await expect.poll(() => backend.state.items[0].cost_minor).toBe(3500);
  expect(backend.state.sales[0].lines[0].unit_cost_minor).toBe(3000);
});

test('reports show the server product ranking and profit', async ({ page }) => {
  await shop(page, { price: 5000 });
  await sale(page);
  await page.route('**/rest/v1/rpc/product_profit', route => route.fulfill({ json: [{
    item_id: ITEM, name: 'Server product result', currency: 'KHR', qty: 1, net_minor: 5000, known_cost_minor: 3000,
    contribution_minor: 2000, unknown_cost_lines: 0, loss_lines: 0, loss_minor: 0,
  }] }));
  await tab(page, L.navReports);
  await expect(profit(page)).toHaveText('2,000 ៛');
  await expect(page.getByText('Server product result', { exact: true })).toBeVisible();
  await expect(page.getByText('+2,000 ៛', { exact: true }).first()).toBeVisible();
});

test('customization: shop name and receipt appearance are confirmed, saved on the server and persist', async ({ page }) => {
  const { backend } = await shop(page);
  await page.getByRole('button', { name: L.settingsTitle }).first().click();
  await page.getByRole('button').filter({ hasText: 'Pilot test shop' }).first().click();
  await page.getByLabel(L.shopNameLabel).fill('Founder Mart');
  await page.getByRole('button', { name: L.saveChanges, exact: true }).click();
  expect(backend.state.shops[0].name).toBe('Pilot test shop');
  await confirm(page);
  await expect.poll(() => backend.state.shops[0].name).toBe('Founder Mart');
  await page.getByRole('button', { name: L.invoiceTemplateTitle }).click();
  await page.getByLabel(L.invoicePhone).fill('012 345 678');
  await page.getByRole('tab', { name: L.invoiceBlue, exact: true }).click();
  await page.getByRole('button', { name: L.saveInvoiceTemplate, exact: true }).click();
  await expect.poll(() => backend.state.shops[0].invoice_template?.phone).toBe('012 345 678');
  expect(backend.state.shops[0]).toMatchObject({ invoice_template: { accent: 'blue' } });
  await page.reload();   // close and reopen: values come back from the server
  await expect(page.getByText('Founder Mart', { exact: true })).toBeVisible();
});

test('bot main menu buttons open the matching Mini App screens', async ({ page }) => {
  const C2 = connectedText('en');
  const screens: [string, () => Promise<void>][] = [
    ['sell', () => expect(page.getByRole('heading', { name: L.newSale, exact: true })).toBeVisible()],
    ['products', () => expect(page.getByRole('heading', { name: L.productsTitle, exact: true })).toBeVisible()],
    ['settings', () => expect(page.getByRole('heading', { name: L.settingsTitle, exact: true })).toBeVisible()],
    ['telegram', () => expect(page.getByRole('heading', { name: L.telegramTitle, exact: true })).toBeVisible()],
    ['sales', () => expect(page.getByRole('heading', { name: L.salesHistoryTitle, exact: true })).toBeVisible()],
    ['reports', () => expect(page.getByRole('heading', { name: L.reportsTitle, exact: true })).toBeVisible()],
    // Stock "➕ product" button: the product's own screen, where restocking happens.
    [`item:${ITEM}`, () => expect(page.getByRole('heading', { name: C2.restock, exact: true })).toBeVisible()],
  ];
  for (const [go, check] of screens) {
    await shop(page, { go });
    await check();
  }
});
