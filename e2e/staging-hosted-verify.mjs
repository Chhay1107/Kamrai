// B6-hosted: real Telegram-signed auth -> real staging Supabase + Railway. Creates two fresh TEST owners
// (fake Telegram ids, shops named "B6 TEST …"). No notifications are sent; never run against production.
// Usage: STG_URL=… STG_SUPABASE_URL=… STG_ANON=… STG_BOT_TOKEN=… node e2e/staging-hosted-verify.mjs
import { createHmac, randomUUID } from 'node:crypto';
import { createClient } from '../src/onboarding/api.ts';

const { STG_URL, STG_SUPABASE_URL, STG_ANON, STG_BOT_TOKEN } = process.env;
if (!STG_URL || !STG_SUPABASE_URL || !STG_ANON || !STG_BOT_TOKEN) throw new Error('missing staging env');
if (/zdgejwnrcurnuvtusnzh|kamrai-production/.test(STG_URL + STG_SUPABASE_URL)) throw new Error('refusing to run against production');

let failed = 0;
const ok = (cond, label, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${label}${cond ? '' : ` ${detail}`}`); if (!cond) failed++; };
const run = Date.now().toString(36);

function initData(id) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: `b6${run}${id}`,
    user: JSON.stringify({ id, first_name: 'B6', last_name: 'Test', language_code: 'en' }) };
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(STG_BOT_TOKEN).digest();
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString();
}

async function owner(id, action = 'consent') {
  const c = createClient({ url: STG_SUPABASE_URL, anonKey: STG_ANON }, initData(id));
  const r = action === 'login' ? await c.login() : await c.consent();
  const call = async (fn, args = {}, token) => {
    const t = token === undefined ? await c.accessToken() : token;
    const res = await fetch(`${STG_SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST',
      headers: { apikey: STG_ANON, 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(args) });
    const body = await res.text();
    if (!res.ok) { const e = new Error(body.slice(0, 160)); e.status = res.status; throw e; }
    return body ? JSON.parse(body) : null;
  };
  const rest = async (path, init = {}) => {
    const res = await fetch(`${STG_SUPABASE_URL}/rest/v1/${path}`, { ...init,
      headers: { apikey: STG_ANON, authorization: `Bearer ${await c.accessToken()}`, 'content-type': 'application/json', prefer: 'return=representation', ...(init.headers ?? {}) } });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { c, r, call, rest };
}
const rejects = async (p) => { try { await p; return false; } catch { return true; } };
const sumBy = (rows, cur) => rows.find((x) => x.currency === cur);

// ---------------------------------------------------------------- owner A: auth + setup
const idA = 990_000_000 + Math.floor(Math.random() * 9_000_000);
const A = await owner(idA);
ok(A.r.kind === 'session', 'auth: Telegram-signed initData -> consent -> session');
const forged = await fetch(`${STG_SUPABASE_URL}/functions/v1/telegram-auth`, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ initData: initData(1).replace(/hash=[0-9a-f]+/, 'hash=' + '0'.repeat(64)), action: 'login' }) });
ok(forged.status === 401, 'auth: forged initData rejected', forged.status);

const shopA = await A.c.createShop(`B6 TEST A ${run}`, 'general', 'KHR', 'en');
const tea = randomUUID(), candle = randomUUID(), mystery = randomUUID();
await A.c.saveItems(shopA, [
  { id: tea, name: 'Tea', priceMinor: 3000, costMinor: 2000, stockQty: 10 },
  { id: candle, name: 'Candle', priceMinor: 2500, costMinor: 3000, stockQty: 5 },
  { id: mystery, name: 'Mystery', priceMinor: 4000, costMinor: null, stockQty: 3 }]);
await A.call('complete_onboarding', { p_shop_id: shopA });
const boot = await A.call('shop_bootstrap');
ok(boot?.shop_id === shopA && boot.role === 'owner', 'bootstrap returns the owner shop');
const today = boot.business_date;

// ---------------------------------------------------------------- checkout + queue replay
const sale = (id, item, qty, method = 'cash') => A.call('create_sale', { p_id: id, p_shop_id: shopA, p_currency: 'KHR', p_exchange_rate: 4100,
  p_payment_method: method, p_lines: [{ item_id: item, qty }] });
const s1 = randomUUID();
const first = await sale(s1, tea, 3);
const replay = await sale(s1, tea, 3);
ok(first.id === s1 && replay.id === s1 && first.total_minor === 9000, 'checkout: cash sale 3 x 3,000៛ = 9,000៛');
await sale(randomUUID(), candle, 1, 'khqr');
const s3 = randomUUID(); await sale(s3, mystery, 1);
await A.call('add_expense', { p_id: randomUUID(), p_shop_id: shopA, p_amount_minor: 1000, p_currency: 'KHR', p_category: 'other' });
const salesRows = (await A.rest(`sales?shop_id=eq.${shopA}&select=id`)).body;
ok(salesRows.length === 3, 'queue replay: re-sent sale id is recorded once (3 sales)', salesRows.length);

// ---------------------------------------------------------------- profit (G1/G2 shape)
let sum = sumBy(await A.call('profit_summary', { p_shop_id: shopA, p_from: today, p_to: today }), 'KHR');
ok(sum.net_sales_minor === 15500 && sum.known_cost_minor === 9000 && sum.unknown_cost_lines === 1 && !sum.profit_complete
  && sum.gross_profit_minor === null && sum.estimated_profit_minor === null, 'profit: unknown cost -> incomplete, no profit figure', JSON.stringify(sum));

// ---------------------------------------------------------------- Guardian actions + approvals
const actions = await A.call('profit_actions', { p_shop_id: shopA, p_limit: 10 });
const miss = actions.find((a) => a.kind === 'missing_cost');
ok(miss?.subject_id === mystery && miss.fix === 'set_cost' && miss.evidence.length === 1, 'guardian: missing cost explained with evidence');
ok(actions.some((a) => a.subject_id === candle && ['price_below_cost', 'loss_sales'].includes(a.kind)), 'guardian: below-cost item flagged');
await A.call('backfill_sale_costs', { p_item_id: mystery, p_cost_minor: 1500, p_sale_item_ids: miss.evidence });
sum = sumBy(await A.call('profit_summary', { p_shop_id: shopA, p_from: today, p_to: today }), 'KHR');
ok(sum.profit_complete && sum.known_cost_minor === 10500 && sum.gross_profit_minor === 5000 && sum.estimated_profit_minor === 4000,
  'profit: approved cost fix -> gross 5,000៛, estimated 4,000៛', JSON.stringify(sum));
const priced = await A.rest(`items?id=eq.${candle}`, { method: 'PATCH', body: JSON.stringify({ price_minor: 3500 }) });
ok(priced.status === 200 && priced.body?.[0]?.price_minor === 3500, 'approval: owner price change saved');
const s4 = await sale(randomUUID(), candle, 1);
const lines = (await A.call('list_sales', { p_shop_id: shopA, p_from: today, p_to: today, p_limit: 50 }))
  .flatMap((s) => s.lines.map((l) => ({ item: l.item_id, price: l.unit_price_minor })));
ok(s4.total_minor === 3500 && lines.filter((l) => l.item === candle).map((l) => l.price).sort().join() === '2500,3500',
  'approval: next sale uses new price; history keeps the old one');

// ---------------------------------------------------------------- inventory
await A.call('restock_item', { p_id: randomUUID(), p_item_id: tea, p_qty: 10, p_total_cost_minor: 25000 });
const teaRow = (await A.rest(`items?id=eq.${tea}&select=stock_qty,cost_minor`)).body[0];
ok(teaRow.stock_qty === 17 && teaRow.cost_minor === 2294, 'inventory: 7 left + 10 restocked, weighted cost 2,294៛', JSON.stringify(teaRow));
await A.call('adjust_stock', { p_item_id: candle, p_new_qty: 2 });
ok((await A.rest(`items?id=eq.${candle}&select=stock_qty`)).body[0].stock_qty === 2, 'inventory: stock correction saved');

// ---------------------------------------------------------------- history paging, home
const seen = new Set(); let before, beforeId, pages = 0;
for (;;) {
  const page = await A.call('list_sales', { p_shop_id: shopA, p_from: today, p_to: today, p_limit: 2, p_before: before, p_before_id: beforeId });
  if (!page.length || ++pages > 10) break;
  page.forEach((s) => seen.add(s.id)); before = page.at(-1).created_at; beforeId = page.at(-1).id;
}
ok(seen.size === 4, 'history: keyset paging returns all 4 sales once', seen.size);
const home = await A.call('home_overview', { p_shop_id: shopA });
ok(sumBy(home.summary, 'KHR')?.net_sales_minor === 19000, 'home overview matches the profit summary');

// ---------------------------------------------------------------- customization + persistence
await A.call('update_shop_customization', { p_shop_id: shopA, p_patch: { invoice_template: { businessName: 'B6 Receipt', phone: '012 000 000', footer: 'Thanks', accent: 'green', showSignature: false, language: 'en' } } });
await A.call('set_item_metadata', { p_item_id: tea, p_patch: { category: 'Drinks', visual: 'coffee', frequently_sold: true } });
const reread = await A.call('get_shop_customization', { p_shop_id: shopA });
ok(reread.invoice_template.businessName === 'B6 Receipt' && reread.invoice_template.showSignature === false, 'customization: receipt settings saved and re-read');

// ---------------------------------------------------------------- PDFs through the hosted Node gateway
const pdf = async (kind, input, token) => fetch(`${STG_URL}/api/documents/${kind}`, { method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(input) });
const daily = await pdf('daily', { shopId: shopA }, await A.c.accessToken());
const dailyBytes = Buffer.from(await daily.arrayBuffer());
ok(daily.status === 200 && dailyBytes.subarray(0, 4).toString() === '%PDF', 'pdf: owner daily report downloads', daily.status);
const inv = await pdf('invoice', { shopId: shopA, saleId: s1 }, await A.c.accessToken());
ok(inv.status === 200 && Buffer.from(await inv.arrayBuffer()).subarray(0, 4).toString() === '%PDF', 'pdf: owner invoice downloads', inv.status);

// ---------------------------------------------------------------- owner B: cross-shop isolation
const B = await owner(990_000_000 + Math.floor(Math.random() * 9_000_000));
const shopB = await B.c.createShop(`B6 TEST B ${run}`, 'general', 'USD', 'en');
ok(await rejects(B.call('profit_summary', { p_shop_id: shopA, p_from: today, p_to: today })), 'isolation: B cannot read A profit');
ok(await rejects(B.call('list_sales', { p_shop_id: shopA, p_from: today, p_to: today })), 'isolation: B cannot list A sales');
ok(await rejects(B.call('create_sale', { p_id: randomUUID(), p_shop_id: shopA, p_currency: 'KHR', p_exchange_rate: 4100, p_payment_method: 'cash', p_lines: [{ item_id: tea, qty: 1 }] })), 'isolation: B cannot sell in A shop');
ok(await rejects(B.call('set_item_metadata', { p_item_id: tea, p_patch: { category: 'x' } })), 'isolation: B cannot edit A items');
ok((await B.rest(`sales?shop_id=eq.${shopA}&select=id`)).body?.length === 0, 'isolation: RLS hides A sales from B');
const bPatch = await B.rest(`items?id=eq.${candle}`, { method: 'PATCH', body: JSON.stringify({ price_minor: 1 }) });
ok(!bPatch.body?.length, 'isolation: B price change on A item affects nothing');
ok((await pdf('daily', { shopId: shopA }, await B.c.accessToken())).status === 403, 'isolation: B cannot download A PDF');
ok((await pdf('daily', { shopId: shopA })).status === 401, 'pdf: no token -> 401');
ok(await rejects(A.call('profit_summary', { p_shop_id: shopA, p_from: today, p_to: today }, null)), 'anon cannot read profit');
ok(await rejects(A.call('digest_due', {})), 'owner cannot call digest functions');
void shopB;

// ---------------------------------------------------------------- persistence (fresh session) + deep links
const A3 = await owner(idA, 'login');
const relog = await A3.call('shop_bootstrap');
const relogSum = sumBy(await A3.call('profit_summary', { p_shop_id: shopA, p_from: today, p_to: today }), 'KHR');
const relogCustom = await A3.call('get_shop_customization', { p_shop_id: shopA });
ok(A3.r.kind === 'session' && relog.shop_id === shopA && relogSum.net_sales_minor === 19000 && relogCustom.invoice_template.businessName === 'B6 Receipt',
  'persistence: new login sees the same shop, sales and settings');
for (const go of ['home', 'review', 'actions', `item:${tea}`]) {
  const res = await fetch(`${STG_URL}/?go=${encodeURIComponent(go)}`);
  ok(res.status === 200 && (await res.text()).includes('<div id="root">'), `deep link ?go=${go} serves the app`);
}
console.log(`\n${failed ? `${failed} FAILED` : 'ALL PASSED'} (test shops: B6 TEST A/B ${run})`);
process.exit(failed ? 1 : 0);
