import { test, expect, type Page } from '@playwright/test';
import { t } from '../src/i18n/translations';
import { experience } from '../src/i18n/profitExperience';
const labels = t('en');
async function setup(page: Page) {
  await page.route('https://telegram.org/**', route => route.fulfill({ status: 200, body: '' }));
  await page.route('**/api/miniapp/config', route => route.fulfill({ json: { enabled: false } }));
  await page.route('**/api/telegram/**', route => route.fulfill({ json: { configured: false, ready: false, connected: false } }));
  await page.addInitScript(() => localStorage.setItem('kamrai_prototype_v1', JSON.stringify({
    shop: { name: 'Local regression test', businessType: 'grocery', currency: 'USD', exchangeRate: 4000, language: 'en', onboardingComplete: true },
    products: [{ id: 'test-local-item', name: 'Local test water', price: 1.25, cost: 0.75, stock: 10, visual: 'water', category: 'Drinks', verified: true, createdAt: new Date().toISOString() }],
    sales: [], expenses: [], telegram: { connected: false, accountName: '', dailyReportEnabled: false, deliveryTime: '20:00', reportLanguage: 'en' },
  })));
  await page.goto('/');
  await page.getByRole('button', { name: labels.navSales, exact: true }).click();
  await page.getByText('Local test water', { exact: true }).click();
  await page.getByRole('button', { name: labels.viewCart, exact: true }).click();
}
test('existing local POS records one cash sale and retains its total after async save', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: labels.continueToPayment }).click();
  await page.getByRole('button', { name: labels.completeSale, exact: true }).click();
  await expect(page.getByText(labels.saleRecordedTitle)).toBeVisible();
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('kamrai_prototype_v1')!));
  expect(state.sales).toHaveLength(1);
  expect(state.sales[0]).toMatchObject({ total: 1.25, paymentMethod: 'cash' });
});
test('existing KHQR checkout requires merchant confirmation after a below-cost warning', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: labels.addDiscount }).click();
  await page.getByLabel(labels.discount, { exact: true }).fill('0.75');
  await page.getByRole('button', { name: labels.continueToPayment }).click();
  await expect(page.getByRole('region', { name: experience('en').guardian })).toContainText('$0.25');
  await page.getByRole('button', { name: new RegExp(labels.khqr) }).first().click();
  const complete = page.getByRole('button', { name: experience('en').sellAnyway, exact: true });
  await expect(complete).toBeDisabled();
  await page.getByRole('button', { name: labels.confirmKhqrLabel }).click();
  await complete.click();
  await expect(page.getByText(labels.saleRecordedTitle)).toBeVisible();
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('kamrai_prototype_v1')!));
  expect(state.sales[0]).toMatchObject({ total: 0.5, paymentMethod: 'khqr', khqrConfirmed: true });
});
