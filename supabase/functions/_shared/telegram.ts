// Telegram Mini App initData verification.
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
// Pure Web Crypto: runs in Deno (Edge Functions) and Node.

export interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export type VerifyResult =
  | { ok: true; user: TelegramUser; authDate: number }
  | { ok: false; reason: 'missing_hash' | 'bad_signature' | 'expired' | 'from_future' | 'bad_auth_date' | 'bad_user' };

const enc = new TextEncoder();

async function hmacKey(keyData: Uint8Array | string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  const raw = typeof keyData === 'string' ? enc.encode(keyData) : keyData;
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export async function hmacSha256(key: Uint8Array | string, data: string): Promise<Uint8Array> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(key, 'sign'), enc.encode(data));
  return new Uint8Array(sig);
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(b: Uint8Array): string {
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Builds the string Telegram signs: all fields except `hash`, sorted by key, "key=value" joined by \n. */
export function dataCheckString(params: URLSearchParams): string {
  return [...params.entries()]
    .filter(([k]) => k !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

export async function verifyInitData(
  initData: string,
  botToken: string,
  opts: { nowMs?: number; maxAgeSeconds?: number } = {},
): Promise<VerifyResult> {
  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  const maxAge = opts.maxAgeSeconds ?? 24 * 60 * 60;

  const params = new URLSearchParams(initData);
  const hashHex = params.get('hash');
  const hash = hashHex ? hexToBytes(hashHex) : null;
  if (!hash) return { ok: false, reason: 'missing_hash' };

  // secret = HMAC_SHA256(key = "WebAppData", message = bot_token); signature = HMAC_SHA256(secret, dataCheckString)
  const secret = await hmacSha256('WebAppData', botToken);
  // subtle.verify compares in constant time.
  const valid = await crypto.subtle.verify(
    'HMAC', await hmacKey(secret, 'verify'), hash as BufferSource, enc.encode(dataCheckString(params)),
  );
  if (!valid) return { ok: false, reason: 'bad_signature' };

  // Only trust the payload after the signature checked out.
  const authDate = Number(params.get('auth_date'));
  if (!Number.isInteger(authDate) || authDate <= 0) return { ok: false, reason: 'bad_auth_date' };
  if (authDate > nowSec + 60) return { ok: false, reason: 'from_future' };
  if (nowSec - authDate > maxAge) return { ok: false, reason: 'expired' };

  try {
    const user = JSON.parse(params.get('user') ?? '') as TelegramUser;
    if (!Number.isSafeInteger(user?.id) || user.id <= 0) return { ok: false, reason: 'bad_user' };
    return { ok: true, user, authDate };
  } catch {
    return { ok: false, reason: 'bad_user' };
  }
}
