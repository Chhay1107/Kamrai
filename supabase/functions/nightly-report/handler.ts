import { safeEqual } from '../_shared/jwt.ts';
import { json, rpc, type Env, type FetchLike } from '../_shared/http.ts';
import { digestTarget, formatReport, openLabel, type Lang, type ShopReport } from '../_shared/report.ts';

/**
 * Daily digest. pg_cron calls this every hour (service role key); digest_due() returns the shops whose
 * Phnom Penh report_hour is now, that are not muted, not yet sent today, and were active recently.
 * Each shop is claimed atomically (digest_claim) before sending, so concurrent runs send at most once;
 * a failed shop is retried on the next hourly run, at most 3 attempts per day. Owners only.
 * Optional body { "date": "YYYY-MM-DD" } re-sends that day by hand (ignores hour and the sent marker, never mutes).
 * A Telegram timeout after delivery can still duplicate a message (sendMessage has no idempotency key).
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
  const force = date !== undefined;

  let shops: ShopReport[];
  try {
    shops = await rpc<ShopReport[]>(env, fetchImpl, 'digest_due', force ? { p_date: date, p_force: true } : {});
  } catch (err) {
    console.error('nightly-report: payload failed:', err instanceof Error ? err.message : err);
    return json({ error: 'payload_failed' }, 500);
  }

  const appUrl = /^https:\/\/[^/\s]+/.test(env.PUBLIC_APP_URL ?? '') ? env.PUBLIC_APP_URL!.replace(/\/$/, '') : '';
  let sent = 0, skipped = 0;
  const failed: { shop_id: string; telegram_id: number; error: string }[] = [];
  for (const shop of shops) {
    let claimed = false;
    try {
      claimed = await rpc<boolean>(env, fetchImpl, 'digest_claim', { p_shop_id: shop.shop_id, p_date: shop.date, p_force: force });
    } catch (err) {
      failed.push({ shop_id: shop.shop_id, telegram_id: 0, error: 'claim_failed' });
      continue;
    }
    if (!claimed) { skipped++; continue; }

    let shopSent = 0, lastError = '';
    for (const rcpt of shop.recipients) {
      const lang = (rcpt.language === 'km' ? 'km' : 'en') as Lang;
      const target = digestTarget(shop);
      try {
        const res = await fetchImpl(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: rcpt.telegram_id, text: formatReport(shop, lang), disable_web_page_preview: true,
            ...(appUrl ? { reply_markup: { inline_keyboard: [[{ text: openLabel(lang), web_app: { url: `${appUrl}/?go=${encodeURIComponent(target)}` } }]] } } : {}),
          }),
        });
        if (!res.ok) { lastError = `telegram_${res.status}`; }
        else { sent++; shopSent++; continue; }
      } catch {
        // B5: never copy a transport error: it can contain the request URL, which holds the bot token.
        lastError = 'transport_error';
      }
      failed.push({ shop_id: shop.shop_id, telegram_id: rcpt.telegram_id, error: lastError });
    }
    try {
      await rpc(env, fetchImpl, 'digest_mark', { p_shop_id: shop.shop_id, p_date: shop.date, p_sent: shopSent > 0, p_error: lastError || null });
    } catch { /* the claim already counted this attempt */ }
  }
  console.log(`nightly-report: shops=${shops.length} sent=${sent} skipped=${skipped} failed=${failed.length}`);
  return json({ shops: shops.length, sent, skipped, failed });
}
