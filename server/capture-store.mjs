// Capture to Entries: the bot's database and file access.
// Uses the Supabase service role ONLY for the capture_* bot functions (granted to service_role alone) and the
// private capture-photos bucket. It never writes sales or expenses: those go through capture_save as the owner.
import { createClient } from '@supabase/supabase-js';

const fail = code => Object.assign(new Error(code), { code });

export function createSupabaseCaptureStore({ url, serviceKey }) {
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Supabase error messages may include SQL details: keep fixed codes only.
  const rpc = async (name, args) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw fail(/not_the_owner/.test(error.message) ? 'not_the_owner' : 'database_unavailable');
    return data;
  };
  return {
    context: telegramId => rpc('capture_context', { p_telegram_id: telegramId }),
    begin: ({ userId, shopId, fileUniqueId, sha256 }) =>
      rpc('capture_begin', { p_user_id: userId, p_shop_id: shopId, p_file_unique_id: fileUniqueId, p_sha256: sha256 }),
    async uploadPhoto(path, bytes) {
      const { error } = await admin.storage.from('capture-photos').upload(path, bytes, { contentType: 'image/jpeg', upsert: true });
      if (error) throw fail('storage_unavailable');
    },
    setPhoto: (importId, path) => rpc('capture_set_photo', { p_import_id: importId, p_path: path }),
    finish: ({ importId, status, extracted, model, usage, errorCode }) => rpc('capture_finish', {
      p_import_id: importId, p_status: status, p_extracted: extracted, p_model: model, p_usage: usage, p_error_code: errorCode }),
  };
}

/** Downloads a Telegram photo into memory (never to disk). Errors never carry the URL: it holds the bot token. */
export function telegramPhotoDownloader(token, api, fetchImpl = fetch, maxBytes = 5 * 1024 * 1024) {
  return async fileId => {
    const file = await api('getFile', { file_id: fileId });
    if (!file?.file_path || file.file_size > maxBytes) throw fail('photo_unavailable');
    let response;
    try {
      response = await fetchImpl(`https://api.telegram.org/file/bot${token}/${file.file_path}`, { signal: AbortSignal.timeout(20000) });
    } catch { throw fail('photo_download_failed'); }
    if (!response.ok) throw fail('photo_download_failed');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > maxBytes) { bytes.fill(0); throw fail('photo_unavailable'); }
    return bytes;
  };
}
