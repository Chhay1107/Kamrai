// Acceptance check on the real handler, with a fake network and an invented token.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleNightlyReport } from '../supabase/functions/nightly-report/handler.ts';

test('Telegram transport errors do not persist or return the bot-token URL', async () => {
  const env = { SUPABASE_URL: 'https://isolated.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-service-key', TELEGRAM_BOT_TOKEN: 'FAKE_PILOT_TOKEN_ONLY' };
  const marks: unknown[] = [];
  const fakeFetch = async (url: string, init?: RequestInit) => {
    if (url.endsWith('/digest_due')) return Response.json([{
      shop_id: 'test-shop', shop_name: 'Isolated test', date: '2026-12-12', summary: [], reviewed: false,
      top_items: [], low_stock: [], cash_closing: null, recipients: [{ telegram_id: 1001, language: 'en' }],
    }]);
    if (url.endsWith('/digest_claim')) return Response.json(true);
    if (url.endsWith('/digest_mark')) { marks.push(JSON.parse(String(init?.body))); return new Response(null, { status: 204 }); }
    if (url.startsWith('https://api.telegram.org/')) throw new Error(`Transport failed for ${url}`);
    throw new Error('unexpected fake request');
  };
  const request = new Request('https://isolated.test/nightly-report', {
    method: 'POST', headers: { Authorization: 'Bearer fake-service-key' }, body: '{}',
  });
  const response = await handleNightlyReport(request, env, fakeFetch);
  const body = await response.json();
  assert.ok(!JSON.stringify({ body, marks }).includes(env.TELEGRAM_BOT_TOKEN), 'raw transport error exposes the bot token in the response or digest_mark payload');
});
