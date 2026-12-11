// Process entry: node --env-file=.env src/voice/run.ts
// NOTE: Telegram allows ONE getUpdates consumer per bot token. Use a separate bot token (VOICE_BOT_TOKEN)
// for the pilot, or switch both bots to webhooks, otherwise this and the existing poller will fight.
import { createVoiceBot } from './bot.ts';
import { createSttProvider } from './stt.ts';
import { createSupabaseVoiceStore, telegramDownloader } from './store.ts';

const env = process.env;
const need = (k: string) => { const v = env[k]; if (!v) throw new Error(`${k} is not set`); return v; };
const token = env.VOICE_BOT_TOKEN || need('TELEGRAM_BOT_TOKEN');

const store = createSupabaseVoiceStore({
  url: need('SUPABASE_URL'), serviceKey: need('SUPABASE_SERVICE_ROLE_KEY'),
  anonKey: need('SUPABASE_ANON_KEY'), jwtSecret: need('JWT_SECRET'),
});
const holder: { bot?: ReturnType<typeof createVoiceBot> } = {};
const bot = createVoiceBot(token, {
  store,
  stt: createSttProvider(env),
  appUrl: env.PUBLIC_APP_URL || undefined,
  download: telegramDownloader(token, async (id) => (await holder.bot!.api.getFile(id)).file_path),
});
holder.bot = bot;
bot.catch((e) => console.error('voice bot error:', e.error instanceof Error ? e.error.message : 'unknown'));
await bot.start({ onStart: (me) => console.log(`voice bot @${me.username} running`) });
