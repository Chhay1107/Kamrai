// Supabase implementation of VoiceStore + the Telegram audio downloader + the process entry point helpers.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { signJwtHS256 } from '../../supabase/functions/_shared/jwt.ts';
import type { DownloadedAudio, StoredDraft, VoiceContext, VoiceEntryRow, VoiceStore } from './bot.ts';

export interface StoreEnv { url: string; serviceKey: string; anonKey: string; jwtSecret: string }

export function createSupabaseVoiceStore(env: StoreEnv): VoiceStore {
  const admin: SupabaseClient = createClient(env.url, env.serviceKey, { auth: { persistSession: false } });
  const orThrow = <T>(r: { data: T | null; error: { message: string } | null }): T => {
    if (r.error) throw new Error(r.error.message);
    return r.data as T;
  };
  return {
    async context(telegramId) {
      return orThrow(await admin.rpc('voice_context', { p_telegram_id: telegramId })) as VoiceContext | null;
    },
    async createDraft(a) {
      return orThrow(await admin.rpc('voice_create_draft', {
        p_user_id: a.userId, p_shop_id: a.shopId, p_transcript: a.transcript, p_parsed: a.parsed as unknown as Record<string, unknown>,
        p_stt_provider: a.sttProvider, p_audio_ms: a.audioMs,
      })) as string;
    },
    async getEntry(id) {
      return orThrow(await admin.from('voice_entries').select('id, shop_id, user_id, sale_id, status, parsed, transcript').eq('id', id).maybeSingle()) as unknown as VoiceEntryRow | null;
    },
    async createSale(userId, args) {
      // Same create_sale function the Mini App calls, executed as the owner (short-lived JWT) so SQL checks membership.
      const now = Math.floor(Date.now() / 1000);
      const jwt = await signJwtHS256({ aud: 'authenticated', role: 'authenticated', sub: userId, iat: now, exp: now + 120 }, env.jwtSecret);
      const asUser = createClient(env.url, env.anonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${jwt}` } } });
      orThrow(await asUser.rpc('create_sale', args));
    },
    async completeEntry(entryId, saleId) {
      return orThrow(await admin.rpc('voice_complete_entry', { p_entry_id: entryId, p_sale_id: saleId })) as string;
    },
    async cancelEntry(entryId) {
      return orThrow(await admin.rpc('voice_cancel_entry', { p_entry_id: entryId })) as string;
    },
  };
}

/** Downloads a voice note into memory only (never to disk). dispose() overwrites the bytes. */
export function telegramDownloader(token: string, getFilePath: (fileId: string) => Promise<string | undefined>, fetchImpl: typeof fetch = fetch) {
  return async (fileId: string): Promise<DownloadedAudio> => {
    const path = await getFilePath(fileId);
    if (!path) throw new Error('no file path');
    let res: Response;
    try { res = await fetchImpl(`https://api.telegram.org/file/bot${token}/${path}`, { signal: AbortSignal.timeout(20_000) }); }
    catch { throw new Error('download failed (transport)'); }                // never rethrow: the error may carry the URL/token
    if (!res.ok) throw new Error(`download failed (${res.status})`);             // no URL in the message: it holds the token
    const data = new Uint8Array(await res.arrayBuffer());
    return { data, mimeType: 'audio/ogg', dispose: () => { data.fill(0); } };
  };
}
