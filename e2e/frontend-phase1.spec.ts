import { test, expect, type Page } from '@playwright/test';
import { installRepositoryBackend, installTelegram } from './mock';
import { t } from '../src/i18n/translations';
import { experience } from '../src/i18n/profitExperience';

async function setup(page: Page, lang: 'en' | 'km' = 'en', currency: 'KHR' | 'USD' = 'KHR') {
  const backend = await installRepositoryBackend(page, currency);
  await installTelegram(page, { lang });
  const unexpected: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) unexpected.push(request.url()); });
  await page.goto(`/e2e/fixtures/repository.html?lang=${lang}&currency=${currency}`);
  await expect(page.getByText('Test water', { exact: true })).toBeVisible();
  return { backend, unexpected };
}
async function review(page: Page, lang: 'en' | 'km' = 'en', item = 'Test water') {
  await page.getByText(item, { exact: true }).click();
  await page.getByRole('button', { name: t(lang).viewCart }).click();
}
async function pay(page: Page, lang: 'en' | 'km' = 'en') {
  await page.getByRole('button', { name: t(lang).continueToPayment }).click();
}
async function expenses(page: Page) {
  await page.getByRole('button', { name: t('en').navHome, exact: true }).click();
  await page.getByRole('button', { name: experience('en').expenses, exact: true }).click();
}

test('discounted checkout shows 500 riel loss; only explicit Sell anyway records a sale', async ({ page }) => {
  const { backend, unexpected } = await setup(page);
  await review(page);
  await page.getByRole('button', { name: t('en').addDiscount }).click();
  await page.locator('input[type=number]').fill('2500');
  await pay(page);
  const warning = page.getByRole('region', { name: experience('en').guardian });
  await expect(warning).toContainText('500 ៛');
  await page.screenshot({ path: '/private/tmp/kamrai-checkout-guardian.png', animations: 'disabled' });
  expect(backend.sales).toHaveLength(0);
  await page.getByRole('button', { name: experience('en').sellAnyway, exact: true }).dblclick();
  await expect(page.getByText(t('en').saleRecordedTitle)).toBeVisible();
  expect(backend.sales).toHaveLength(1);
  expect(backend.calls.filter(c => c.fn === 'create_sale')[0].args).toMatchObject({ p_discount_minor: 2500, p_lines: [{ unit_price_minor: 5000, qty: 1 }] });
  expect(unexpected).toEqual([]);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys).not.toContain('kamrai_prototype_v1');
  expect(keys.some(k => k.startsWith('kamrai_pending'))).toBe(false);
  await expect(page.locator('body')).not.toHaveText(/5000\.00/);
});

test('unknown cost has its own acknowledgement and edit preserves the cart', async ({ page }) => {
  const { backend } = await setup(page);
  await review(page, 'en', 'Test unknown-cost item'); await pay(page);
  await expect(page.getByText(experience('en').unknown)).toBeVisible();
  await page.getByRole('button', { name: experience('en').edit, exact: true }).click();
  await expect(page.getByText('Test unknown-cost item', { exact: true })).toBeVisible();
  expect(backend.sales).toHaveLength(0);
  await pay(page);
  await page.getByRole('button', { name: experience('en').acknowledge, exact: true }).click();
  await expect(page.getByText(t('en').saleRecordedTitle)).toBeVisible();
  expect(backend.sales).toHaveLength(1);
});

test('server rejection keeps the cart and a useful error instead of showing a receipt', async ({ page }) => {
  const { backend } = await setup(page);
  backend.rejectSale = true;
  await review(page); await pay(page);
  await page.getByRole('button', { name: t('en').completeSale, exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(experience('en').missingItem);
  await expect(page.getByText(t('en').paymentTitle, { exact: true })).toBeVisible();
  expect(backend.sales).toHaveLength(0);
  backend.rejectSale = false;
  await page.getByRole('button', { name: t('en').completeSale, exact: true }).click();
  await expect(page.getByText(t('en').saleRecordedTitle)).toBeVisible();
  const attempts = backend.calls.filter(c => c.fn === 'create_sale');
  expect(attempts[0].args.p_id).toBe(attempts[1].args.p_id);
  expect(backend.sales).toHaveLength(1);
});

test('offline save is provisional; reconnect retries the same sale once', async ({ page }) => {
  const { backend } = await setup(page);
  await review(page); await pay(page);
  await page.route('**/rest/v1/rpc/create_sale', route => route.abort('internetdisconnected'));
  await page.getByRole('button', { name: t('en').completeSale, exact: true }).click();
  await expect(page.getByText(experience('en').provisional)).toBeVisible();
  expect(backend.sales).toHaveLength(0);
  await page.unroute('**/rest/v1/rpc/create_sale');
  await page.getByRole('button', { name: experience('en').retry, exact: true }).click();
  await expect.poll(() => backend.sales.length).toBe(1);
  await expect(page.getByText(experience('en').saved, { exact: true })).toBeVisible();
});

test('expense writes a single riel, explains withdrawals and confirms a void', async ({ page }) => {
  const { backend } = await setup(page);
  await expenses(page);
  await page.getByLabel(t('en').expenseAmountLabel).fill('1');
  await page.getByRole('button', { name: experience('en').withdrawal, exact: true }).click();
  await expect(page.getByText(experience('en').withdrawalNote)).toBeVisible();
  await page.getByRole('button', { name: t('en').saveExpense, exact: true }).click();
  await expect.poll(() => backend.expenses.length).toBe(1);
  expect(backend.expenses[0]).toMatchObject({ amount_minor: 1, currency: 'KHR', category: 'owner_withdrawal' });
  await page.getByRole('button', { name: experience('en').expenses, exact: true }).click();
  await page.getByRole('button', { name: t('en').expenseHistoryTitle, exact: true }).click();
  await page.getByRole('button', { name: /Void expense ·/ }).click();
  expect(backend.expenses[0].voided_at).toBeNull();
  await page.getByRole('button', { name: experience('en').voidExpense, exact: true }).click();
  await expect.poll(() => backend.expenses[0].voided_at).not.toBeNull();
});

test('USD cents and Khmer warnings render on a small Android-sized viewport without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await setup(page, 'km', 'USD');
  await review(page, 'km', 'Test unknown-cost item'); await pay(page, 'km');
  await expect(page.getByText(experience('km').unknown)).toBeVisible();
  await expect(page.getByRole('button', { name: experience('km').acknowledge, exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.getByRole('button', { name: t('km').khqr, exact: false }).first().click();
  await expect(page.getByRole('button', { name: experience('km').acknowledge, exact: true })).toBeDisabled();
});

test('stock shortage prevents checkout until an online count correction is explicitly confirmed', async ({ page }) => {
  const { backend } = await setup(page);
  await page.getByText('Test water', { exact: true }).click();
  for (let n = 1; n < 11; n++) await page.getByRole('button', { name: 'Increase', exact: true }).click();
  await page.getByRole('button', { name: t('en').viewCart }).click(); await pay(page);
  await expect(page.getByRole('button', { name: t('en').completeSale, exact: true })).toBeDisabled();
  await page.getByLabel(`${experience('en').counted} · Test water`).fill('12');
  await page.getByRole('button', { name: experience('en').correct, exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: experience('en').correct });
  await expect(dialog).toBeVisible();
  expect(backend.calls.filter(c => c.fn === 'adjust_stock')).toHaveLength(0);
  await dialog.getByRole('button', { name: experience('en').correct, exact: true }).click();
  await expect(page.getByRole('button', { name: t('en').completeSale, exact: true })).toBeEnabled();
  expect(backend.items[0].stock_qty).toBe(12);
});

test('rejected expense retains fields and date errors, then accepts a corrected submission', async ({ page }) => {
  const { backend } = await setup(page);
  await expenses(page);
  await page.getByLabel(t('en').expenseAmountLabel).fill('150');
  await page.getByLabel(t('en').expenseDateLabel).fill('2099-01-01');
  backend.rejectExpense = true;
  await page.getByRole('button', { name: t('en').saveExpense, exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(experience('en').futureDate);
  await expect(page.getByLabel(t('en').expenseAmountLabel)).toHaveValue('150');
  await page.getByLabel(t('en').expenseDateLabel).fill('2026-12-12');
  backend.rejectExpense = false;
  await page.getByRole('button', { name: t('en').saveExpense, exact: true }).click();
  await expect.poll(() => backend.expenses.length).toBe(1);
  expect(backend.expenses[0].expense_date).toBe('2026-12-12');
});

test('a rejected draft can be reviewed and retried without leaving a duplicate cart', async ({ page }) => {
  const { backend } = await setup(page);
  backend.rejectSale = true;
  await review(page); await pay(page);
  await page.getByRole('button', { name: t('en').completeSale, exact: true }).click();
  await page.getByRole('button', { name: experience('en').reviewFailed, exact: true }).click();
  backend.rejectSale = false;
  await page.getByRole('button', { name: experience('en').retryDraft, exact: true }).click();
  await expect.poll(() => backend.sales.length).toBe(1);
  await expect(page.getByText('Test water', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: t('en').viewCart })).toHaveCount(0);
  expect(backend.sales).toHaveLength(1);
});
