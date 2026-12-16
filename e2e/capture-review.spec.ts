import { test, expect, type Page } from '@playwright/test';
import { createBackend, installTelegram, MAIN } from './mock';
import { captureText } from '../src/i18n/capture';

/** Capture to Entries review screen, opened from the bot's "Review entries" button (?go=capture:<id>). */
const ID = '22222222-2222-4222-8222-222222222222';
const SOUP = '00000000-0000-4000-8000-000000000005';
const C = captureText('en');
const SHOTS = process.env.CAPTURE_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' }); };

// What the bot stores for the sample invoice (samples/capture/01-restaurant-invoice-usd.jpg), as server/capture-normalize.mjs shapes it.
const entry = (o: Record<string, unknown>) => ({ type: 'sale', date: '2016-09-09', currency: 'USD', category: null, needs_review: [], reasons: [],
  written: { date: '09/09/2016', qty: '1', unit_price: null, amount: null }, ...o });
const INVOICE = {
  page: { quality: 'clear', kind: 'receipt', total_minor: 1700, total_currency: 'USD', total_written: '17$', total_check: 'mismatch', skipped: [] },
  entries: [
    entry({ id: 'r1', row: 1, item: 'Fresh sp-R', qty: 1, unit_price_minor: 500, amount_minor: 500, needs_review: ['unit_price'], written: { date: null, qty: '1', unit_price: '5-00', amount: null } }),
    entry({ id: 'r2', row: 2, item: 'Pumpkin soup', qty: 1, unit_price_minor: 800, amount_minor: 800 }),
    entry({ id: 'r3', row: 3, item: 'coca', qty: 2, unit_price_minor: 150, amount_minor: 300, needs_review: ['qty'], written: { date: null, qty: 'Γ', unit_price: '1-50', amount: '3$' } }),
  ],
};

async function open(page: Page, o: { lang?: 'en' | 'km'; capture?: Record<string, unknown>; businessDate?: string } = {}) {
  const lang = o.lang ?? 'en';
  const backend = createBackend({ lang });
  if (o.businessDate) backend.state.businessDate = o.businessDate;
  backend.state.user = { id: 'test-owner', consentAt: '2026-12-12T00:00:00Z' };
  backend.state.shops.push({ id: 'test-shop', name: 'Sovann Restaurant', type: 'restaurant', currency: 'USD', default_exchange_rate: 4100, language: lang, report_hour: 20, completedAt: '2026-12-12T00:00:00Z' });
  backend.state.items.push({ id: SOUP, shop_id: 'test-shop', name: 'Pumpkin soup', currency: 'USD', price_minor: 800, cost_minor: 300, stock_qty: 12, track_stock: true, active: true });
  backend.state.captures.push({ id: ID, shop_id: 'test-shop', status: 'ready', photo_path: `test-shop/${ID}.jpg`, extracted: INVOICE,
    entry_count: 3, review_count: 2, created_at: '2026-12-12T09:00:00Z', ...o.capture });
  await backend.install(page); await installTelegram(page, { lang });
  await page.goto(`/?go=capture:${ID}`);
  return backend;
}
const row = (page: Page, name: string) => page.getByRole('list', { name: C.title }).getByRole('button').filter({ hasText: name });
const sheet = (page: Page) => page.getByRole('dialog');

test.use({ viewport: { width: 390, height: 844 } });

test('owner checks the flagged rows, adds a missing one and saves the page as sales and an expense', async ({ page }) => {
  const backend = await open(page);
  await expect(page.getByRole('heading', { name: C.title })).toBeVisible();
  await expect(page.getByRole('list', { name: C.title }).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByText(C.toCheck(2))).toBeVisible();
  await expect(page.getByText(C.pageTotal('$17.00', '$16.00'))).toBeVisible();
  await expect(page.getByRole('img', { name: C.photo })).toBeVisible();
  // Not ready: the main button names what is left and stays tappable (Telegram may keep a switched-off button blue).
  await expect(page.locator(MAIN)).toHaveText(C.checkFirst(2));
  await expect(page.locator(MAIN)).toBeEnabled();
  await expect(row(page, 'Pumpkin soup')).toContainText(C.linked);
  await shot(page, '1-review');

  // Photo zoom
  await page.getByRole('button', { name: new RegExp(C.zoomIn) }).click();
  await expect(page.getByRole('dialog', { name: C.photo })).toBeVisible();
  await shot(page, '2-photo');
  await page.getByRole('button', { name: C.closePhoto }).click();

  // Row 1: the price was unclear ("5-00"); the page total says 17, so it is 6.00. The main button opens it.
  await page.locator(MAIN).click();
  await expect(sheet(page).getByText(`${C.unsure} · ${C.written('5-00')}`)).toBeVisible();
  await expect(page.locator(MAIN)).toBeHidden();
  await shot(page, '3-edit');
  await sheet(page).getByLabel(C.unitPrice).fill('6');
  await sheet(page).getByLabel(C.name).fill('Fresh spring roll');
  await sheet(page).getByRole('button', { name: C.done }).click();
  await expect(page.getByText(C.toCheck(1))).toBeVisible();
  await expect(page.getByText(C.pageTotal('$17.00', '$16.00'))).toBeHidden();

  // Row 3: quantity looked odd but is right; confirming is enough.
  await row(page, 'coca').click();
  await sheet(page).getByRole('button', { name: C.done }).click();
  await expect(page.getByText(C.allChecked)).toBeVisible();
  await expect(page.locator(MAIN)).toHaveText(C.save(3));

  // A missing expense; first try without an amount.
  await page.getByRole('button', { name: C.addEntry }).click();
  await sheet(page).getByRole('tab', { name: C.expense }).click();
  await sheet(page).getByLabel(C.nameOptional).fill('Ice delivery');
  await sheet(page).getByRole('button', { name: C.done }).click();
  await expect(sheet(page).getByText(C.errors.amount)).toBeVisible();
  await sheet(page).getByLabel(C.amount).fill('2.50');
  await sheet(page).getByLabel(C.category).selectOption('transportation');
  await sheet(page).getByRole('button', { name: C.done }).click();
  await expect(page.locator(MAIN)).toHaveText(C.save(4));
  await expect(page.getByRole('region', { name: C.totals })).toContainText('$17.00');
  await expect(page.getByRole('region', { name: C.totals })).toContainText('$2.50');
  await shot(page, '4-ready');

  await page.locator(MAIN).click();
  await expect(page.getByRole('alertdialog')).toContainText(C.confirmBody(3, 1));
  await shot(page, '5-confirm');
  expect(backend.state.sales).toHaveLength(0);
  await page.getByRole('alertdialog').getByRole('button', { name: C.confirm }).click();
  await expect(page.getByRole('heading', { name: C.doneTitle(4) })).toBeVisible();
  await expect(page.getByText(`${C.sales} · 3`)).toBeVisible();
  await expect(page.getByText('$17.00')).toBeVisible();
  await expect(page.getByText(`${C.expenses} · 1`)).toBeVisible();
  await expect(page.getByText(`${C.doneDates} ${C.doneOtherDays}`)).toBeVisible();
  await expect(page.getByText(C.doneTelegram)).toBeVisible();
  await expect(page.locator(MAIN)).toBeHidden();
  await shot(page, '7-saved');
  expect(backend.state.calls.filter(c => c === 'capture_notice')).toHaveLength(1);

  const sales = backend.state.sales;
  expect(sales.map(s => [s.business_date, s.note, s.payment_method, s.lines[0].name, s.lines[0].qty, s.lines[0].unit_price_minor, s.lines[0].item_id])).toEqual([
    ['2016-09-09', 'Notebook import', 'cash', 'Fresh spring roll', 1, 600, null],
    ['2016-09-09', 'Notebook import', 'cash', 'Pumpkin soup', 1, 800, SOUP],
    ['2016-09-09', 'Notebook import', 'cash', 'coca', 2, 150, null],
  ]);
  expect(backend.state.expenses.map(e => [e.amount_minor, e.currency, e.category, e.expense_date, e.note])).toEqual([[250, 'USD', 'transportation', '2016-09-09', 'Notebook import: Ice delivery']]);
  expect(backend.state.items.find(i => i.id === SOUP)!.stock_qty).toBe(12);
  expect(backend.state.captures[0].status).toBe('completed');

  await page.getByRole('button', { name: C.home }).click();
  await expect(page.getByRole('navigation')).toBeVisible();
});

test('deleting a row, discarding the page, and pages that are not ready', async ({ page }) => {
  const backend = await open(page);
  await row(page, 'coca').click();
  await sheet(page).getByRole('button', { name: C.remove }).click();
  await expect(page.getByRole('list', { name: C.title }).getByRole('listitem')).toHaveCount(2);
  await expect(page.locator(MAIN)).toHaveText(C.checkFirst(1));   // the other flagged row is still unchecked
  await page.getByRole('button', { name: C.discard }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: C.discardConfirm }).click();
  await expect.poll(() => backend.state.captures[0].status).toBe('cancelled');
  expect(backend.state.sales).toHaveLength(0);

  for (const [capture, text] of [
    [{ status: 'processing', extracted: null }, C.states.processing],
    [{ status: 'completed', result: { saved: 3, sales: 2, expenses: 1, totals: { USD: { sales_minor: 1400, expenses_minor: 250 } } } }, C.doneTitle(3)],
    [{ shop_id: 'other-shop' }, C.states.missing],
  ] as const) {
    const p = await page.context().newPage();
    await open(p, { capture });
    await expect(p.getByText(text)).toBeVisible();
    await expect(p.locator(MAIN)).toBeHidden();
    await p.close();
  }
});

test('save problems: connection drops, a product removed meanwhile, a page saved elsewhere', async ({ page }) => {
  // All rows already confirmed, so Save is ready at once.
  const backend = await open(page, { capture: { extracted: { ...INVOICE, entries: INVOICE.entries.map(e => ({ ...e, needs_review: [] })) } } });
  await expect(page.locator(MAIN)).toBeEnabled();
  const confirmSave = async () => {
    await page.locator(MAIN).click();
    await page.getByRole('alertdialog').getByRole('button', { name: C.confirm }).click();
  };
  // 1) The connection drops during save: nothing saved, entries stay, Save works again afterwards.
  await page.route('**/rest/v1/rpc/capture_save', route => route.abort('internetdisconnected'));
  await confirmSave();
  await expect(page.getByRole('alert')).toHaveText(C.saveFailed);
  await expect(page.getByRole('list', { name: C.title }).getByRole('listitem')).toHaveCount(3);
  await page.unroute('**/rest/v1/rpc/capture_save');
  expect(backend.state.sales).toHaveLength(0);

  // 2) The linked product was archived while the page was open: that row is unlinked and marked to check.
  backend.state.items.find(i => i.id === SOUP)!.active = false;
  await confirmSave();
  await expect(page.getByRole('alert')).toHaveText(C.productGone(2));
  await expect(row(page, 'Pumpkin soup')).not.toContainText(C.linked);
  await expect(row(page, 'Pumpkin soup')).toContainText(C.check);
  await expect(page.locator(MAIN)).toHaveText(C.checkFirst(1));
  expect(backend.state.sales).toHaveLength(0);
  await page.locator(MAIN).click();
  await expect(sheet(page).getByLabel(C.name)).toHaveValue('Pumpkin soup');
  await sheet(page).getByRole('button', { name: C.done }).click();
  await expect(page.locator(MAIN)).toBeEnabled();

  // 3) Meanwhile the page was saved from another window: show it as saved, add nothing.
  Object.assign(backend.state.captures[0], { status: 'completed', result: { saved: 3, sales: 3, expenses: 0, totals: { USD: { sales_minor: 1600, expenses_minor: 0 } } } });
  await confirmSave();
  await expect(page.getByRole('heading', { name: C.doneTitle(3) })).toBeVisible();
  expect(backend.state.sales).toHaveLength(0);
});

test('discarding a page that was saved elsewhere shows it as saved', async ({ page }) => {
  const backend = await open(page);
  await expect(row(page, 'coca')).toBeVisible();
  Object.assign(backend.state.captures[0], { status: 'completed', result: { saved: 3, sales: 3, expenses: 0, totals: { USD: { sales_minor: 1700, expenses_minor: 0 } } } });
  await page.getByRole('button', { name: C.discard }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: C.discardConfirm }).click();
  await expect(page.getByRole('heading', { name: C.doneTitle(3) })).toBeVisible();
  expect(backend.state.captures[0].status).toBe('completed');
});

test('Khmer shop sees the screen in Khmer; a non-owner cannot save', async ({ page }) => {
  const K = captureText('km');
  const backend = await open(page, { lang: 'km', capture: { extracted: { ...INVOICE, entries: INVOICE.entries.map(e => ({ ...e, needs_review: [] })) } } });
  await expect(page.getByRole('heading', { name: K.title })).toBeVisible();
  backend.state.role = 'staff';   // ownership changed after the app opened: the server refuses the save
  await expect(page.locator(MAIN)).toHaveText(K.save(3));
  await shot(page, '6-khmer');
  await page.locator(MAIN).click();
  await page.getByRole('alertdialog').getByRole('button', { name: K.confirm }).click();
  await expect(page.getByText(K.ownerOnly)).toBeVisible();
});

test('entries dated today show on Home after saving', async ({ page }) => {
  // Home's own lists use the phone's date, so "today" here is the real date in Phnom Penh.
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(new Date());
  const today = { ...INVOICE, page: { ...INVOICE.page, total_minor: null, total_currency: null },
    entries: [entry({ id: 't1', row: 1, item: 'Pumpkin soup', qty: 2, unit_price_minor: 800, amount_minor: 1600, date }),
      entry({ id: 't2', row: 2, type: 'expense', item: 'Ice', qty: null, unit_price_minor: null, amount_minor: 10000, currency: 'KHR', date, category: 'other' })] };
  const backend = await open(page, { capture: { extracted: today }, businessDate: date });
  // Written in riel, but this shop records in dollars: the owner converts it before saving.
  await expect(page.getByText(C.toFix(1))).toBeVisible();
  await expect(page.locator(MAIN)).toHaveText(C.checkFirst(1));
  await page.locator(MAIN).click();
  await expect(sheet(page).getByText(C.wrongCurrency('USD'))).toBeVisible();
  await sheet(page).getByRole('tab', { name: 'USD $' }).click();
  await sheet(page).getByLabel(C.amount).fill('2.50');
  await sheet(page).getByRole('button', { name: C.done }).click();
  await expect(page.locator(MAIN)).toBeEnabled();
  await page.locator(MAIN).click();
  await page.getByRole('alertdialog').getByRole('button', { name: C.confirm }).click();
  await expect(page.getByRole('heading', { name: C.doneTitle(2) })).toBeVisible();
  await expect(page.getByText(C.doneOtherDays)).toBeHidden();
  await page.getByRole('button', { name: C.home }).click();
  // $16.00 sales, less the soup's known cost (2 × $3.00) and the $2.50 expense
  await expect(page.getByTestId('profit-figure')).toHaveText('$7.50');
  await expect(page.getByText('$16.00').first()).toBeVisible();
  // Recent sales (total, payment, item count): the app's own list is reloaded after saving.
  const recent = page.getByRole('button').filter({ hasText: '$16.00' }).filter({ hasText: 'Cash' });
  await recent.scrollIntoViewIfNeeded();
  await expect(recent).toBeVisible();
  await shot(page, '8-home');
  expect(backend.state.sales[0].lines[0].unit_cost_minor).toBe(300);
});
