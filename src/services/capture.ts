// Capture to Entries: asks the Railway server to send the "saved" message to the owner's Telegram chat.
// The server forwards the owner's session to capture_notice, which sends it at most once.
export async function notifyCaptureSaved(importId: string, token: string | null): Promise<{ sent: boolean }> {
  if (!token) throw new Error('not_authenticated');
  const response = await fetch(`/api/capture/${encodeURIComponent(importId)}/notify`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: '{}', signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(response.status === 401 ? 'not_authenticated' : response.status === 403 ? 'not_the_owner' : 'network');
  const body = await response.json() as { sent?: boolean };
  return { sent: body.sent === true };
}
