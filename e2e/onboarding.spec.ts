import { test, expect, type Page } from '@playwright/test';
import { createBackend, installTelegram, MAIN, BACK } from './mock';
import { fillText, onboardingText } from '../src/onboarding/translations';
import templates from '../src/onboarding/templates.json' with { type: 'json' };

const drinks = (templates as any).drinks_food as { en: string; km: string; price: { USD: number } }[];

async function setup(page: Page, lang: 'km' | 'en', extra: { invite?: { token: string; shopName: string }; startParam?: string } = {}) {
  const backend = createBackend({ lang, invite: extra.invite });
  await backend.install(page);
  await installTelegram(page, { lang, startParam: extra.startParam });
  return backend;
}
const main = (page: Page) => page.locator(MAIN);
const tap = async (page: Page, text: string) => { await expect(main(page)).toHaveText(text); await expect(main(page)).toBeEnabled(); await main(page).click(); };
const stepLabel = (lang: 'km' | 'en', current: number, total = 7) => fillText(onboardingText[lang].stepOf, { current, total });

/** No clipped or overflowing text, big enough tap targets, Khmer font loaded. */
async function checkLayout(page: Page, label: string) {
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    const vw = window.innerWidth;
    if (document.documentElement.scrollWidth > vw + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
    document.querySelectorAll<HTMLElement>('h1,h2,p,li,label,legend,span,button:not([id^="tg-"]),input,select').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const txt = (el.textContent || (el as HTMLInputElement).value || '').trim().slice(0, 24);
      if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLSelectElement)) {
        if (el.scrollHeight > el.clientHeight + 2) out.push(`clipped vertically: "${txt}" (${el.scrollHeight} > ${el.clientHeight})`);
        if (el.scrollWidth > el.clientWidth + 2) out.push(`clipped horizontally: "${txt}"`);
      }
      if (r.right > vw + 1 || r.left < -1) out.push(`outside the screen: "${txt}"`);
      if (['BUTTON', 'INPUT', 'SELECT'].includes(el.tagName) && r.height < 44) out.push(`tap target ${Math.round(r.height)}px: "${txt}"`);
    });
    return out;
  });
  expect(problems, `layout problems on ${label}`).toEqual([]);
  const fontOk = await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check("16px 'Kamrai Document'", 'ក'); });
  expect(fontOk, `Khmer font loaded on ${label}`).toBe(true);
}

for (const lang of ['en', 'km'] as const) {
  test(`full onboarding flow in ${lang === 'en' ? 'English' : 'Khmer'}`, async ({ page }) => {
    const T = onboardingText[lang];
    const b = await setup(page, lang);
    await page.goto('/?go=home');   // the bot menu's "Open Kamrai" button opens this link

    // 1 welcome
    await expect(page.getByRole('heading', { name: T.welcomeTitle })).toBeVisible();
    await expect(page.getByText(stepLabel(lang, 1), { exact: true })).toBeVisible();
    await checkLayout(page, 'welcome');
    expect(await page.evaluate(() => [(window as any).__ready > 0, (window as any).__expand > 0]), 'ready() and expand() during onboarding').toEqual([true, true]);
    await tap(page, T.start);

    // 2 consent: nothing exists before Agree
    await expect(page.getByRole('heading', { name: T.consentTitle })).toBeVisible();
    await expect(page.getByText(T.consentNoAudio)).toBeVisible();
    expect(b.state.user, 'no account before Agree').toBeNull();
    expect(b.state.shops).toHaveLength(0);
    await checkLayout(page, 'consent');
    await tap(page, T.agree);
    await expect(page.getByRole('heading', { name: T.shopTitle })).toBeVisible();
    expect(b.state.user).not.toBeNull();
    await expect(page.locator(BACK), 'no way back to the consent screen').toBeHidden();

    // 3 shop basics
    await expect(page.getByText(stepLabel(lang, 3), { exact: true })).toBeVisible();
    await expect(main(page)).toBeDisabled();
    await page.getByLabel(T.shopNameLabel).fill('Dara Mart');
    await expect(main(page)).toBeDisabled();
    // a disabled MainButton is greyed out (some Telegram apps would keep it blue and ignore the tap)
    await expect(main(page)).toHaveAttribute('data-color', '#E2E8F0');
    await page.getByRole('radio', { name: T.typeDrinksFood }).click();
    await expect(main(page)).toHaveAttribute('data-color', '#3B7CB9');
    await checkLayout(page, 'shop');
    await tap(page, T.next);

    // 4 items: template loaded, edit a price, delete one, still >= 3
    await expect(page.getByRole('heading', { name: T.itemsTitle })).toBeVisible();
    await expect(page.getByText(stepLabel(lang, 4), { exact: true })).toBeVisible();
    const names = page.getByLabel(new RegExp(`^${T.itemName} \\d+$`));
    await expect(names).toHaveCount(8);
    await expect(names.first()).toHaveValue(drinks[0][lang]);
    await page.getByLabel(`${T.itemPrice} 1`, { exact: true }).fill('3');
    await page.getByLabel(`${T.deleteItem} 8`, { exact: true }).click();
    await expect(names).toHaveCount(7);
    await checkLayout(page, 'items');
    // the item name gets the room in its row; the price box stays narrow (both at 390px and at 360px)
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      const nameBox = (await page.getByLabel(`${T.itemName} 1`, { exact: true }).boundingBox())!;
      const priceBox = (await page.getByLabel(`${T.itemPrice} 1`, { exact: true }).boundingBox())!;
      expect(nameBox.width, `item name width at ${width}px`).toBeGreaterThan(150);
      expect(priceBox.width, `item price width at ${width}px`).toBeLessThanOrEqual(96);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await tap(page, T.next);

    // 5 practice sale
    await expect(page.getByRole('heading', { name: T.practiceTitle })).toBeVisible();
    await expect(page.getByText(T.practiceHint)).toBeVisible();
    await page.getByRole('button', { name: new RegExp(drinks[0][lang].replace(/[()]/g, '\\$&')) }).first().click();
    await page.getByRole('button', { name: new RegExp(drinks[1][lang].replace(/[()]/g, '\\$&')) }).first().click();
    await expect(page.getByTestId('practice-cart-total')).toHaveText('$5.00');   // 3.00 (edited) + 2.00
    await checkLayout(page, 'practice');
    await tap(page, T.practicePay);
    await expect(page.getByRole('heading', { name: T.practiceDoneTitle })).toBeVisible();
    await expect(page.getByTestId('practice-total')).toHaveText('$5.00');
    expect(b.state.sales).toHaveLength(1);
    expect(b.state.sales[0]).toMatchObject({ note: 'practice', payment: 'other', total: 500 });
    await tap(page, T.next);
    await expect.poll(() => b.state.sales[0].status).toBe('voided');

    // 6 report preview and hour
    await expect(page.getByRole('heading', { name: T.reportTitle })).toBeVisible();
    await expect(page.getByTestId('report-sales')).toHaveText('$5.00');
    await page.locator('select').selectOption('20');
    await checkLayout(page, 'report');
    await tap(page, T.next);

    // 7 done: trial started. Owner-only pilot: staff cannot open the shop yet, so no invite is offered.
    await expect(page.getByRole('heading', { name: T.doneTitle })).toBeVisible();
    await expect(page.getByText(T.doneBody)).toBeVisible();
    await expect(page.getByRole('button', { name: T.inviteStaff })).toHaveCount(0);
    await checkLayout(page, 'done');
    await tap(page, T.openSell);

    // the Mini App opens on the Sell screen with the new items
    await expect(page.getByPlaceholder(lang === 'km' ? 'ស្វែងរកទំនិញ...' : 'Search products...'), '"Start selling" opens Sell').toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(drinks[1][lang]).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('$3.00').first()).toBeVisible();

    // what the backend now holds
    expect(b.state.shops).toHaveLength(1);
    expect(b.state.shops[0]).toMatchObject({ name: 'Dara Mart', type: 'drinks_food', currency: 'USD', plan: 'plus', report_hour: 20 });
    expect(b.state.items.filter((i) => i.active)).toHaveLength(7);
    expect(b.state.items.find((i) => i.name === drinks[0][lang])!.price_minor).toBe(300);
    const names2 = b.state.events.map((e) => e.name);
    for (const n of ['onboarding_started', 'consented', 'shop_created', 'items_added', 'practice_sale_done', 'report_hour_set', 'onboarding_completed']) {
      expect(names2, `event ${n}`).toContain(n);
    }
    const shown = b.state.events.filter((e) => e.name === 'screen_shown').map((e) => e.props.step);
    expect(shown).toEqual(expect.arrayContaining(['welcome', 'consent', 'shop', 'items', 'practice', 'report', 'done']));
    expect(b.state.events.find((e) => e.name === 'items_added')!.props).toEqual({ count: 7 });
    for (const e of b.state.events) expect(Object.keys(e.props).every((k) => ['count', 'seconds_total', 'step', 'message', 'language', 'shop_type', 'currency', 'hour', 'flow'].includes(k))).toBe(true);
    expect(JSON.stringify(b.state.events)).not.toContain('Dara');
  });
}

test('closing at step 4 and reopening returns to step 4 with the typed items', async ({ page }) => {
  const T = onboardingText.en;
  const b = await setup(page, 'en');
  await page.goto('/');
  await tap(page, T.start); await tap(page, T.agree);
  await page.getByLabel(T.shopNameLabel).fill('Sokha Mart');
  await page.getByRole('radio', { name: T.typeGeneral }).click();
  await tap(page, T.next);
  await expect(page.getByText(stepLabel('en', 4), { exact: true })).toBeVisible();
  await page.getByLabel(`${T.itemName} 1`, { exact: true }).fill('My special item');
  await expect.poll(() => (b.state.progress?.data.rows as any[])?.[0]?.name, { timeout: 8000 }).toBe('My special item');   // saved a moment after typing

  // close and reopen (same device)
  await page.reload();
  await expect(page.getByText(stepLabel('en', 4), { exact: true })).toBeVisible();
  await expect(page.getByLabel(`${T.itemName} 1`, { exact: true })).toHaveValue('My special item');

  // reopen on another phone: nothing local, everything from the server
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByText(stepLabel('en', 4), { exact: true })).toBeVisible();
  await expect(page.getByLabel(`${T.itemName} 1`, { exact: true })).toHaveValue('My special item');
  expect(b.state.shops).toHaveLength(1);

  // back goes to shop basics (not to consent) and the name is still there
  await page.locator(BACK).click();
  await expect(page.getByRole('heading', { name: T.shopTitle })).toBeVisible();
  await expect(page.getByLabel(T.shopNameLabel)).toHaveValue('Sokha Mart');
  await expect(page.locator(BACK)).toBeHidden();
});

test('closing before the shop is saved keeps the chosen language and what was typed', async ({ page }) => {
  const K = onboardingText.km;
  const b = await setup(page, 'en');                                   // Telegram itself is in English
  await page.goto('/');
  await page.getByRole('button', { name: onboardingText.en.langKm }).click();
  await tap(page, K.start); await tap(page, K.agree);
  await page.getByLabel(K.shopNameLabel).fill('ហាងសុខា');
  await page.getByRole('radio', { name: K.typeGeneral }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: K.shopTitle })).toBeVisible();
  await expect(page.getByLabel(K.shopNameLabel)).toHaveValue('ហាងសុខា');
  await tap(page, K.next);
  await expect(page.getByRole('heading', { name: K.itemsTitle })).toBeVisible();
  expect(b.state.shops[0]).toMatchObject({ name: 'ហាងសុខា', type: 'general', language: 'km' });
});

test('a double tap on Pay makes one practice sale', async ({ page }) => {
  const T = onboardingText.en;
  const b = await setup(page, 'en');
  await page.goto('/');
  await tap(page, T.start); await tap(page, T.agree);
  await page.getByLabel(T.shopNameLabel).fill('Twice Shop');
  await page.getByRole('radio', { name: T.typeDrinksFood }).click();
  await tap(page, T.next); await tap(page, T.next);
  await page.getByRole('button', { name: new RegExp(drinks[0].en) }).first().click();
  await expect(main(page)).toHaveText(T.practicePay);
  await main(page).evaluate((el: HTMLButtonElement) => { el.click(); el.click(); });   // two taps before the screen updates
  await expect(page.getByRole('heading', { name: T.practiceDoneTitle })).toBeVisible();
  await page.waitForTimeout(500);
  expect(b.state.calls.filter((c) => c === 'create_sale').length).toBeGreaterThanOrEqual(1);
  expect(b.state.sales).toHaveLength(1);
});

test('a returning owner who finished goes straight to the shop, with no new onboarding_started', async ({ page }) => {
  const T = onboardingText.en;
  const b = await setup(page, 'en');
  await page.goto('/?go=home');
  await tap(page, T.start); await tap(page, T.agree);
  await page.getByLabel(T.shopNameLabel).fill('Back Again');
  await page.getByRole('radio', { name: T.typeDrinksFood }).click();
  await tap(page, T.next); await tap(page, T.next);
  await page.getByRole('button', { name: T.skip }).click();
  await tap(page, T.next);
  await tap(page, T.openSell);
  await expect(page.getByPlaceholder('Search products...')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => b.state.events.filter((e) => e.name === 'onboarding_started').length).toBe(1);

  await page.reload();                                                  // reopen from the bot
  await expect(page.getByText(drinks[0].en).first().or(page.getByText('Today', { exact: true }).first())).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: T.welcomeTitle })).toHaveCount(0);
  await expect(page.locator(MAIN)).toBeHidden();
  await page.waitForTimeout(500);
  expect(b.state.events.filter((e) => e.name === 'onboarding_started')).toHaveLength(1);
  expect(b.state.shops).toHaveLength(1);
});

test('Not now keeps nothing', async ({ page }) => {
  const T = onboardingText.en;
  const b = await setup(page, 'en');
  await page.goto('/');
  await tap(page, T.start);
  await page.getByRole('button', { name: T.notNow }).click();
  await expect(page.getByRole('heading', { name: T.declinedTitle })).toBeVisible();
  expect(b.state.user).toBeNull();
  expect(b.state.shops).toHaveLength(0);
  expect(b.state.events).toHaveLength(0);
  expect(b.state.anonEvents).toEqual(['consent_declined']);
  await page.getByRole('button', { name: T.close }).click();
  expect(await page.evaluate(() => (window as any).__closed)).toBe(true);
});

test('an error keeps what was typed and Try again works', async ({ page }) => {
  const T = onboardingText.en;
  const b = await setup(page, 'en');
  await page.goto('/');
  await tap(page, T.start); await tap(page, T.agree);
  await page.getByLabel(T.shopNameLabel).fill('Retry Shop');
  await page.getByRole('radio', { name: T.typeDrinksFood }).click();
  b.state.failNext = { fn: 'create_shop', times: 1 };
  await tap(page, T.next);
  await expect(page.getByRole('alert')).toContainText(T.errorGeneric);
  await expect(page.getByLabel(T.shopNameLabel)).toHaveValue('Retry Shop');
  await page.getByRole('button', { name: T.retry }).click();
  await expect(page.getByRole('heading', { name: T.itemsTitle })).toBeVisible();
  expect(b.state.shops).toHaveLength(1);
});

test('fewer than 3 valid items cannot continue', async ({ page }) => {
  const T = onboardingText.en;
  await setup(page, 'en');
  await page.goto('/');
  await tap(page, T.start); await tap(page, T.agree);
  await page.getByLabel(T.shopNameLabel).fill('X');
  await page.getByRole('radio', { name: T.typeGeneral }).click();
  await tap(page, T.next);
  for (let i = 8; i > 3; i--) await page.getByLabel(`${T.deleteItem} ${i}`, { exact: true }).click();
  await expect(main(page)).toBeEnabled();                              // exactly 3 left
  await page.getByLabel(`${T.itemPrice} 1`, { exact: true }).fill('abc');
  await expect(main(page)).toBeDisabled();
  await expect(page.getByText(fillText(T.itemsNeedMore, { n: 3 }))).toBeVisible();
});

test('staff joins through an invite link, after consent', async ({ page }) => {
  const T = onboardingText.en;
  const token = 'b'.repeat(32);
  const b = await setup(page, 'en', { invite: { token, shopName: 'Dara Mart' }, startParam: `staff_${token}` });
  await page.goto('/');
  await expect(page.getByText(stepLabel('en', 1, 3), { exact: true })).toBeVisible();
  await tap(page, T.start);
  await expect(page.getByRole('heading', { name: T.consentTitle })).toBeVisible();
  await tap(page, T.agree);
  await expect(page.getByRole('heading', { name: T.joinTitle })).toBeVisible();
  await expect(page.getByText(fillText(T.joinBody, { shop: 'Dara Mart' }))).toBeVisible();
  await expect(page.getByText(stepLabel('en', 3, 3), { exact: true })).toBeVisible();   // staff skip shop setup: 3 steps
  await tap(page, T.joinButton);
  await expect.poll(() => b.state.members.some((m) => m.role === 'cashier')).toBe(true);
  expect(b.state.invites[0].used).toBe(true);
  expect(b.state.shops).toHaveLength(0);                               // staff never create a shop
  await expect.poll(() => b.state.events.map((e) => e.name)).toContain('staff_joined');
});

test('a used or invalid invite shows a clear message', async ({ page }) => {
  const T = onboardingText.en;
  await setup(page, 'en', { startParam: `staff_${'c'.repeat(32)}` });
  await page.goto('/');
  await tap(page, T.start); await tap(page, T.agree);
  await expect(page.getByRole('alert')).toContainText(T.errorInviteInvalid);
});
