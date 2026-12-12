// Isolated contract transport for Node HTTP acceptance. Supabase's signature check
// is simulated here; actual SQL ownership/financial/persistence checks run separately.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createStore } from '../server/store.mjs';
import { createApp } from '../server/index.mjs';
import { createPostgresDocuments } from '../server/postgres-documents.mjs';
import { signJwtHS256 } from '../supabase/functions/_shared/jwt.ts';
export const SHOP = '00000000-0000-0000-0000-0000000000a2';
export const SALE = '15000000-0000-0000-0000-000000000001';
const OWNER = '00000000-0000-0000-0000-0000000000a1';
const KEY = 'isolated-document-test-key-only';
export function sqlFixtures() {
  const out = execFileSync('python3', ['e2e/pilot-b1-backend-acceptance.py'], { encoding: 'utf8' });
  const line = out.split('\n').find(l => l.startsWith('# B1_DOCUMENT_FIXTURE '));
  if (!line) throw new Error('SQL document fixture missing');
  console.log(out.split('\n').find(l => l.startsWith('# SQL tests:')));
  return JSON.parse(line.slice('# B1_DOCUMENT_FIXTURE '.length));
}
export async function documentHarness(fixtures) {
  const calls = [];
  const service = createPostgresDocuments({ url: 'https://isolated.supabase.test', anonKey: 'test-anon-key', fetchImpl: async (url, request) => {
    calls.push({ url: String(url), ...request });
    const unauthorized = () => new Response('{}', { status: 401 });
    const token = request.headers.authorization?.replace(/^Bearer /, '') ?? '';
    const parts = token.split('.');
    if (parts.length !== 3) return unauthorized();
    const expected = createHmac('sha256', KEY).update(`${parts[0]}.${parts[1]}`).digest();
    const actual = Buffer.from(parts[2], 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return unauthorized();
    let claims;
    try { claims = JSON.parse(Buffer.from(parts[1], 'base64url')); } catch { return unauthorized(); }
    if (claims.role !== 'authenticated' || claims.exp <= Date.now() / 1000) return unauthorized();
    const args = JSON.parse(request.body);
    if (claims.sub !== OWNER || args.p_shop_id !== SHOP) return new Response('{}', { status: 403 });
    if (args.p_kind === 'invoice' && args.p_sale_id !== SALE) return new Response('{}', { status: 400 });
    return Response.json(fixtures[args.p_kind]);
  } });
  const store = createStore(':memory:');
  const server = createApp({ store, bot: { status: () => ({ ready: false }) }, miniAppOnly: true, postgresDocuments: service, publicAppUrl: 'https://kamrai.example' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { calls, store, base: `http://127.0.0.1:${server.address().port}`,
    token: (claims = {}) => signJwtHS256({ sub: OWNER, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, ...claims }, KEY),
    close: async () => { await new Promise(resolve => server.close(resolve)); store.close(); } };
}
