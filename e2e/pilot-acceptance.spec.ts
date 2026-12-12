import { test, expect } from '@playwright/test';
import { createBackend, installRepositoryBackend, installTelegram } from './mock';
import { t } from '../src/i18n/translations';
import { experience } from '../src/i18n/profitExperience';

test('pilot entry restores the completed Postgres shop without a second legacy login', async ({ page }, info) => {
  test.fail(true, 'B1: App still mounts MiniAppGate and does not wire the approved Postgres bootstrap.');
  const backend = createBackend({ lang: 'en' });
  backend.state.user = { id: 'test-owner', consentAt: '2026-12-12T00:00:00Z' };
  backend.state.shops.push({ id: 'test-shop', name: 'Pilot acceptance shop', type: 'general', currency: 'KHR', language: 'en', report_hour: 20, completedAt: '2026-12-12T00:00:00Z' });
  await backend.install(page);
  await installTelegram(page, { lang: 'en' });
  // Contract fixture only. The test drives the normal / entry, not the injected repository fixture.
  await page.route('**/rest/v1/rpc/shop_bootstrap', route => route.fulfill({ json: {
    user_id: 'test-owner', shop_id: 'test-shop', name: 'Pilot acceptance shop', shop_type: 'general', base_currency: 'KHR',
    default_exchange_rate: 4100, language: 'en', role: 'owner', report_hour: 20, digest_enabled: true,
    onboarding_completed: true, plan: 'plus', plan_expires_at: '2027-01-12T00:00:00Z', business_date: '2026-12-12',
  } }));
  const requests: string[] = [];
  page.on('request', req => { if (/\/api\/|\/rest\/|\/functions\//.test(req.url())) requests.push(new URL(req.url()).pathname); });
  try {
    await page.goto('/?go=review');
    await expect.poll(() => requests.some(path => path.endsWith('/shop_bootstrap') || path.endsWith('/api/miniapp/login')), { timeout: 5000 }).toBe(true);
    expect(requests.some(path => path.endsWith('/api/miniapp/login')), 'approved Postgres path must not authenticate into the separate legacy store').toBe(false);
    await expect.poll(() => requests.some(path => path.endsWith('/shop_bootstrap'))).toBe(true);
    await expect(page.getByText('Pilot acceptance shop', { exact: true })).toBeVisible();
  } finally {
    await info.attach('pilot-entry-requests', { body: JSON.stringify(requests, null, 2), contentType: 'application/json' });
  }
});

test('hosted app outside Telegram requests a Telegram launch and creates no shop', async ({ page }) => {
  const backend = createBackend({ lang: 'en' });
  await backend.install(page);
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'application/javascript' }));
  await page.route('**/api/miniapp/config', route => route.fulfill({ json: { enabled: true, botUsername: 'kamrai_test_bot' } }));
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'បើក Telegram' })).toBeVisible();
  expect(backend.state.shops).toHaveLength(0);
  expect(backend.state.calls).not.toContain('create_shop');
});

test('checkout shows a disabled saving state until the server responds', async ({ page }) => {
  const backend = await installRepositoryBackend(page);
  await installTelegram(page, { lang: 'en' });
  const labels = t('en');
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/rpc/create_sale', async route => { await pending; await route.fallback(); });
  await page.goto('/e2e/fixtures/repository.html?lang=en&currency=KHR');
  await page.getByText('Test water', { exact: true }).click();
  await page.getByRole('button', { name: labels.viewCart, exact: true }).click();
  await page.getByRole('button', { name: labels.continueToPayment }).click();
  await page.getByRole('button', { name: labels.completeSale, exact: true }).click();
  try {
    await expect(page.getByRole('button', { name: experience('en').saving, exact: true })).toBeDisabled();
    await expect(page.getByText(labels.saleRecordedTitle)).toHaveCount(0);
    expect(backend.sales).toHaveLength(0);
  } finally { release(); }
  await expect(page.getByText(labels.saleRecordedTitle)).toBeVisible();
  expect(backend.sales).toHaveLength(1);
});
