// Bot main menu: the bot's read-only access to the owner's figures (bot_menu) and the language switch.
// Service role ONLY for these two bot functions; the shop is found in SQL from the Telegram user id.
import { createClient } from '@supabase/supabase-js';

const fail = code => Object.assign(new Error(code), { code });

export function createSupabaseMenuStore({ url, serviceKey }) {
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Supabase error messages may include SQL details: keep a fixed code only.
  const rpc = async (name, args) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw fail('database_unavailable');
    return data;
  };
  return {
    menu: (telegramId, view) => rpc('bot_menu', { p_telegram_id: telegramId, p_view: view }),
    setLanguage: (telegramId, language) => rpc('bot_set_language', { p_telegram_id: telegramId, p_language: language }),
  };
}
