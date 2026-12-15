import { test, expect, type Page } from '@playwright/test';
import { createBackend, installTelegram } from './mock';
import { connectedText } from '../src/i18n/connected';
import { experience } from '../src/i18n/profitExperience';
import { t } from '../src/i18n/translations';
import { formatBusinessDay } from '../src/i18n/dates';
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
  await expect(page.getByText('Pilot test shop', { exact: true })).toBeVisible();
  return { backend, legacy };
}
async function sale(page: Page, acknowledgement = L.completeSale) {
  await page.getByRole('button', { name: C.sell, exact: true }).click();
  await page.getByText('Pilot item', { exact: true }).click();
  await page.getByRole('button', { name: L.viewCart, exact: true }).click();
  await page.getByRole('button', { name: L.continueToPayment, exact: true }).click();
  await page.getByRole('button', { name: acknowledgement, exact: true }).click();
  await expect(page.getByText(L.saleRecordedTitle, { exact: true })).toBeVisible();
  // add-to-cart taps lightly; a saved sale confirms with a success haptic
  expect(await page.evaluate(() => (window as any).__haptics)).toEqual(expect.arrayContaining(['impact:light', 'notify:success']));
}
const confirm = (page: Page) => page.getByRole('alertdialog').getByRole('button', { name: C.confirm, exact: true }).click();

test('normal merchant journey: loss evidence, approved price, next POS sale, review and digest settings', async ({ page }) => {
  const { backend, legacy } = await shop(page);
  await sale(page, experience('en').sellAnyway);
  await page.getByRole('button', { name: C.home, exact: true }).click();
  await expect(page.getByTestId('profit-KHR')).toHaveText('-500 ៛');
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
  await expect(page.getByText('3,500 ៛', { exact: true }).first()).toBeVisible();
  expect(backend.state.sales[0].lines[0].unit_price_minor).toBe(2500);
  expect(backend.state.sales[1].lines[0].unit_price_minor).toBe(3500);
  await page.getByRole('button', { name: C.home, exact: true }).click();
  await expect(page.getByTestId('profit-KHR')).toHaveText('0 ៛');
  await page.getByRole('button', { name: C.review, exact: true }).click();
  await page.getByLabel(C.confirmReview).check();
  await page.getByRole('button', { name: C.finishReview }).click();
  expect(backend.state.reviews['2026-12-12']).toBeUndefined();
  await confirm(page);
  await expect(page.getByRole('button', { name: C.reviewed, exact: true })).toBeVisible();
  await page.getByRole('button', { name: C.settings, exact: true }).click();
  await page.getByRole('checkbox').uncheck(); await page.getByLabel(C.hour).selectOption('19');
  await page.getByRole('button', { name: C.saveDigest }).click();
  expect(backend.state.shops[0].digest_enabled).not.toBe(false);
  await confirm(page);
  await expect.poll(() => backend.state.shops[0].digest_enabled).toBe(false);
  expect(backend.state.shops[0].report_hour).toBe(19);
  expect(legacy).toEqual([]);
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).not.toContain('mock-token'); expect(stored).not.toContain('kamrai_prototype_v1'); expect(stored).not.toContain('kamrai_onboarding_handoff');
});

test('missing cost stays incomplete until the owner confirms the evidence backfill', async ({ page }) => {
  const { backend } = await shop(page, { cost: null, price: 5000 });
  await sale(page, experience('en').acknowledge);
  await page.getByRole('button', { name: C.home, exact: true }).click();
  await expect(page.getByTestId('profit-KHR')).toHaveText(C.incomplete);
  const action = page.locator('article').filter({ has: page.getByRole('heading', { name: C.missing_cost }) });
  await expect(action.getByText(C.dismiss)).toHaveCount(0);
  await action.getByRole('button', { name: C.inspect }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(C.cost, { exact: true }).fill('3000');
  await expect(dialog.getByText(`${formatBusinessDay('2026-12-12', 'en')} · Pilot item × 1`, { exact: false })).toBeVisible();
  await expect(dialog.getByRole('button', { name: C.backfill })).toBeDisabled();
  await dialog.getByLabel(C.evidenceHint).check();
  await dialog.getByRole('button', { name: C.backfill }).click();
  expect(backend.state.sales[0].lines[0].unit_cost_minor).toBeNull();
  await confirm(page);
  await expect(page.getByTestId('profit-KHR')).toHaveText('2,000 ៛');
  expect(backend.state.sales[0].lines[0].unit_cost_minor).toBe(3000);
});

test('restock preview uses the approved average and requires confirmation', async ({ page }) => {
  const { backend } = await shop(page, { price: 5000, stock: 10, go: `item:${ITEM}` });
  await page.getByLabel(C.quantity, { exact: true }).fill('10');
  await page.getByLabel(`${C.totalCost} (KHR)`, { exact: true }).fill('40000');
  await expect(page.getByTestId('restock-average')).toContainText('3,500 ៛');
  await page.getByRole('button', { name: C.restock, exact: true }).click();
  expect(backend.state.items[0].stock_qty).toBe(10);
  await confirm(page);
  await expect.poll(() => backend.state.items[0].stock_qty).toBe(20);
  await expect(page.getByLabel(`${C.cost} (KHR)`, { exact: true })).toHaveValue('3500');
  expect(backend.state.expenses).toHaveLength(0);
  expect(backend.state.purchases).toHaveLength(1);
});

test('read failures show retry and never fall back to a separate shop', async ({ page }) => {
  const { backend, legacy } = await shop(page);
  backend.state.failNext = { fn: 'home_overview', times: 1 };
  await page.getByRole('button', { name: C.refresh, exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: experience('en').retry, exact: true }).click();
  await expect(page.getByTestId('profit-KHR')).toBeVisible();
  expect(legacy).toEqual([]);
});

test('digest inputs wait for saved preferences so a slow read cannot overwrite an edit', async ({ page }) => {
  const { backend } = await shop(page);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/rpc/shop_bootstrap', async route => { await waiting; await route.fallback(); });
  await page.getByRole('button', { name: C.settings, exact: true }).click();
  try {
    await expect(page.getByRole('checkbox')).toBeDisabled();
    await expect(page.getByLabel(C.hour)).toBeDisabled();
  } finally { release(); }
  await page.getByRole('checkbox').uncheck();
  await page.getByLabel(C.hour).selectOption('19');
  await page.getByRole('button', { name: C.saveDigest }).click();
  await confirm(page);
  await expect.poll(() => backend.state.shops[0].digest_enabled).toBe(false);
  expect(backend.state.shops[0].report_hour).toBe(19);
});

test('invalid launch target falls back to Home; real API date drives review in Khmer at 360px', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await shop(page, { lang: 'km', go: 'item:../other-shop' });
  await expect(page.getByTestId('profit-KHR')).toBeVisible();
  await page.screenshot({ path: info.outputPath('khmer-home.png'), animations: 'disabled' });
  const K = connectedText('km');
  await page.getByRole('button', { name: K.review, exact: true }).click();
  await expect(page.getByLabel(K.review, { exact: true })).toHaveValue('2026-12-12');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('bootstrap failure retries safely and a non-owner never enters the owner POS', async ({ page }) => {
  const { backend, legacy } = await shop(page);
  backend.state.failNext = { fn: 'shop_bootstrap', times: 1 };
  await page.reload();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: C.sell, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: experience('en').retry, exact: true }).click();
  await expect(page.getByTestId('profit-KHR')).toBeVisible();
  backend.state.role = 'staff';
  await page.reload();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: C.sell, exact: true })).toHaveCount(0);
  expect(backend.state.calls).not.toContain('create_sale');
  expect(legacy).toEqual([]);
});

test('reopen restores the authoritative receipt; void requires approval and refreshes profit', async ({ page }) => {
  const { backend } = await shop(page, { price: 5000 });
  await sale(page);
  await page.reload();
  await page.getByRole('button', { name: C.records, exact: true }).click();
  await page.getByRole('button').filter({ hasText: 'Pilot item × 1' }).click();
  await expect(page.getByText(`${C.cost}: 3,000 ៛`, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: C.voidSale, exact: true }).click();
  expect(backend.state.sales[0].status).toBe('completed');
  await confirm(page);
  await expect(page.getByText(`${formatBusinessDay('2026-12-12', 'en')} · ${C.voided}`, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: C.home, exact: true }).click();
  await expect(page.getByTestId('profit-KHR')).toHaveText('0 ៛');
});

test('history keeps every tied-timestamp row across page boundaries', async ({ page }) => {
  const { backend } = await shop(page, { price: 5000 });
  backend.state.sales.push(...Array.from({ length: 51 }, (_, index) => ({
    id: `00000000-0000-4000-9000-${String(index + 1).padStart(12, '0')}`, shop_id: 'test-shop',
    business_date: '2026-12-12', created_at: '2026-12-12T10:00:00Z', total_minor: 5000, discount_minor: 0,
    currency: 'KHR', exchange_rate: 4100, payment_method: 'cash', status: 'completed',
    lines: [{ id: `line-${index}`, item_id: ITEM, name: `Historical item ${index + 1}`, qty: 1, unit_price_minor: 5000,
      unit_cost_minor: 3000, line_cost_minor: 3000, discount_minor: 0, line_net_minor: 5000 }],
  })));
  const cursors: Record<string, unknown>[] = [];
  page.on('request', r => { if (r.url().endsWith('/list_sales')) cursors.push(r.postDataJSON()); });
  await page.reload();
  await page.getByRole('button', { name: C.records, exact: true }).click();
  await expect(page.getByRole('button').filter({ hasText: /Historical item \d+ × 1/ })).toHaveCount(50);
  await page.getByRole('button', { name: C.more, exact: true }).click();
  await expect(page.getByRole('button').filter({ hasText: /Historical item \d+ × 1/ })).toHaveCount(51);
  expect(cursors.find(c => c.p_before)?.p_before_id).toBe('00000000-0000-4000-9000-000000000002');
  await expect(page.getByRole('button', { name: C.more, exact: true })).toHaveCount(0);
});

test('product creation and future cost are explicit; past sale costs remain unchanged', async ({ page }) => {
  const { backend } = await shop(page, { price: 5000 });
  await sale(page);
  await page.getByRole('button', { name: L.navProducts, exact: true }).click();
  await page.getByRole('button', { name: C.create, exact: true }).click();
  await page.getByLabel(C.name, { exact: true }).fill('New rice');
  await page.getByLabel(`${C.price} (KHR)`, { exact: true }).fill('2000');
  await page.getByLabel(`${C.optionalCost} (KHR)`, { exact: true }).fill('0');
  await page.getByLabel(C.opening, { exact: true }).fill('5');
  await page.getByRole('button', { name: C.create, exact: true }).click();
  expect(backend.state.items).toHaveLength(1);
  await confirm(page);
  await expect(page.getByRole('button').filter({ hasText: 'New rice' })).toBeVisible();
  expect(backend.state.items[1]).toMatchObject({ cost_minor: 0, stock_qty: 5 });
  await page.getByRole('button').filter({ hasText: 'Pilot item' }).click();
  await page.getByLabel(`${C.cost} (KHR)`, { exact: true }).fill('3500');
  await page.getByRole('button', { name: C.saveCost, exact: true }).click();
  expect(backend.state.items[0].cost_minor).toBe(3000);
  await confirm(page);
  await expect.poll(() => backend.state.items[0].cost_minor).toBe(3500);
  expect(backend.state.sales[0].lines[0].unit_cost_minor).toBe(3000);
});

test('reports display authoritative product values and clear stale figures on invalid ranges', async ({ page }) => {
  await shop(page, { price: 5000 });
  await sale(page);
  await page.route('**/rest/v1/rpc/product_profit', route => route.fulfill({ json: [{
    item_id: ITEM, name: 'Server product result', qty: 1, net_minor: 5000, cost_minor: 3000,
    contribution_minor: 2000, unknown_cost_lines: 0,
  }] }));
  await page.getByRole('button', { name: L.navReports, exact: true }).click();
  await expect(page.getByTestId('profit-KHR')).toHaveText('2,000 ៛');
  await expect(page.getByText('Server product result × 1', { exact: true })).toBeVisible();
  await expect(page.getByText(`${C.contribution}: 2,000 ៛`, { exact: true })).toBeVisible();
  await page.getByLabel(C.from, { exact: true }).fill('2026-12-13');
  await page.getByRole('button', { name: C.refresh, exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByTestId('profit-KHR')).toHaveCount(0);
});

test('customization: shop name, receipt appearance and product category/photo persist after reopening', async ({ page }) => {
  const { backend } = await shop(page);
  await page.getByRole('button', { name: C.settings, exact: true }).click();
  await page.getByLabel(C.shopName).fill('Founder Mart');
  await page.getByRole('button', { name: C.saveShop, exact: true }).click(); await confirm(page);
  await page.getByRole('button', { name: C.receiptLook, exact: true }).click();
  await page.getByLabel(L.invoicePhone).fill('012 345 678');
  await page.getByRole('tab', { name: L.invoiceBlue, exact: true }).click();
  await page.getByRole('button', { name: L.saveInvoiceTemplate, exact: true }).click();
  await expect(page.getByRole('button', { name: C.receiptLook, exact: true })).toBeVisible();
  expect(backend.state.shops[0]).toMatchObject({ name: 'Founder Mart', invoice_template: { phone: '012 345 678', accent: 'blue' } });

  await page.goto('/?go=' + encodeURIComponent(`item:${ITEM}`));
  await expect(page.getByRole('heading', { name: C.productLook })).toBeVisible();
  await page.getByLabel(C.category).fill('Drinks');
  await page.locator('input[type=file]').setInputFiles({ name: 'p.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64') });
  await page.getByRole('button', { name: C.saveLook, exact: true }).click();
  await expect(page.getByText(C.saved).first()).toBeVisible();
  expect(backend.state.items[0]).toMatchObject({ category: 'Drinks' });
  expect(String(backend.state.items[0].photo_url)).toMatch(/^data:image\/jpeg;base64,/);

  await page.reload();   // close and reopen: values come back from the server
  await expect(page.getByText('Founder Mart', { exact: true })).toBeVisible();
  await expect(page.getByLabel(C.category)).toHaveValue('Drinks');
  await page.goto('/?go=home'); await page.getByRole('button', { name: C.settings, exact: true }).click();
  await page.getByRole('button', { name: C.receiptLook, exact: true }).click();
  await expect(page.getByLabel(L.invoicePhone)).toHaveValue('012 345 678');
});
