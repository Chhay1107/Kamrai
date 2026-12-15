import type { ReportSnapshot } from './telegram';
import type { ReportPeriod } from '../utils/documents';
import { miniAppCredential, getMiniApp, flushAccount } from './miniapp';

export async function downloadDocument(kind: 'invoice' | ReportPeriod, snapshot: ReportSnapshot, filename: string) {
  const credential = miniAppCredential();
  if (credential) await flushAccount();
  const app = getMiniApp();
  const response = await fetch(`/api/documents/${kind}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(credential ? { Authorization: `Bearer ${credential}` } : {}) },
    body: JSON.stringify(credential ? { saleId: kind === 'invoice' ? snapshot.sales[0]?.id : undefined, nativeDownload: Boolean(app) } : { snapshot }),
    signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('PDF unavailable');
  if (app && credential) {
    const file = await response.json() as { url: string; filename: string };
    if (app.downloadFile && app.isVersionAtLeast('8.0')) app.downloadFile({ url: file.url, file_name: filename });
    else app.openLink(file.url);
    return;
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.replace(/[^A-Za-z0-9_.-]/g, '-');
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Connected (Postgres) shops: the server builds the PDF from saved records and settings; only ids/date are sent. */
export async function downloadOwnerDocument(kind: 'invoice' | 'daily' | 'weekly', input: { shopId: string; saleId?: string; date?: string }, token: string | null, filename: string) {
  if (!token) throw new Error('not_authenticated');
  const app = getMiniApp();
  const response = await fetch(`/api/documents/${kind}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ ...input, nativeDownload: Boolean(app) }), signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(response.status === 401 ? 'not_authenticated' : response.status === 403 ? 'not_the_owner' : 'network');
  // The server answers with a short-lived link only when it has an HTTPS public URL; otherwise with the PDF itself.
  if (app && response.headers.get('content-type')?.includes('application/json')) {
    const file = await response.json() as { url: string; filename: string };
    if (app.downloadFile && app.isVersionAtLeast('8.0')) app.downloadFile({ url: file.url, file_name: filename });
    else app.openLink(file.url);
    return;
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url; link.download = filename.replace(/[^A-Za-z0-9_.-]/g, '-');
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Cloud shop: the server renders the report PDF from PostgreSQL and sends it to the signed-in owner's Telegram chat. */
export async function sendOwnerReport(kind: 'daily' | 'weekly', input: { shopId: string; date?: string }, token: string | null) {
  if (!token) throw new Error('not_authenticated');
  const response = await fetch(`/api/documents/${kind}/telegram`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(input), signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(response.status === 401 ? 'not_authenticated' : response.status === 403 ? 'not_the_owner' : 'network');
}
