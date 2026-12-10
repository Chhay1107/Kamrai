import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, formatReport, type ShopReport } from '../_shared/report.ts';
import { handleNightlyReport } from './handler.ts';

const shop: ShopReport = {
  shop_id: 's1', shop_name: 'Chan Store', date: '2026-12-10',
  summary: [
    { currency: 'KHR', sales_count: 3, gross_minor: 21500, refunds_minor: 0, cost_minor: 5000, profit_minor: 16500 },
    { currency: 'USD', sales_count: 1, gross_minor: 1250, refunds_minor: 200, cost_minor: 300, profit_minor: 750 },
  ],
  top_items: [{ name: 'Noodles', qty: 5 }, { name: 'Tea', qty: 3 }, { name: 'Bag', qty: 1 }],
  low_stock: [{ name: 'Tea', stock_qty: 2 }],
  cash_closing: { expected_usd_minor: 1000, expected_khr_minor: 0, counted_usd_minor: 950, counted_khr_minor: 0, diff_usd_minor: -50, diff_khr_minor: 0 },
  recipients: [{ telegram_id: 11, language: 'en' }, { telegram_id: 22, language: 'km' }],
};

test('formatMoney', () => {
  assert.equal(formatMoney('USD', 1250), '$12.50');
  assert.equal(formatMoney('USD', 5), '$0.05');
  assert.equal(formatMoney('USD', -50), '-$0.50');
  assert.equal(formatMoney('USD', 123456789), '$1,234,567.89');
  assert.equal(formatMoney('KHR', 40000), '40,000៛');
  assert.equal(formatMoney('KHR', -1500), '-1,500៛');
});

test('English report has every section', () => {
  const m = formatReport(shop, 'en');
  for (const s of ['Daily report — Chan Store', 'Date: 2026-12-10', 'Sales: 21,500៛ (3 sales)', 'Profit: 16,500៛',
    'Sales: $12.50 (1 sale)', 'Refunds: -$2.00', 'Cost: $3.00', 'Profit: $7.50',
    'Top 3 items:', '1. Noodles × 5', '3. Bag × 1', 'Low stock:', '- Tea: 2 left', 'Cash difference: -$0.50']) {
    assert.ok(m.includes(s), `missing "${s}" in:\n${m}`);
  }
});

test('Khmer report uses the fixed Khmer templates (and keeps names/numbers)', () => {
  const m = formatReport(shop, 'km');
  for (const s of ['របាយការណ៍ប្រចាំថ្ងៃ — Chan Store', 'ការលក់៖ 21,500៛', 'ប្រាក់ចំណេញ៖ 16,500៛', 'ស្តុកជិតអស់៖',
    '- Tea៖ នៅសល់ 2', 'ភាពខុសគ្នានៃសាច់ប្រាក់៖ -$0.50', '1. Noodles × 5']) {
    assert.ok(m.includes(s), `missing "${s}" in:\n${m}`);
  }
  assert.ok(!m.includes('Daily report'), 'no English template text in the Khmer message');
});

test('day not closed, empty sections and zero-activity currencies are handled', () => {
  const m = formatReport({ ...shop, cash_closing: null, low_stock: [], top_items: [],
    summary: [{ currency: 'KHR', sales_count: 0, gross_minor: 0, refunds_minor: 0, cost_minor: 0, profit_minor: 0 },
              { currency: 'USD', sales_count: 2, gross_minor: 500, refunds_minor: 0, cost_minor: 100, profit_minor: 400 }] }, 'en');
  assert.ok(m.includes('has not been closed'));
  assert.ok(!m.includes('Low stock') && !m.includes('Top 3'));
  assert.ok(!m.includes('៛'), 'unused KHR block is hidden');
  assert.ok(m.includes('Profit: $4.00'));
});

// ---------------------------------------------------------------- handler
const env = { SUPABASE_URL: 'http://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'svc', TELEGRAM_BOT_TOKEN: '1:BOT' };
const call = (headers: Record<string, string> = { Authorization: 'Bearer svc' }, body: unknown = {}) =>
  new Request('http://fn.test', { method: 'POST', headers, body: JSON.stringify(body) });

function fake(payload: ShopReport[], failChat?: number) {
  const sent: { chat_id: number; text: string }[] = [];
  const rpcArgs: any[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    if (url.endsWith('/rpc/nightly_report_payload')) { rpcArgs.push(JSON.parse(String(init!.body))); return Response.json(payload); }
    if (url.startsWith('https://api.telegram.org/bot1:BOT/sendMessage')) {
      const b = JSON.parse(String(init!.body));
      if (b.chat_id === failChat) return new Response('{"ok":false}', { status: 403 });
      sent.push(b); return Response.json({ ok: true });
    }
    return new Response('?', { status: 500 });
  };
  return { fetchImpl, sent, rpcArgs };
}

test('handler: sends each recipient a message in their own language', async () => {
  const f = fake([shop]);
  const res = await handleNightlyReport(call(), env, f.fetchImpl);
  assert.deepEqual(await res.json(), { shops: 1, sent: 2, failed: [] });
  assert.ok(f.sent.find((m) => m.chat_id === 11)!.text.includes('Daily report'));
  assert.ok(f.sent.find((m) => m.chat_id === 22)!.text.includes('របាយការណ៍ប្រចាំថ្ងៃ'));
});

test('handler: no shops with sales -> nothing sent', async () => {
  const f = fake([]);
  const out = await (await handleNightlyReport(call(), env, f.fetchImpl)).json() as any;
  assert.equal(out.sent, 0);
  assert.equal(f.sent.length, 0);
});

test('handler: one blocked user does not stop the others; token never returned', async () => {
  const f = fake([shop], 11);
  const res = await handleNightlyReport(call(), env, f.fetchImpl);
  const out = await res.json() as any;
  assert.equal(out.sent, 1);
  assert.equal(out.failed.length, 1);
  assert.ok(!JSON.stringify(out).includes('BOT'));
});

test('handler: requires the service key; validates date', async () => {
  const f = fake([shop]);
  assert.equal((await handleNightlyReport(call({}), env, f.fetchImpl)).status, 401);
  assert.equal((await handleNightlyReport(call({ Authorization: 'Bearer wrong' }), env, f.fetchImpl)).status, 401);
  assert.equal((await handleNightlyReport(call(undefined, { date: 'yesterday' }), env, f.fetchImpl)).status, 400);
  assert.equal(f.sent.length, 0);
  await handleNightlyReport(call(undefined, { date: '2026-12-01' }), env, f.fetchImpl);
  assert.deepEqual(f.rpcArgs[0], { p_date: '2026-12-01' });
});
