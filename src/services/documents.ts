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
