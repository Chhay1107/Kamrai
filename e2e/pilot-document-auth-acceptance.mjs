// Diagnostic for the hosted PDF boundary. Isolated SQLite and invented credentials;
// no Telegram transport or external database. Exit 1 means PDF acceptance is blocked.
// The current server has no Postgres-JWT verifier configuration at all. When Claude
// agrees that contract, configure its isolated signing key here before closing this gate.
import { createApp } from '../server/index.mjs';
import { createStore } from '../server/store.mjs';
import { snapshot } from '../server/fixtures.mjs';
import { signJwtHS256 } from '../supabase/functions/_shared/jwt.ts';

const store = createStore(':memory:');
const server = createApp({ store, bot: { status: () => ({ ready: false }) }, miniAppOnly: true });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  const token = await signJwtHS256({ sub: '00000000-0000-4000-8000-000000000001',
    role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 }, 'isolated-test-secret-only');
  for (const kind of ['invoice', 'daily']) {
    const data = snapshot();
    if (kind === 'invoice') data.sales = data.sales.slice(0, 1);
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/documents/${kind}`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ snapshot: data }),
    });
    const passed = response.status === 200 && response.headers.get('content-type')?.startsWith('application/pdf');
    console.log(`${passed ? 'PASS' : 'FAIL'} ${kind}: expected authenticated PDF (200); actual ${response.status}`);
    if (!passed) process.exitCode = 1;
    await response.arrayBuffer();
  }
} finally { await new Promise(resolve => server.close(resolve)); store.close(); }
