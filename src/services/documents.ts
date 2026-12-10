import type { ReportSnapshot } from './telegram';
import type { ReportPeriod } from '../utils/documents';

export async function downloadDocument(kind: 'invoice' | ReportPeriod, snapshot: ReportSnapshot, filename: string) {
  const response = await fetch(`/api/documents/${kind}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ snapshot }),
    signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('PDF unavailable');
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
