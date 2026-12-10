import { signJwtHS256 } from '../_shared/jwt.ts';
import { corsHeaders, json, rpc, type Env, type FetchLike } from '../_shared/http.ts';
import { verifyInitData } from '../_shared/telegram.ts';

const TOKEN_TTL_SECONDS = 60 * 60;

interface LoginResult { user_id: string; is_new: boolean; language: string; shop_ids: string[] }

/** POST { initData } -> { access_token, expires_in, user, shop_ids }. */
export async function handleTelegramAuth(
  req: Request,
  env: Env,
  fetchImpl: FetchLike = fetch,
  nowMs: number = Date.now(),
): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const botToken = env.TELEGRAM_BOT_TOKEN;
  const jwtSecret = env.JWT_SECRET ?? env.SUPABASE_JWT_SECRET;
  if (!botToken || !jwtSecret || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('telegram-auth: missing server configuration');
    return json({ error: 'server_misconfigured' }, 500);
  }

  let initData: unknown;
  try { initData = (await req.json())?.initData; } catch { return json({ error: 'bad_request' }, 400); }
  if (typeof initData !== 'string' || initData.length === 0 || initData.length > 4096) {
    return json({ error: 'bad_request' }, 400);
  }

  const maxAge = Number(env.INIT_DATA_MAX_AGE_SECONDS) || 24 * 60 * 60;
  const verified = await verifyInitData(initData, botToken, { nowMs, maxAgeSeconds: maxAge });
  if (!verified.ok) {
    return json({ error: 'invalid_init_data', reason: verified.reason }, 401);
  }
  const tg = verified.user;

  try {
    // 1. existing user?
    let userId = await rpc<string | null>(env, fetchImpl, 'find_app_user', { p_telegram_id: tg.id });

    // 2. first login: create the auth user (email is a placeholder, never used to sign in)
    if (!userId) {
      const res = await fetchImpl(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: `tg${tg.id}@telegram.kamrai.invalid`,
          email_confirm: true,
          user_metadata: { telegram_id: tg.id },
        }),
      });
      if (res.ok) {
        userId = ((await res.json()) as { id: string }).id;
      } else if (res.status === 422) {
        // email already exists: a concurrent first login won the race. Use their user.
        userId = await rpc<string | null>(env, fetchImpl, 'find_app_user', { p_telegram_id: tg.id });
      }
      if (!userId) throw new Error(`could not create auth user (${res.status})`);
    }

    // 3. upsert the app_users row (idempotent) and read shops/language
    const login = await rpc<LoginResult>(env, fetchImpl, 'telegram_login', {
      p_telegram_id: tg.id,
      p_first_name: tg.first_name ?? null,
      p_username: tg.username ?? null,
      p_language_code: tg.language_code ?? null,
      p_user_id: userId,
    });

    // 4. mint the session JWT (what Supabase / PostgREST / RLS see as auth.uid())
    const iat = Math.floor(nowMs / 1000);
    const exp = iat + TOKEN_TTL_SECONDS;
    const accessToken = await signJwtHS256({
      aud: 'authenticated',
      role: 'authenticated',
      sub: login.user_id,
      iat,
      exp,
      app_metadata: { provider: 'telegram' },
      user_metadata: { telegram_id: tg.id },
    }, jwtSecret);

    return json({
      access_token: accessToken,
      token_type: 'bearer',
      expires_in: TOKEN_TTL_SECONDS,
      expires_at: exp,
      user: { id: login.user_id, telegram_id: tg.id, first_name: tg.first_name ?? null, language: login.language },
      is_new: login.is_new,
      shop_ids: login.shop_ids,
    });
  } catch (err) {
    console.error('telegram-auth failed:', err instanceof Error ? err.message : err);
    return json({ error: 'login_failed' }, 500);
  }
}
