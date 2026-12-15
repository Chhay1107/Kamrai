import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digestTarget, formatMoney, formatReport, type ShopReport, type SummaryRow } from '../_shared/report.ts';
import { handleNightlyReport } from './handler.ts';

const row = (over: Partial<SummaryRow>): SummaryRow => ({
  currency: 'KHR', sales_count: 0, net_sales_minor: 0, refunds_minor: 0, known_cost_minor: 0, unknown_cost_net_minor: 0,
  unknown_cost_lines: 0, operating_expenses_minor: 0, known_contribution_minor: 0, profit_complete: true,
  gross_profit_minor: 0, estimated_profit_minor: 0, ...over,
});
// G1 numbers: net 9,000៛, cost 6,000៛, expenses 1,000៛ -> gross 3,000៛, estimated 2,000៛
const shop: ShopReport = {
  shop_id: 's1', shop_name: 'Chan Store', date: '2026-12-10', reviewed: true, top_action: null,
  summary: [
    row({ sales_count: 1, net_sales_minor: 9000, known_cost_minor: 6000, operating_expenses_minor: 1000, gross_profit_minor: 3000, estimated_profit_minor: 2000 }),
    row({ currency: 'USD', sales_count: 1, net_sales_minor: 1250, refunds_minor: 200, known_cost_minor: 300, gross_profit_minor: 750, estimated_profit_minor: 750 }),
  ],
  top_items: [{ name: 'Noodles', qty: 5 }, { name: 'Tea', qty: 3 }, { name: 'Bag', qty: 1 }],
  low_stock: [{ name: 'Tea', stock_qty: 2 }],
  cash_closing: { expected_usd_minor: 1000, expected_khr_minor: 0, counted_usd_minor: 950, counted_khr_minor: 0, diff_usd_minor: -50, diff_khr_minor: 0 },
  recipients: [{ telegram_id: 11, language: 'en' }, { telegram_id: 22, language: 'km' }],
};
const incompleteShop: ShopReport = {
  ...shop, reviewed: false,
  summary: [row({ sales_count: 2, net_sales_minor: 14000, known_cost_minor: 6000, unknown_cost_lines: 1, unknown_cost_net_minor: 5000,
    operating_expenses_minor: 1000, profit_complete: false, gross_profit_minor: null, estimated_profit_minor: null })],
  top_action: { kind: 'missing_cost', subject_id: '00000000-0000-0000-0000-0000000000c2', subject_name: 'Candle', currency: 'KHR', impact_minor: 5000, line_count: 1 },
};

test('formatMoney', () => {
  assert.equal(formatMoney('USD', 1250), '$12.50');
  assert.equal(formatMoney('USD', 5), '$0.05');
  assert.equal(formatMoney('USD', -50), '-$0.50');
  assert.equal(formatMoney('USD', 123456789), '$1,234,567.89');
  assert.equal(formatMoney('KHR', 40000), '40,000៛');
  assert.equal(formatMoney('KHR', -1500), '-1,500៛');
});

test('English report: gross profit and estimated profit are labelled separately (G1)', () => {
  const m = formatReport(shop, 'en');
  for (const s of ['Daily report — Chan Store', 'Date: 2026-12-10', 'Sales: 9,000៛ (1 sale)', 'Goods cost: 6,000៛',
    'Gross profit: 3,000៛', 'Expenses: 1,000៛', 'Estimated profit: 2,000៛', 'Sales: $12.50 (1 sale)', 'Refunds: -$2.00',
    'Top 3 items:', '1. Noodles × 5', 'Low stock:', '- Tea: 2 left', 'Cash difference: -$0.50', 'not the cash in hand']) {
    assert.ok(m.includes(s), `missing "${s}" in:\n${m}`);
  }
  assert.ok(!m.includes('review today'), 'reviewed day: no review request');
});

test('incomplete profit: no profit figure is printed; asks for the cost (G2)', () => {
  const m = formatReport(incompleteShop, 'en');
  assert.ok(m.includes('Profit incomplete: 1 sold item line has no cost'), m);
  assert.ok(!m.includes('Estimated profit') && !m.includes('Gross profit'), 'no profit number when a cost is unknown');
  assert.ok(m.includes('To fix first: add the cost of Candle'));
  assert.equal(digestTarget(incompleteShop), 'item:00000000-0000-0000-0000-0000000000c2');
});

test('complete but unreviewed day asks for a review', () => {
  const m = formatReport({ ...shop, reviewed: false }, 'en');
  assert.ok(m.includes("Please review today's sales and expenses"));
  assert.equal(digestTarget({ ...shop, reviewed: false }), 'review');
  assert.equal(digestTarget(shop), 'home');
  assert.equal(digestTarget({ ...shop, top_action: { kind: 'loss_sales', subject_id: 'custom:Bag', subject_name: 'Bag', currency: 'KHR', impact_minor: 1, line_count: 1 } }), 'actions');
});

test('Khmer report uses the fixed Khmer templates', () => {
  const m = formatReport(incompleteShop, 'km');
  for (const s of ['របាយការណ៍ប្រចាំថ្ងៃ — Chan Store', 'ការលក់៖ 14,000៛', 'ចំណេញមិនទាន់ពេញលេញ', 'បញ្ចូលថ្លៃដើមរបស់ Candle', 'ស្តុកជិតអស់៖']) {
    assert.ok(m.includes(s), `missing "${s}" in:\n${m}`);
  }
  assert.ok(!m.includes('Daily report'), 'no English template text in the Khmer message');
});

test('no sales today: says so, hides unused currencies', () => {
  const m = formatReport({ ...shop, cash_closing: null, low_stock: [], top_items: [], summary: [row({}), row({ currency: 'USD' })] }, 'en');
  assert.ok(m.includes('No sales recorded today') && m.includes('has not been closed'));
  assert.ok(!m.includes('៛') && !m.includes('Top 3'));
});

// ---------------------------------------------------------------- handler
const env = { SUPABASE_URL: 'http://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'svc', TELEGRAM_BOT_TOKEN: '1:BOT', PUBLIC_APP_URL: 'https://app.test' };
const call = (headers: Record<string, string> = { Authorization: 'Bearer svc' }, body: unknown = {}) =>
  new Request('http://fn.test', { method: 'POST', headers, body: JSON.stringify(body) });

function fake(payload: ShopReport[], opts: { failChat?: number; claimed?: boolean; failPdf?: boolean } = {}) {
  const sent: any[] = [];
  const rpc: { fn: string; args: any }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const m = url.match(/\/rpc\/(\w+)$/);
    if (m) {
      const args = JSON.parse(String(init!.body)); rpc.push({ fn: m[1], args });
      if (m[1] === 'digest_due') return Response.json(payload);
      if (m[1] === 'digest_claim') return Response.json(opts.claimed ?? true);
      if (m[1] === 'digest_mark') return new Response(null, { status: 204 });
    }
    if (url.startsWith('https://app.test/api/documents/')) {
      sent.push({ pdf: url.replace('https://app.test', ''), auth: (init!.headers as Record<string, string>).Authorization, body: JSON.parse(String(init!.body)) });
      return new Response('{"sent":true}', { status: opts.failPdf ? 502 : 200 });
    }
    if (m && m[1] === 'digest_owner_ids') return Response.json(['00000000-0000-0000-0000-0000000000a1']);
    if (url.startsWith('https://api.telegram.org/bot1:BOT/sendMessage')) {
      const b = JSON.parse(String(init!.body));
      if (b.chat_id === opts.failChat) return new Response('{"ok":false}', { status: 403 });
      sent.push(b); return Response.json({ ok: true });
    }
    return new Response('?', { status: 500 });
  };
  return { fetchImpl, sent, rpc };
}

test('handler: claims, sends each owner a message in their language with a Mini App button, marks sent', async () => {
  const f = fake([incompleteShop]);
  const out = await (await handleNightlyReport(call(), env, f.fetchImpl)).json() as any;
  assert.deepEqual(out, { shops: 1, sent: 2, pdfs: 0, skipped: 0, failed: [] });
  assert.deepEqual(f.rpc.map((r) => r.fn), ['digest_due', 'digest_claim', 'digest_mark']);
  assert.deepEqual(f.rpc[0].args, {}, 'scheduled run: hour and dedupe decided in SQL');
  assert.equal(f.rpc[2].args.p_sent, true);
  const en = f.sent.find((m) => m.chat_id === 11)!;
  assert.ok(en.text.includes('Profit incomplete'));
  assert.equal(en.reply_markup.inline_keyboard[0][0].web_app.url, 'https://app.test/?go=item%3A00000000-0000-0000-0000-0000000000c2');
  assert.ok(f.sent.find((m) => m.chat_id === 22)!.text.includes('របាយការណ៍ប្រចាំថ្ងៃ'));
});

test('handler: a shop claimed by a concurrent run is not sent again', async () => {
  const f = fake([shop], { claimed: false });
  const out = await (await handleNightlyReport(call(), env, f.fetchImpl)).json() as any;
  assert.deepEqual([out.sent, out.skipped, f.sent.length], [0, 1, 0]);
  assert.ok(!f.rpc.some((r) => r.fn === 'digest_mark'));
});

test('handler: all sends failing marks the shop unsent (retried next hour); token never returned', async () => {
  const f = fake([{ ...shop, recipients: [{ telegram_id: 11, language: 'en' }] }], { failChat: 11 });
  const out = await (await handleNightlyReport(call(), env, f.fetchImpl)).json() as any;
  assert.equal(out.sent, 0);
  assert.equal(out.failed.length, 1);
  assert.equal(f.rpc.at(-1)!.args.p_sent, false);
  assert.ok(!JSON.stringify(out).includes('BOT'));
});

test('handler: no button without an https PUBLIC_APP_URL', async () => {
  const f = fake([shop]);
  await handleNightlyReport(call(), { ...env, PUBLIC_APP_URL: 'http://insecure.test' }, f.fetchImpl);
  assert.ok(f.sent.every((m) => m.reply_markup === undefined));
});

test('handler: requires the service key; validates date; manual date forces a re-send', async () => {
  const f = fake([shop]);
  assert.equal((await handleNightlyReport(call({}), env, f.fetchImpl)).status, 401);
  assert.equal((await handleNightlyReport(call({ Authorization: 'Bearer wrong' }), env, f.fetchImpl)).status, 401);
  assert.equal((await handleNightlyReport(call(undefined, { date: 'yesterday' }), env, f.fetchImpl)).status, 400);
  assert.equal(f.sent.length, 0);
  await handleNightlyReport(call(undefined, { date: '2026-12-01' }), env, f.fetchImpl);
  assert.deepEqual(f.rpc[0].args, { p_date: '2026-12-01', p_force: true });
  assert.equal(f.rpc[1].args.p_force, true);
});

test('handler (B5): a transport error never leaks the bot token into the response or digest_mark', async () => {
  const marks: any[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    if (url.endsWith('/rpc/digest_due')) return Response.json([{ ...shop, recipients: [{ telegram_id: 11, language: 'en' }] }]);
    if (url.endsWith('/rpc/digest_claim')) return Response.json(true);
    if (url.endsWith('/rpc/digest_mark')) { marks.push(JSON.parse(String(init!.body))); return new Response(null, { status: 204 }); }
    throw new Error(`connect ECONNRESET ${url}`);
  };
  const out = await (await handleNightlyReport(call(), env, fetchImpl)).json() as any;
  assert.ok(!JSON.stringify({ out, marks }).includes('1:BOT'));
  assert.equal(out.failed[0].error, 'transport_error');
  assert.equal(marks[0].p_error, 'transport_error');
});

test('handler: after the text, each owner gets the daily PDF (and the weekly PDF on Sundays) through the gateway', async () => {
  const { createHmac } = await import('node:crypto');
  const sunday = { ...shop, date: '2026-12-13' };
  const f = fake([sunday]);
  const out = await (await handleNightlyReport(call(), { ...env, JWT_SECRET: 'jwt-secret' }, f.fetchImpl)).json() as any;
  assert.equal(out.pdfs, 2); assert.deepEqual(out.failed, []);
  const pdfs = f.sent.filter((m) => m.pdf);
  assert.deepEqual(pdfs.map((p) => p.pdf), ['/api/documents/daily/telegram', '/api/documents/weekly/telegram']);
  assert.deepEqual(pdfs[0].body, { shopId: 's1', date: '2026-12-13' });
  const [h, b, sig] = String(pdfs[0].auth).replace('Bearer ', '').split('.');
  assert.equal(createHmac('sha256', 'jwt-secret').update(`${h}.${b}`).digest('base64url'), sig, 'signed with the project JWT secret');
  const claims = JSON.parse(Buffer.from(b, 'base64url').toString());
  assert.equal(claims.sub, '00000000-0000-0000-0000-0000000000a1'); assert.equal(claims.role, 'authenticated');
  assert.equal(claims.exp - claims.iat, 300, 'short-lived owner session');
  assert.ok(!JSON.stringify(pdfs).includes('svc'), 'the service key never goes to the gateway');
  const weekday = fake([shop]);
  await handleNightlyReport(call(), { ...env, JWT_SECRET: 'jwt-secret' }, weekday.fetchImpl);
  assert.deepEqual(weekday.sent.filter((m) => m.pdf).map((p) => p.pdf), ['/api/documents/daily/telegram'], 'weekday: daily PDF only');
});

test('handler: a PDF failure is reported but never undoes the sent text digest', async () => {
  const f = fake([shop], { failPdf: true });
  const out = await (await handleNightlyReport(call(), { ...env, JWT_SECRET: 'jwt-secret' }, f.fetchImpl)).json() as any;
  assert.equal(out.sent, 2); assert.equal(out.pdfs, 0);
  assert.deepEqual(out.failed.map((x: any) => x.error), ['pdf_daily_502']);
  assert.equal(f.rpc.find((r) => r.fn === 'digest_mark')!.args.p_sent, true);
});
