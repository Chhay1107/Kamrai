import { safeEqual } from '../_shared/jwt.ts';
import { json, rpc, type Env, type FetchLike } from '../_shared/http.ts';
import { formatReport, type Lang, type ShopReport } from '../_shared/report.ts';

/**
 * Called by pg_cron (14:00 UTC = 21:00 Asia/Phnom_Penh) with the service role key.
 * Optional body { "date": "YYYY-MM-DD" } re-sends a past day; default = today in Phnom Penh.
 * Shops without sales on that day are not in the payload (filtered in SQL), so nobody is messaged.
 */
export async function handleNightlyReport(req: Request, env: Env, fetchImpl: FetchLike = fetch): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.TELEGRAM_BOT_TOKEN) {
    console.error('nightly-report: missing server configuration');
    return json({ error: 'server_misconfigured' }, 500);
  }
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!safeEqual(bearer, env.SUPABASE_SERVICE_ROLE_KEY)) return json({ error: 'unauthorized' }, 401);

  let date: string | undefined;
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.date !== undefined) {
      if (typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) return json({ error: 'bad_date' }, 400);
      date = body.date;
    }
  } catch { /* empty body is fine */ }

  let shops: ShopReport[];
  try {
    shops = await rpc<ShopReport[]>(env, fetchImpl, 'nightly_report_payload', date ? { p_date: date } : {});
  } catch (err) {
    console.error('nightly-report: payload failed:', err instanceof Error ? err.message : err);
    return json({ error: 'payload_failed' }, 500);
  }

  let sent = 0;
  const failed: { shop_id: string; telegram_id: number; error: string }[] = [];
  for (const shop of shops) {
    for (const rcpt of shop.recipients) {
      const text = formatReport(shop, rcpt.language as Lang);
      try {
        const res = await fetchImpl(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: rcpt.telegram_id, text, disable_web_page_preview: true }),
        });
        if (!res.ok) throw new Error(`telegram ${res.status}`);
        sent++;
      } catch (err) {
        // never log the URL (it contains the bot token)
        failed.push({ shop_id: shop.shop_id, telegram_id: rcpt.telegram_id, error: err instanceof Error ? err.message : 'error' });
      }
    }
  }
  console.log(`nightly-report: shops=${shops.length} sent=${sent} failed=${failed.length}`);
  return json({ shops: shops.length, sent, failed });
}
