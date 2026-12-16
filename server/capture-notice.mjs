// Capture to Entries: the "saved" message after the owner confirms a notebook page in the Mini App.
// The owner's own Supabase session goes to capture_notice unchanged (SQL checks ownership and sends the
// notice at most once); the chat id comes back from SQL, never from the client. No service key here.
const fail = (message, status) => Object.assign(new Error(message), { status });
export const CAPTURE_NOTIFY_PATH = /^\/api\/capture\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/notify$/i;

export function createCaptureNotice({ url, anonKey, fetchImpl = fetch }) {
  if (!url || !anonKey) return null;
  const endpoint = new URL('/rest/v1/rpc/capture_notice', url);
  if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(endpoint.hostname))) {
    throw new Error('Supabase URL must use HTTPS.');
  }
  return async (credential, importId) => {
    if (!credential) throw fail('not_authenticated', 401);
    let response;
    try {
      response = await fetchImpl(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { apikey: anonKey, authorization: `Bearer ${credential}`, 'content-type': 'application/json' },
        body: JSON.stringify({ p_import_id: importId }) });
    } catch { throw fail('capture_service_unavailable', 503); }
    if (!response.ok) {
      // Upstream text may contain SQL details: fixed codes only.
      const text = await response.text().catch(() => '');
      if (response.status === 401) throw fail('not_authenticated', 401);
      if (response.status === 403 || /not_the_owner/.test(text)) throw fail('not_the_owner', 403);
      if (/import_not_saved/.test(text)) throw fail('import_not_saved', 409);
      if (/import_not_found/.test(text)) throw fail('import_not_found', 404);
      throw fail('capture_service_unavailable', 503);
    }
    let data;
    try { data = await response.json(); } catch { throw fail('capture_service_unavailable', 503); }
    if (!data || typeof data.already !== 'boolean') throw fail('capture_service_unavailable', 503);
    if (!data.already && (data.import_id !== importId || !data.result || !/^\d+$/.test(String(data.recipient_telegram_id ?? '')))) {
      throw fail('capture_service_unavailable', 503);
    }
    return data;
  };
}
