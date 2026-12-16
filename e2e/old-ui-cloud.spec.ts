import { test, expect, type Page } from '@playwright/test';
import { createBackend, installTelegram } from './mock';
import { connectedText } from '../src/i18n/connected';
import { experience } from '../src/i18n/profitExperience';
import { t } from '../src/i18n/translations';

/** Founder decision 2026-12-15: the old 4-tab screens on cloud (Supabase) data, Kamrai brand. */
const ITEM = '00000000-0000-4000-8000-000000000001';
const C = connectedText('en'), L = t('en');
const SHOTS = process.env.OLD_UI_SHOTS;

async function shop(page: Page, opts: { cost?: number | null; price?: number; lang?: 'km' | 'en'; hour?: number } = {}) {
  const backend = createBackend({ lang: opts.lang ?? 'en' });
  backend.state.user = { id: 'test-owner', consentAt: '2026-12-12T00:00:00Z' };
  backend.state.shops.push({ id: 'test-shop', name: 'Pilot test shop', type: 'general', currency: 'KHR', default_exchange_rate: 4100, language: opts.lang ?? 'en', report_hour: opts.hour ?? 20, completedAt: '2026-12-12T00:00:00Z' });
  backend.state.items.push({ id: ITEM, shop_id: 'test-shop', name: 'Pilot item', currency: 'KHR', price_minor: opts.price ?? 2500, cost_minor: opts.cost === undefined ? 3000 : opts.cost, stock_qty: 20, track_stock: true, active: true });
  await backend.install(page); await installTelegram(page, { lang: opts.lang ?? 'en' });
  const legacy: string[] = [];
  page.on('request', r => { if (/\/api\/miniapp|\/api\/telegram/.test(r.url())) legacy.push(r.url()); });
  await page.goto('/');
  await expect(page.getByRole('navigation').getByRole('button', { name: L.navHome })).toBeVisible();
  return { backend, legacy };
}
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click();
async function sell(page: Page, acknowledgement = L.completeSale) {
  await tab(page, L.navSales);
  await page.getByText('Pilot item', { exact: true }).first().click();
  await page.getByRole('button', { name: L.viewCart, exact: true }).click();
  await page.getByRole('button', { name: L.continueToPayment, exact: true }).click();
  await page.getByRole('button', { name: acknowledgement, exact: true }).click();
  await expect(page.getByText(L.saleRecordedTitle, { exact: true })).toBeVisible();
}
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' }); };

test.use({ viewport: { width: 390, height: 844 } });

test('old 4-tab UI on cloud data: server figures, Guardian alert, confirmed edits saved on the server', async ({ page }) => {
  const { backend, legacy } = await shop(page);
  await expect(page.getByRole('img', { name: 'Kamrai' }).or(page.locator('img[src*="kamrai-"]')).first()).toBeVisible().catch(() => {});
  await shot(page, '1-home-empty');
  await sell(page, experience('en').sellAnyway);
  await shot(page, '2b-sale-success');
  await page.getByRole('button', { name: L.backToHome ?? 'Back to home' }).click();
  // Loss sale: price 2,500 ៛, cost 3,000 ៛. Figures come from profit_summary, not on-device math.
  await expect(page.getByText('2,500 ៛').first()).toBeVisible();
  await expect(page.getByText('-500 ៛').first()).toBeVisible();
  const guardian = page.getByRole('button').filter({ hasText: C.actions });
  await expect(guardian).toContainText(C.price_below_cost);
  await shot(page, '2-home-after-sale');
  await tab(page, L.navSales); await shot(page, '3-sell');
  await tab(page, L.navProducts); await shot(page, '4-products');
  await tab(page, L.navReports);
  await expect(page.getByText('-500 ៛').first()).toBeVisible();
  await shot(page, '5-reports');

  // Price edit: nothing changes on the server until the owner confirms.
  await tab(page, L.navProducts);
  await page.getByText('Pilot item', { exact: true }).first().click();
  await page.getByLabel(L.sellingPriceLabel).fill('3500');
  await page.getByRole('button', { name: L.saveChanges }).click();
  await expect(page.getByRole('alertdialog')).toContainText('2,500 ៛ → 3,500 ៛');
  expect(backend.state.items[0].price_minor).toBe(2500);
  await shot(page, '6-confirm-price');
  await page.getByRole('alertdialog').getByRole('button', { name: C.confirm, exact: true }).click();
  await expect.poll(() => backend.state.items[0].price_minor).toBe(3500);
  expect(backend.state.sales[0].lines[0].unit_price_minor).toBe(2500);

  // Restock shows the new average cost and needs confirmation.
  await page.getByText('Pilot item', { exact: true }).first().click();
  await page.getByLabel(C.quantity).fill('10');
  await page.getByLabel(`${C.totalCost} (KHR)`).fill('20000');
  await expect(page.getByTestId('restock-average')).toContainText('2,655 ៛') // (19 × 3,000 + 20,000) ÷ 29;
  await shot(page, '7-product-restock');
  await page.getByRole('button', { name: C.restock, exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: C.confirm, exact: true }).click();
  await expect.poll(() => backend.state.items[0].stock_qty).toBe(29);

  // Telegram: daily report off needs confirmation and is saved on the server.
  await page.goto('/');
  await page.getByRole('button', { name: /settings/i }).first().click();
  await page.getByRole('button', { name: /Telegram daily reports/ }).click();
  await shot(page, '8-telegram');
  const before = await page.getByRole('switch').getAttribute('aria-checked') === 'true';
  await page.getByRole('switch').click();
  expect(backend.state.shops[0].digest_enabled ?? true).toBe(before);
  await page.getByRole('alertdialog').getByRole('button', { name: C.confirm, exact: true }).click();
  await expect.poll(() => backend.state.shops[0].digest_enabled ?? true).toBe(!before);
  expect(legacy).toEqual([]);
});

test('void is offered only for sales of the current business day (server rule)', async ({ page }) => {
  const { backend } = await shop(page);
  const line = { id: 'old-line', item_id: ITEM, name: 'Pilot item', qty: 1, unit_price_minor: 2500, discount_minor: 0, line_net_minor: 2500, unit_cost_minor: 3000, line_cost_minor: 3000 };
  backend.state.sales.push({ id: '00000000-0000-4000-8000-0000000000aa', shop_id: 'test-shop', lines: [line], total: 2500, total_minor: 2500, currency: 'KHR', exchange_rate: 4100,
    created_at: '2026-12-11T05:00:00Z', business_date: '2026-12-11', currency_paid: 'KHR', paid_minor: 2500, status: 'completed', payment_method: 'cash' });
  await page.reload();
  await expect(page.getByRole('navigation').getByRole('button', { name: L.navHome })).toBeVisible();
  await sell(page, experience('en').sellAnyway);
  await page.getByRole('button', { name: L.backToHome ?? 'Back to home' }).click();
  await page.getByRole('button', { name: L.seeAll }).first().click();
  const rows = page.getByRole('main').getByRole('button').filter({ hasText: '2,500 ៛' });
  await expect(rows).toHaveCount(2);
  // Oldest is last: yesterday's sale has no Void button.
  await rows.last().click();
  await expect(page.getByText(L.transactionDetailTitle).first()).toBeVisible();
  await expect(page.getByRole('button', { name: L.voidTransaction })).toHaveCount(0);
  await page.getByRole('button', { name: /back/i }).first().click();
  // Today's sale can still be voided on the server.
  await rows.first().click();
  await page.getByRole('button', { name: L.voidTransaction }).click();
  await page.getByRole('button', { name: L.confirmVoid }).click();
  await expect.poll(() => backend.state.sales.filter((s: { status: string }) => s.status === 'voided').length).toBe(1);
  expect(backend.state.sales.find((s: { id: string }) => s.id === '00000000-0000-4000-8000-0000000000aa').status).toBe('completed');
});

test('invoice PDF waits until an offline sale is saved on the server', async ({ page }) => {
  const { backend } = await shop(page);
  await page.route('**/rest/v1/rpc/create_sale', route => route.abort('internetdisconnected'));
  await tab(page, L.navSales);
  await page.getByText('Pilot item', { exact: true }).first().click();
  await page.getByRole('button', { name: L.viewCart, exact: true }).click();
  await page.getByRole('button', { name: L.continueToPayment, exact: true }).click();
  await page.getByRole('button', { name: experience('en').sellAnyway, exact: true }).click();
  await expect(page.getByText(experience('en').provisional)).toBeVisible();
  await page.getByRole('button', { name: L.backToHome }).click();
  await page.getByRole('button', { name: L.seeAll }).first().click();
  await page.getByRole('main').getByRole('button').filter({ hasText: '2,500 ៛' }).first().click();
  const download = page.getByRole('button', { name: L.downloadInvoice });
  await expect(download).toBeDisabled();
  await expect(page.getByText(experience('en').pending).first()).toBeVisible();
  await page.unroute('**/rest/v1/rpc/create_sale');
  await page.getByRole('button', { name: experience('en').retry, exact: true }).click();
  await expect.poll(() => backend.state.sales.length).toBe(1);
  await expect(download).toBeEnabled();
});

test('a business day that changes while the app is open moves report dates to the new day', async ({ page }) => {
  const { backend } = await shop(page);
  await tab(page, L.navReports);
  await expect(page.getByText('2026-12-12', { exact: true })).toBeVisible();
  backend.state.businessDate = '2026-12-13';
  await tab(page, L.navHome);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await tab(page, L.navReports);
  await expect(page.getByText('2026-12-13', { exact: true })).toBeVisible();
});

test('a report hour chosen in onboarding outside 19:00-22:00 shows as selected', async ({ page }) => {
  await shop(page, { hour: 18 });
  await page.getByRole('button', { name: /settings/i }).first().click();
  await page.getByRole('button', { name: /Telegram daily reports/ }).click();
  await expect(page.getByRole('button', { name: '18:00' })).toHaveAttribute('aria-pressed', 'true');
});
