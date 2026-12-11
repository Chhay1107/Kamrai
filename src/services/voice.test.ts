import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  draftMatchesSale, fetchVoiceDraft, mapDraftToProducts, resolveVoiceEntry, supabaseConfig, toCartDraft, VoiceDraftError,
  type VoiceCartDraft, type VoiceDraft,
} from './voice.ts';
import type { CartItem, Product } from '../types/kamrai.ts';

const cfg = { url: 'https://proj.supabase.co', anonKey: 'anon' };
const E1 = '11111111-1111-4111-8111-111111111111';
const I1 = '22222222-2222-4222-8222-222222222222';
const I2 = '33333333-3333-4333-8333-333333333333';

const product = (id: string, name: string, extra: Partial<Product> = {}): Product =>
  ({ id, name, category: 'x', cost: 1, price: 2.5, visual: 'coffee', createdAt: '', ...extra });
const cartItem = (productId: string | null, quantity: number): CartItem =>
  ({ productId, name: 'n', unitPrice: 1, unitCost: 0, quantity });

/** Fake Supabase: records requests, serves auth / entries / items / rpc. */
function fakeSupabase(opts: { entries?: any[]; items?: any[]; authStatus?: number; rpcResult?: string } = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  let auths = 0;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith('/functions/v1/telegram-auth')) {
      auths++;
      return opts.authStatus ? new Response('x', { status: opts.authStatus }) : Response.json({ access_token: `tok${auths}`, expires_in: 3600 });
    }
    if (url.includes('/rest/v1/voice_entries')) return Response.json(opts.entries ?? []);
    if (url.includes('/rest/v1/items')) return Response.json(opts.items ?? []);
    if (url.endsWith('/rest/v1/rpc/voice_resolve_in_app')) return Response.json(opts.rpcResult ?? 'edited');
    return new Response('?', { status: 500 });
  };
  return { fetchImpl, calls, auths: () => auths };
}
const entry = (over: any = {}) => ({ status: 'draft', parsed: { payment: 'cash', lines: [{ itemId: I1, qty: 2 }, { itemId: I2, qty: 1 }] }, ...over });
const items = [{ id: I1, name: 'Iced Coffee' }, { id: I2, name: 'Croissant' }];

test('supabaseConfig needs both vars', () => {
  assert.equal(supabaseConfig({}), null);
  assert.equal(supabaseConfig({ VITE_SUPABASE_URL: 'https://a.co' }), null);
  assert.deepEqual(supabaseConfig({ VITE_SUPABASE_URL: 'https://a.co/', VITE_SUPABASE_ANON_KEY: 'k' }), { url: 'https://a.co', anonKey: 'k' });
});

test('fetchVoiceDraft: signs in with initData, then reads the entry and the item names', async () => {
  const f = fakeSupabase({ entries: [entry()], items });
  const d = await fetchVoiceDraft(cfg, 'INIT-DATA', E1, f.fetchImpl);
  assert.deepEqual(d, { entryId: E1, payment: 'cash', lines: [{ name: 'Iced Coffee', qty: 2 }, { name: 'Croissant', qty: 1 }] });
  assert.equal(f.calls[0].url, 'https://proj.supabase.co/functions/v1/telegram-auth');
  assert.deepEqual(JSON.parse(String(f.calls[0].init!.body)), { initData: 'INIT-DATA' });
  assert.match(f.calls[1].url, new RegExp(`/rest/v1/voice_entries\\?id=eq\\.${E1}&select=status,parsed$`));
  assert.equal((f.calls[1].init!.headers as any).Authorization, 'Bearer tok1');
  assert.equal((f.calls[1].init!.headers as any).apikey, 'anon');
  assert.match(f.calls[2].url, new RegExp(`/rest/v1/items\\?id=in\\.\\(${I1},${I2}\\)&select=id,name$`));
  assert.equal(f.auths(), 1, 'one sign-in for the whole sequence');
});

test('fetchVoiceDraft: missing / already-resolved / backend down / bad id', async () => {
  await assert.rejects(fetchVoiceDraft(cfg, 'x', E1, fakeSupabase({ entries: [] }).fetchImpl), (e: VoiceDraftError) => e.code === 'not_found');
  await assert.rejects(fetchVoiceDraft(cfg, 'x', E1, fakeSupabase({ entries: [entry({ status: 'confirmed' })] }).fetchImpl), (e: VoiceDraftError) => e.code === 'not_draft');
  await assert.rejects(fetchVoiceDraft(cfg, 'x', E1, fakeSupabase({ authStatus: 401 }).fetchImpl), (e: VoiceDraftError) => e.code === 'unavailable');
  const f = fakeSupabase();
  await assert.rejects(fetchVoiceDraft(cfg, 'x', "1' or '1'='1", f.fetchImpl), (e: VoiceDraftError) => e.code === 'not_found');
  assert.equal(f.calls.length, 0, 'an invalid id never reaches the network');
});

test('fetchVoiceDraft: only real UUIDs are put in the items query', async () => {
  const evil = entry({ parsed: { lines: [{ itemId: `${I1}),select=*&x=(`, qty: 1 }, { itemId: I2, qty: 3 }] } });
  const f = fakeSupabase({ entries: [evil], items: [items[1]] });
  const d = await fetchVoiceDraft(cfg, 'x', E1, f.fetchImpl);
  assert.match(f.calls[2].url, new RegExp(`items\\?id=in\\.\\(${I2}\\)&select=id,name$`));
  assert.deepEqual(d.lines, [{ name: 'Croissant', qty: 3 }]);
});

test('resolveVoiceEntry reuses the token, and re-signs-in after it expires', async () => {
  const f = fakeSupabase({ entries: [entry()], items, rpcResult: 'edited' });
  await fetchVoiceDraft(cfg, 'INIT', E1, f.fetchImpl);
  assert.equal(await resolveVoiceEntry(E1, true, f.fetchImpl), 'edited');
  assert.equal(f.auths(), 1, 'token reused');
  const last = f.calls.at(-1)!;
  assert.equal(last.url, 'https://proj.supabase.co/rest/v1/rpc/voice_resolve_in_app');
  assert.deepEqual(JSON.parse(String(last.init!.body)), { p_entry_id: E1, p_corrected: true });

  const realNow = Date.now;
  Date.now = () => realNow() + 2 * 3600_000;                     // token (1 h) is now expired
  try { await resolveVoiceEntry(E1, false, f.fetchImpl); } finally { Date.now = realNow; }
  assert.equal(f.auths(), 2, 'signed in again with the stored initData');
  assert.equal((f.calls.at(-1)!.init!.headers as any).Authorization, 'Bearer tok2');
});

test('mapDraftToProducts: by name or Khmer name, ignores case/space/archived, merges, reports the rest', () => {
  const products = [
    product('p1', 'Iced coffee'), product('p2', 'Croissant', { nameKm: 'ក្រូសង់' }), product('p3', 'Old Tea', { archived: true }),
    product('p4', 'Noodle Soup'),
  ];
  const draft: VoiceDraft = { entryId: E1, payment: null, lines: [
    { name: '  ICED  Coffee ', qty: 2 }, { name: 'ក្រូសង់', qty: 1 }, { name: 'Old Tea', qty: 1 }, { name: 'Fried Rice', qty: 4 }, { name: 'iced coffee', qty: 1 },
  ] };
  const m = mapDraftToProducts(draft, products);
  assert.deepEqual(m.matched.map((x) => [x.product.id, x.qty]), [['p1', 3], ['p2', 1]]);
  assert.deepEqual(m.unmapped, [{ name: 'Old Tea', qty: 1 }, { name: 'Fried Rice', qty: 4 }]);
  assert.deepEqual(toCartDraft(draft, m), { entryId: E1, expected: [{ productId: 'p1', qty: 3 }, { productId: 'p2', qty: 1 }], hadUnmapped: true, payment: null });
});

test('draftMatchesSale: unchanged vs corrected', () => {
  const d: VoiceCartDraft = { entryId: E1, expected: [{ productId: 'p1', qty: 2 }, { productId: 'p2', qty: 1 }], hadUnmapped: false, payment: 'cash' };
  assert.equal(draftMatchesSale(d, [cartItem('p1', 2), cartItem('p2', 1)], 'cash'), true, 'same');
  assert.equal(draftMatchesSale(d, [cartItem('p2', 1), cartItem('p1', 2)], 'cash'), true, 'order does not matter');
  assert.equal(draftMatchesSale(d, [cartItem('p1', 1), cartItem('p1', 1), cartItem('p2', 1)], 'cash'), true, 'split lines add up');
  assert.equal(draftMatchesSale(d, [cartItem('p1', 3), cartItem('p2', 1)], 'cash'), false, 'quantity changed');
  assert.equal(draftMatchesSale(d, [cartItem('p1', 2)], 'cash'), false, 'line removed');
  assert.equal(draftMatchesSale(d, [cartItem('p1', 2), cartItem('p2', 1), cartItem('p9', 1)], 'cash'), false, 'line added');
  assert.equal(draftMatchesSale(d, [cartItem('p1', 2), cartItem('p2', 1), cartItem(null, 1)], 'cash'), false, 'quick-sale line added');
  assert.equal(draftMatchesSale(d, [cartItem('p1', 2), cartItem('p2', 1)], 'khqr'), false, 'heard cash, owner chose KHQR');
  assert.equal(draftMatchesSale({ ...d, payment: null }, [cartItem('p1', 2), cartItem('p2', 1)], 'khqr'), true, 'payment not heard: no opinion');
  assert.equal(draftMatchesSale({ ...d, payment: 'other' }, [cartItem('p1', 2), cartItem('p2', 1)], 'khqr'), true, '"other" has no local equivalent');
  assert.equal(draftMatchesSale({ ...d, hadUnmapped: true }, [cartItem('p1', 2), cartItem('p2', 1)], 'cash'), false, 'a line was missing from the draft');
});
