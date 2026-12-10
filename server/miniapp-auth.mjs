import { createHmac, timingSafeEqual } from 'node:crypto';

const denied = () => Object.assign(new Error('Open Kamrai again from Telegram to sign in.'), { status: 401, code: 'telegram_auth_invalid' });

/** Verify Telegram's signed launch data. Never authenticate initDataUnsafe. */
export function validateTelegramInitData(raw, botToken, now = new Date()) {
  if (!botToken || typeof raw !== 'string' || raw.length > 16384) throw denied();
  const params = new URLSearchParams(raw);
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length) throw denied();
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) throw denied();
  const check = [...params.entries()].filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(check).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) throw denied();
  const date = params.get('auth_date') || '';
  const age = now.getTime() / 1000 - Number(date);
  if (!/^\d+$/.test(date) || age < -30 || age > 600) throw denied();
  let user;
  try { user = JSON.parse(params.get('user') || 'null'); } catch { throw denied(); }
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || user.is_bot) throw denied();
  return { id: String(user.id), firstName: String(user.first_name || '').slice(0, 120),
    username: typeof user.username === 'string' ? user.username.slice(0, 64) : '',
    startParam: params.get('start_param') || '' };
}

export function matchesInvite(supplied, expected) {
  if (typeof supplied !== 'string' || typeof expected !== 'string' || expected.length < 12) return false;
  const a = createHmac('sha256', 'KamraiPilotInvite').update(supplied.trim()).digest();
  const b = createHmac('sha256', 'KamraiPilotInvite').update(expected).digest();
  return timingSafeEqual(a, b);
}
