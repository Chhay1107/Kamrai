// A small in-memory stand-in for the Supabase side of onboarding (telegram-auth + the SQL functions),
// plus a fake Telegram WebApp. It mirrors the rules the real SQL enforces (see supabase/tests/10_onboarding.test.sql),
// so this test checks the UI flow; the SQL tests check the real database rules.
import type { Page, Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { allocateDiscount, summarize, weightedAverageCost } from '../src/lib/profit';

type Json = Record<string, any>;
const ALLOWED = ['onboarding_started', 'language_chosen', 'consented', 'shop_created', 'items_added', 'practice_sale_done',
  'report_hour_set', 'onboarding_completed', 'staff_invited', 'staff_joined', 'error_shown', 'screen_shown'];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, PUT, OPTIONS' };

export interface BackendOptions { lang: 'km' | 'en'; invite?: { token: string; shopName: string } }

export function createBackend(opts: BackendOptions) {
  const s = {
    user: null as null | { id: string; consentAt: string },
    progress: null as null | { flow: string; step: string; data: Json },
    shops: [] as Json[],
    items: [] as Json[],
    sales: [] as Json[],
    expenses: [] as Json[],
    purchases: [] as Json[],
    reviews: {} as Json,
    dismissed: [] as string[],
    businessDate: '2026-12-12',
    role: 'owner',
    events: [] as Json[],
    anonEvents: [] as string[],
    invites: opts.invite ? [{ token: opts.invite.token, shopName: opts.invite.shopName, used: false }] : [] as Json[],
    members: [] as Json[],
    calls: [] as string[],
    failNext: null as null | { fn: string; times: number },
    captures: [] as Json[],
  };
  let seq = 0;
  const fail = (code: string, status = 400) => ({ status, body: { message: code, code: '22023' } });

  const normalizedItem = (i: Json) => ({ ...i, shop_id: i.shop_id ?? i.shop, currency: i.currency ?? s.shops.find(sh => sh.id === (i.shop_id ?? i.shop))?.currency ?? 'KHR',
    cost_minor: i.cost_minor ?? null, stock_qty: i.stock_qty ?? 0, track_stock: i.track_stock ?? false, created_at: i.created_at ?? '2026-12-12T10:00:00Z', active: i.active !== false, aliases: [], low_stock_threshold: 0 });
  const summary = (shopId: string, from: string, to: string) => summarize(s.sales.filter(sale => sale.shop_id === shopId).map(sale => ({ currency: sale.currency,
    status: sale.status, businessDate: sale.business_date, lines: (sale.lines ?? []).map((l: Json) => ({ qty: l.qty, unitPriceMinor: l.unit_price_minor, unitCostMinor: l.unit_cost_minor, discountMinor: l.discount_minor })) })),
    s.expenses.filter(e => e.shop_id === shopId).map(e => ({ currency: e.currency, amountMinor: e.amount_minor, category: e.category, expenseDate: e.expense_date, voided: !!e.voided_at })), from, to)
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`), value])));
  function actions(shopId: string) {
    const result: Json[] = [];
    const period = { from: '2026-11-29', to: s.businessDate };
    const lines = s.sales.filter(sale => sale.shop_id === shopId && sale.status === 'completed').flatMap(sale => sale.lines ?? []);
    for (const i of s.items.filter(i => (i.shop_id ?? i.shop) === shopId && i.active !== false)) {
      const itemLines = lines.filter(l => l.item_id === i.id);
      const missing = itemLines.filter(l => l.unit_cost_minor === null);
      if (missing.length) result.push({ kind: 'missing_cost', rank: 1, subject_id: i.id, subject_name: i.name, currency: i.currency ?? s.shops[0]?.currency, period,
        impact_minor: missing.reduce((n, l) => n + l.line_net_minor, 0), line_count: missing.length, evidence: missing.map(l => l.id), fix: 'set_cost' });
      if (i.cost_minor != null && i.price_minor < i.cost_minor) result.push({ kind: 'price_below_cost', rank: 2, subject_id: i.id, subject_name: i.name, currency: i.currency ?? s.shops[0]?.currency, period,
        impact_minor: i.cost_minor - i.price_minor, line_count: 0, evidence: [], fix: 'edit_price' });
      const losses = itemLines.filter(l => l.line_cost_minor !== null && l.line_net_minor < l.line_cost_minor);
      if (losses.length) result.push({ kind: 'loss_sales', rank: 3, subject_id: i.id, subject_name: i.name, currency: i.currency ?? s.shops[0]?.currency, period,
        impact_minor: losses.reduce((n, l) => n + l.line_cost_minor - l.line_net_minor, 0), line_count: losses.length, evidence: losses.map(l => l.id), fix: 'edit_price' });
    }
    return result.filter(a => !s.dismissed.includes(`${a.kind}:${a.subject_id}`)).sort((a, b) => a.rank - b.rank);
  }
  function rpc(fn: string, a: Json): { status: number; body: unknown } {
    s.calls.push(fn);
    if (s.failNext && s.failNext.fn === fn && s.failNext.times > 0) { s.failNext.times--; return fail('boom'); }
    const needConsent = () => (s.user ? null : fail('consent_required', 403));
    const ok = (body: unknown) => ({ status: 200, body });
    switch (fn) {
      case 'get_onboarding_progress': {
        if (!s.user) return ok(null);
        const shop = s.shops[0];
        return ok({ consented: true, flow: s.progress?.flow ?? 'owner', step: s.progress?.step ?? null, data: s.progress?.data ?? {},
          shop: shop ? { id: shop.id, name: shop.name, type: shop.type, currency: shop.currency, language: shop.language,
            report_hour: shop.report_hour, role: s.role, completed: Boolean(shop.completedAt), trial_ends_at: shop.trialEnds ?? null } : null });
      }
      case 'save_onboarding_progress':
        if (needConsent()) return needConsent()!;
        if (!['welcome', 'consent', 'shop', 'items', 'practice', 'report', 'done', 'join'].includes(a.p_step)) return fail('check');
        s.progress = { flow: a.p_flow, step: a.p_step, data: a.p_data ?? s.progress?.data ?? {} };
        return ok(null);
      case 'create_shop': {
        if (needConsent()) return needConsent()!;
        if (!String(a.p_name).trim()) return fail('bad_shop_name');
        const existing = s.shops[0];
        if (existing) { if (!existing.completedAt) Object.assign(existing, { name: a.p_name, type: a.p_type, currency: a.p_currency, language: a.p_language }); return ok(existing.id); }
        const shop = { id: `shop-${++seq}`, name: a.p_name, type: a.p_type, currency: a.p_currency, language: a.p_language, plan: 'free', report_hour: 21, completedAt: null };
        s.shops.push(shop); s.members.push({ shop: shop.id, role: 'owner' });
        return ok(shop.id);
      }
      case 'save_onboarding_items': {
        if (a.p_items.length < 3) return fail('min_3_items');
        for (const it of a.p_items) {
          if (!Number.isInteger(it.price_minor) || it.price_minor < 0) return fail('bad_item_price');
          const cur = s.items.find((x) => x.id === it.id);
          if (cur) Object.assign(cur, { name: it.name, price_minor: it.price_minor, cost_minor: it.cost_minor ?? null, stock_qty: it.stock_qty ?? 0, track_stock: it.stock_qty !== undefined, active: true });
          else s.items.push({ id: it.id, shop: a.p_shop_id, name: it.name, price_minor: it.price_minor, cost_minor: it.cost_minor ?? null, stock_qty: it.stock_qty ?? 0, track_stock: it.stock_qty !== undefined, active: true });
        }
        const ids = a.p_items.map((i: Json) => i.id);
        s.items.forEach((x) => { if (!ids.includes(x.id)) x.active = false; });
        return ok(a.p_items.length);
      }
      case 'set_report_hour': s.shops[0].report_hour = a.p_hour; return ok(null);
      case 'create_sale': {
        const existing = s.sales.find(sale => sale.id === a.p_id); if (existing) return ok(existing);
        const gross = a.p_lines.map((l: Json) => l.qty * (l.unit_price_minor ?? s.items.find(x => x.id === l.item_id)?.price_minor));
        const discount = allocateDiscount(gross, a.p_discount_minor ?? 0);
        const lines = a.p_lines.map((l: Json, index: number) => {
          const item = s.items.find(x => x.id === l.item_id);
          const cost = item ? item.cost_minor ?? null : l.unit_cost_minor ?? null;
          if (item?.track_stock) item.stock_qty -= l.qty;
          return { id: `${a.p_id}-line-${index}`, item_id: l.item_id ?? null, name: item?.name ?? l.name, qty: l.qty,
            unit_price_minor: gross[index] / l.qty, discount_minor: discount[index], line_net_minor: gross[index] - discount[index], unit_cost_minor: cost, line_cost_minor: cost === null ? null : l.qty * cost };
        });
        const total = gross.reduce((n: number, x: number) => n + x, 0) - (a.p_discount_minor ?? 0);
        const row = { id: a.p_id, shop_id: a.p_shop_id, lines, total, total_minor: total, currency: a.p_currency, exchange_rate: a.p_exchange_rate ?? 4000,
          created_at: a.p_created_at ?? new Date().toISOString(), business_date: s.businessDate, currency_paid: a.p_currency_paid ?? a.p_currency, paid_minor: a.p_paid_minor ?? total,
          status: 'completed', note: a.p_note, payment: a.p_payment_method, payment_method: a.p_payment_method };
        s.sales.push(row); return ok(row);
      }
      case 'void_sale': {
        const x = s.sales.find((q) => q.id === a.p_sale_id);
        if (!x) return fail('sale_not_found');
        // Same rule as SQL void_sale: only sales of the current business day can be voided.
        if (x.status === 'completed' && x.business_date !== s.businessDate) return fail('void_only_same_day');
        if (x.status === 'completed') x.status = 'voided';
        return ok(x);
      }
      case 'complete_onboarding': {
        const shop = s.shops[0];
        if (!shop.completedAt) {
          s.sales.filter((x) => x.note === 'practice' && x.status === 'completed').forEach((x) => (x.status = 'voided'));
          Object.assign(shop, { plan: 'plus', completedAt: 'now', trialEnds: '2027-01-10T00:00:00Z' });
          if (s.progress) s.progress.step = 'done';
        }
        return ok({ trial_ends_at: shop.trialEnds, already: false });
      }
      case 'create_staff_invite': {
        const token = 'a'.repeat(31) + String(++seq % 10);
        s.invites.push({ token, shopName: s.shops[0].name, used: false });
        return ok({ token, expires_at: '2027-01-01T00:00:00Z' });
      }
      case 'staff_invite_preview': {
        const inv = s.invites.find((i) => i.token === a.p_token && !i.used);
        return inv ? ok({ shop_name: inv.shopName }) : fail('invite_invalid', 404);
      }
      case 'accept_staff_invite': {
        const inv = s.invites.find((i) => i.token === a.p_token && !i.used);
        if (!inv) return fail('invite_invalid', 404);
        inv.used = true; s.members.push({ shop: 'invited-shop', role: 'cashier' });
        s.progress = { flow: 'staff', step: 'done', data: {} };
        return ok('invited-shop');
      }
      case 'shop_bootstrap': {
        const p = s.shops[0]; if (!p) return ok(null);
        return ok({ user_id: s.user?.id, shop_id: p.id, name: p.name, shop_type: p.type, base_currency: p.currency, default_exchange_rate: p.default_exchange_rate ?? 4000,
          language: p.language, role: s.role, report_hour: p.report_hour, digest_enabled: p.digest_enabled ?? true, onboarding_completed: !!p.completedAt,
          plan: p.plan, plan_expires_at: p.trialEnds, business_date: s.businessDate });
      }
      case 'profit_summary': return a.p_from > a.p_to ? fail('bad_range') : ok(summary(a.p_shop_id, a.p_from, a.p_to));
      case 'home_overview': return ok({ date: s.businessDate, summary: summary(a.p_shop_id, s.businessDate, s.businessDate), review: s.reviews[s.businessDate] ?? { confirmed_at: null, no_missing_expenses: false }, actions: actions(a.p_shop_id).slice(0, 3), last_sale_at: s.sales.at(-1)?.created_at ?? null });
      case 'profit_actions': return ok(actions(a.p_shop_id).slice(0, a.p_limit ?? 3));
      case 'product_profit': return ok([]);
      case 'list_sales': return ok(s.sales.filter(sale => sale.shop_id === a.p_shop_id && sale.business_date >= a.p_from && sale.business_date <= a.p_to && (!a.p_before || sale.created_at < a.p_before || (sale.created_at === a.p_before && sale.id < a.p_before_id)))
        .sort((x, y) => y.created_at.localeCompare(x.created_at) || y.id.localeCompare(x.id)).slice(0, a.p_limit ?? 50));
      case 'add_expense': {
        const existing = s.expenses.find(e => e.id === a.p_id); if (existing) return ok(existing);
        if (a.p_expense_date > s.businessDate) return fail('future_date');
        const row = { id: a.p_id, shop_id: a.p_shop_id, amount_minor: a.p_amount_minor, currency: a.p_currency, category: a.p_category, expense_date: a.p_expense_date ?? s.businessDate, note: a.p_note, created_at: new Date().toISOString(), voided_at: null };
        s.expenses.push(row); return ok(row);
      }
      case 'void_expense': { const row = s.expenses.find(e => e.id === a.p_id)!; row.voided_at = new Date().toISOString(); return ok(row); }
      case 'set_item_cost': { const row = s.items.find(i => i.id === a.p_item_id)!; row.cost_minor = a.p_cost_minor; return ok(normalizedItem(row)); }
      case 'adjust_stock': { const row = s.items.find(i => i.id === a.p_item_id)!; row.stock_qty = a.p_new_qty; row.track_stock = true; return ok(normalizedItem(row)); }
      case 'restock_item': {
        const existing = s.purchases.find(p => p.purchase_id === a.p_id); if (existing) return ok(existing);
        const i = s.items.find(i => i.id === a.p_item_id)!;
        i.cost_minor = weightedAverageCost(i.track_stock ? i.stock_qty : 0, i.cost_minor ?? null, a.p_qty, a.p_total_cost_minor); i.stock_qty = (i.track_stock ? i.stock_qty : 0) + a.p_qty; i.track_stock = true;
        const row = { purchase_id: a.p_id, stock_qty: i.stock_qty, cost_minor: i.cost_minor }; s.purchases.push(row); return ok(row);
      }
      case 'backfill_sale_costs': case 'set_sale_line_cost': {
        let updated = 0;
        for (const sale of s.sales) for (const line of sale.lines ?? []) if (a.p_sale_item_ids.includes(line.id) && line.unit_cost_minor === null) { line.unit_cost_minor = a.p_cost_minor; line.line_cost_minor = line.qty * a.p_cost_minor; updated++; }
        return ok({ updated });
      }
      case 'confirm_day': { const row = { confirmed_at: '2026-12-12T12:00:00Z', no_missing_expenses: a.p_no_missing_expenses }; s.reviews[a.p_date] = row; return ok(row); }
      case 'dismiss_action': s.dismissed.push(`${a.p_kind}:${a.p_subject_id}`); return ok(null);
      case 'set_digest': s.shops[0].digest_enabled = a.p_enabled; return ok(null);
      case 'get_shop_customization': case 'update_shop_customization': {
        const p = s.shops.find(sh => sh.id === a.p_shop_id)!;
        p.invoice_template ??= { businessName: '', phone: '', footer: '', accent: 'green', showSignature: true, language: p.language };
        if (fn === 'update_shop_customization') Object.assign(p, a.p_patch.name ? { name: a.p_patch.name } : {}, a.p_patch.language ? { language: a.p_patch.language } : {},
          a.p_patch.invoice_template ? { invoice_template: a.p_patch.invoice_template } : {});
        return ok({ shop_id: p.id, name: p.name, shop_type: p.type, base_currency: p.currency, default_exchange_rate: p.default_exchange_rate ?? 4000, language: p.language, invoice_template: p.invoice_template });
      }
      case 'set_item_metadata': { const row = s.items.find(i => i.id === a.p_item_id)!; Object.assign(row, a.p_patch); return ok(normalizedItem(row)); }
      // Capture to Entries: mirrors capture_save / capture_cancel (supabase/tests/16_capture.test.sql checks the real rules).
      case 'capture_save': {
        const c = s.captures.find(x => x.id === a.p_import_id);
        if (!c) return fail('import_not_found');
        if (s.role !== 'owner') return { status: 403, body: { message: 'not_the_owner', code: '42501' } };
        if (c.status === 'completed') return ok({ ...c.result, already_saved: true });
        if (c.status !== 'ready') return fail('import_not_ready');
        const rows = a.p_entries as Json[];
        for (const [i, e] of rows.entries()) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return fail(`bad_date:${i + 1}`);
          if (e.date > s.businessDate) return fail(`future_date:${i + 1}`);
          if (e.currency !== (s.shops.find(x => x.id === c.shop_id)?.currency ?? 'USD')) return fail(`wrong_currency:${i + 1}`);
          if (e.item_id && !s.items.some(x => x.id === e.item_id && x.shop_id === c.shop_id && x.active)) return fail(`item_not_found:${i + 1}`);
          if (e.type === 'sale' && (!e.name?.trim() || !Number.isInteger(e.qty) || e.qty < 1 || !Number.isInteger(e.unit_price_minor) || e.unit_price_minor < 1)) return fail(`bad_amount:${i + 1}`);
          if (e.type === 'expense' && (!Number.isInteger(e.amount_minor) || e.amount_minor < 1)) return fail(`bad_amount:${i + 1}`);
        }
        const result = { saved: rows.length, sales: 0, expenses: 0, sale_ids: [] as string[], expense_ids: [] as string[], totals: {} as Json };
        for (const e of rows) {
          const id = `${c.id}-${result.sale_ids.length + result.expense_ids.length}`;
          const t = (result.totals[e.currency] ??= { sales_minor: 0, expenses_minor: 0 });
          if (e.type === 'sale') {
            const item = s.items.find(x => x.id === e.item_id);
            const unitCost = item ? item.cost_minor ?? null : null, gross = e.qty * e.unit_price_minor;
            s.sales.push({ id, shop_id: c.shop_id, currency: e.currency, status: 'completed', business_date: e.date, created_at: `${e.date}T05:00:00Z`, note: 'Notebook import',
              payment: 'cash', payment_method: 'cash', total: gross, total_minor: gross, exchange_rate: 4000, currency_paid: e.currency, paid_minor: gross,
              lines: [{ id: `${id}-line-0`, item_id: e.item_id ?? null, name: item?.name ?? e.name, qty: e.qty, unit_price_minor: e.unit_price_minor, discount_minor: 0,
                line_net_minor: gross, unit_cost_minor: unitCost, line_cost_minor: unitCost === null ? null : unitCost * e.qty }] });
            result.sales++; result.sale_ids.push(id); t.sales_minor += gross;
          } else {
            s.expenses.push({ id, shop_id: c.shop_id, amount_minor: e.amount_minor, currency: e.currency, category: e.category ?? 'other', expense_date: e.date,
              note: `Notebook import: ${e.name}`, created_at: new Date().toISOString(), voided_at: null });
            result.expenses++; result.expense_ids.push(id); t.expenses_minor += e.amount_minor;
          }
        }
        c.status = 'completed'; c.result = result; return ok(result);
      }
      case 'capture_cancel': {
        const c = s.captures.find(x => x.id === a.p_import_id);
        if (!c) return fail('import_not_found');
        if (['ready', 'empty', 'unreadable', 'failed'].includes(c.status)) c.status = 'cancelled';
        return ok(c.status);
      }
      case 'log_events':
        for (const e of a.p_events) if (ALLOWED.includes(e.name)) s.events.push({ name: e.name, props: e.props ?? {} });
        return ok(a.p_events.length);
    }
    return fail('unknown_function', 404);
  }

  async function install(page: Page) {
    const reply = (route: Route, status: number, body: unknown) =>
      route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    await page.route('**/functions/v1/telegram-auth', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const { action } = req.postDataJSON() as Json;
      s.calls.push(`auth:${action}`);
      if (action === 'decline') { s.anonEvents.push('consent_declined'); return reply(route, 200, { ok: true }); }
      if (action === 'consent' && !s.user) s.user = { id: 'user-1', consentAt: 'now' };
      if (!s.user) return reply(route, 200, { consent_required: true, language: opts.lang });
      return reply(route, 200, { access_token: 'mock-token', expires_in: 3600, consented: true, is_new: false, user: { id: s.user.id, language: opts.lang }, shop_ids: [] });
    });
    await page.route('**/rest/v1/rpc/*', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const fn = new URL(req.url()).pathname.split('/').pop()!;
      if (req.headers()['authorization'] !== 'Bearer mock-token') return reply(route, 401, { message: 'JWT expired' });
      const out = rpc(fn, (req.postDataJSON() ?? {}) as Json);
      return reply(route, out.status, out.body);
    });
    await page.route('**/rest/v1/items**', async route => {
      const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const url = new URL(req.url());
      if (req.method() === 'GET') return reply(route, 200, s.items.filter(i => i.active !== false).map(normalizedItem));
      const body = req.postDataJSON();
      if (req.method() === 'POST') { s.calls.push('create_item'); s.items.push(body); return reply(route, 201, normalizedItem(body)); }
      const id = url.searchParams.get('id')?.replace('eq.', ''); const row = s.items.find(i => i.id === id)!;
      s.calls.push('update_item'); Object.assign(row, body); return reply(route, 200, normalizedItem(row));
    });
    await page.route('**/rest/v1/expenses**', route => reply(route, 200, s.expenses));
    await page.route('**/rest/v1/capture_imports**', route => {
      const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '');
      s.calls.push('read_capture');
      return reply(route, 200, s.captures.filter(c => c.id === id).map(({ result, ...c }) => ({ ...c, result: result ?? null })));
    });
    // Private photo: a signed link, then the image itself (the sample page in samples/capture).
    await page.route('**/storage/v1/object/sign/capture-photos/**', route => {
      const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (req.method() === 'POST') { s.calls.push('sign_photo'); return reply(route, 200, { signedURL: `${new URL(req.url()).pathname.replace('/storage/v1', '')}?token=mock` }); }
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/jpeg' },
        body: readFileSync(new URL('../samples/capture/01-restaurant-invoice-usd.jpg', import.meta.url)) });
    });
    // Capture to Entries "saved" message via the Railway server (mirrors capture_notice: at most once, saved pages only).
    await page.route('**/api/capture/*/notify', route => {
      const id = new URL(route.request().url()).pathname.split('/')[3];
      const c = s.captures.find(x => x.id === id);
      if (!c || c.status !== 'completed') return reply(route, 409, { error: 'import_not_saved' });
      s.calls.push('capture_notice');
      if (c.notified) return reply(route, 200, { sent: false, already: true });
      c.notified = true; return reply(route, 200, { sent: true });
    });
    // Legacy status requests must also stay isolated; never proxy into a running local bot server.
    await page.route('**/api/telegram/**', route => reply(route, 200, { configured: false, ready: false, connected: false }));
    // the existing Mini App store, reached after onboarding
    await page.route('**/api/miniapp/**', async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (path.endsWith('/login')) {
        return reply(route, 200, { credential: 'legacy', owner: { id: 'legacy-1', firstName: 'T', username: 't' }, revision: 1, updatedAt: new Date().toISOString(),
          state: { shop: { name: 'ហាងរបស់ខ្ញុំ', businessType: 'grocery', currency: 'USD', exchangeRate: 4000, language: 'km', onboardingComplete: false },
            products: [], sales: [], expenses: [],
            telegram: { connected: false, accountName: '', dailyReportEnabled: true, deliveryTime: '20:00', reportLanguage: 'km', dailyPdfEnabled: true } } });
      }
      if (path.endsWith('/state')) return reply(route, 200, { revision: 2, updatedAt: new Date().toISOString() });
      return reply(route, 404, { error: 'not mocked' });
    });
  }
  return { state: s, install };
}

/** A fake Telegram WebApp whose MainButton / BackButton are real, visible DOM buttons (ids below). */
export async function installTelegram(page: Page, o: { lang: 'km' | 'en'; startParam?: string }) {
  // index.html loads the real SDK from telegram.org, which would replace this fake; serve an empty script instead
  await page.route('https://telegram.org/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
  await page.addInitScript((opt) => {
    const mk = (id: string, css: string) => {
      let el: HTMLButtonElement | null = null; const hs: (() => void)[] = [];
      const get = () => {
        if (!el) { el = document.createElement('button'); el.id = id; el.style.cssText = css; el.addEventListener('click', () => hs.slice().forEach((h) => h())); (document.body || document.documentElement).appendChild(el); }
        return el;
      };
      return {
        get, hs,
        api: {
          setText: (t: string) => { get().textContent = t; }, show: () => { get().style.display = 'block'; }, hide: () => { get().style.display = 'none'; },
          enable: () => { get().disabled = false; }, disable: () => { get().disabled = true; },
          showProgress: () => { get().dataset.progress = '1'; }, hideProgress: () => { delete get().dataset.progress; },
          setParams: (p: { color?: string }) => { if (p.color) get().dataset.color = p.color; },
          onClick: (cb: () => void) => { hs.push(cb); get(); }, offClick: (cb: () => void) => { const i = hs.indexOf(cb); if (i >= 0) hs.splice(i, 1); },
        },
      };
    };
    const main = mk('tg-main-button', 'position:fixed;left:0;right:0;bottom:0;height:56px;z-index:99999;display:none;font-size:16px;background:#15803D;color:#fff');
    const bk = mk('tg-back-button', 'position:fixed;left:0;top:0;height:44px;width:60px;z-index:99999;display:none');
    (window as any).__haptics = [];
    (window as any).__closed = false;
    (window as any).Telegram = { WebApp: {
      initData: 'mock-init-data', version: '8.0',
      initDataUnsafe: { user: { language_code: opt.lang, allows_write_to_pm: true }, start_param: opt.startParam },
      themeParams: {}, colorScheme: 'light',
      ready() { (window as any).__ready = ((window as any).__ready ?? 0) + 1; }, expand() { (window as any).__expand = ((window as any).__expand ?? 0) + 1; }, setHeaderColor() {}, setBackgroundColor() {}, enableClosingConfirmation() {}, disableClosingConfirmation() {},
      isVersionAtLeast: () => true, openTelegramLink() {}, openLink() {}, close() { (window as any).__closed = true; },
      onEvent() {}, offEvent() {},
      HapticFeedback: { impactOccurred: (s: string) => (window as any).__haptics.push(`impact:${s}`), notificationOccurred: (t: string) => (window as any).__haptics.push(`notify:${t}`), selectionChanged() {} },
      MainButton: main.api,
      BackButton: bk.api,
    } };
  }, o);
}
export const MAIN = '#tg-main-button';
export const BACK = '#tg-back-button';

/** In-memory contract adapter for Phase 1 only. All traffic still uses the real db.ts wrappers. */
export async function installRepositoryBackend(page: Page, currency: 'KHR' | 'USD' = 'KHR') {
  const now = new Date().toISOString();
  const state = {
    items: [
      { id: '00000000-0000-4000-8000-000000000001', shop_id: 'test-shop', name: 'Test water', currency, price_minor: currency === 'KHR' ? 5000 : 125, cost_minor: currency === 'KHR' ? 3000 : 75, stock_qty: 10, track_stock: true, active: true, created_at: now, updated_at: now, low_stock_threshold: 0, aliases: [] },
      { id: '00000000-0000-4000-8000-000000000002', shop_id: 'test-shop', name: 'Test unknown-cost item', currency, price_minor: currency === 'KHR' ? 1000 : 25, cost_minor: null, stock_qty: 10, track_stock: true, active: true, created_at: now, updated_at: now, low_stock_threshold: 0, aliases: [] },
    ] as Json[], sales: [] as Json[], expenses: [] as Json[], calls: [] as { fn: string; args: Json }[], rejectSale: false, rejectExpense: false,
  };
  const reply = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await page.route('**/rest/v1/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(route.request().url()).pathname;
    if (path === '/rest/v1/items') return reply(route, 200, state.items);
    if (path === '/rest/v1/expenses') return reply(route, 200, state.expenses);
    const fn = path.split('/').pop()!;
    const a = route.request().postDataJSON() as Json;
    state.calls.push({ fn, args: a });
    if ((fn === 'create_sale' && state.rejectSale) || (fn === 'add_expense' && state.rejectExpense)) return reply(route, 400, { code: '22023', message: fn === 'create_sale' ? 'item_not_found' : 'future_date' });
    if (fn === 'create_sale') {
      let row = state.sales.find(s => s.id === a.p_id);
      if (!row) {
        const total = a.p_lines.reduce((n: number, l: Json) => n + l.qty * l.unit_price_minor, 0) - a.p_discount_minor;
        row = { id: a.p_id, shop_id: a.p_shop_id, total_minor: total, currency: a.p_currency, created_at: now, status: 'completed' };
        state.sales.push(row);
        a.p_lines.forEach((l: Json) => { const item = state.items.find(i => i.id === l.item_id); if (item?.track_stock) item.stock_qty -= l.qty; });
      }
      return reply(route, 200, row);
    }
    if (fn === 'add_expense') {
      let row = state.expenses.find(e => e.id === a.p_id);
      if (!row) { row = { id: a.p_id, shop_id: a.p_shop_id, amount_minor: a.p_amount_minor, currency: a.p_currency, category: a.p_category, expense_date: a.p_expense_date, note: a.p_note, created_at: now, voided_at: null }; state.expenses.push(row); }
      return reply(route, 200, row);
    }
    if (fn === 'void_expense') { const row = state.expenses.find(e => e.id === a.p_id); if (row) row.voided_at = now; return reply(route, 200, row); }
    if (fn === 'adjust_stock') { const row = state.items.find(i => i.id === a.p_item_id)!; row.stock_qty = a.p_new_qty; return reply(route, 200, row); }
    return reply(route, 404, { code: '42883', message: 'unknown_function' });
  });
  return state;
}
