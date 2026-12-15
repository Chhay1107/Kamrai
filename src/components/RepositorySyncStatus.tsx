import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { FailedDraft } from '../data/repository';
import { experience, writeError } from '../i18n/profitExperience';
import { BottomSheet, Button, ConfirmDialog } from './ui';

export function RepositorySyncStatus() {
  const { shop, repositoryStatus, retryRepository, failedDrafts, resolveFailedDraft } = useApp();
  const copy = experience(shop.language);
  const [open, setOpen] = useState(false);
  const [remove, setRemove] = useState<FailedDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Quiet when all is saved. Confirm "synced" briefly only after recovering from pending/failed.
  const troubled = useRef(false);
  const [recovered, setRecovered] = useState(false);
  useEffect(() => {
    if (repositoryStatus === 'pending' || repositoryStatus === 'failed') { troubled.current = true; setRecovered(false); return; }
    if (repositoryStatus === 'saved' && troubled.current) {
      troubled.current = false; setRecovered(true);
      const timer = setTimeout(() => setRecovered(false), 4000);
      return () => clearTimeout(timer);
    }
  }, [repositoryStatus]);
  const run = async (draft: FailedDraft, discard: boolean) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await resolveFailedDraft(draft, discard); setRemove(null); setOpen(false); }
    catch (e) { setError(writeError(e, shop.language)); }
    finally { setBusy(false); }
  };
  if (repositoryStatus === 'saving' && !failedDrafts.length) return <p role="status" className="pointer-events-none absolute top-2 right-3 z-40 rounded-full bg-scrim/80 px-3 py-1 text-[12px] font-semibold text-white">{copy.saving}</p>;
  if (repositoryStatus === 'saved' && !failedDrafts.length && !recovered) return null;
  return <div className={`shrink-0 border-b px-4 py-2 text-[13px] leading-[1.6] ${repositoryStatus === 'saved' ? 'border-brand-soft bg-brand-soft text-brand-strong' : repositoryStatus === 'failed' ? 'border-loss-line bg-loss-soft text-loss-strong' : 'border-warn-line bg-warn-soft text-warn'}`}>
    <p role="status">{repositoryStatus === 'saving' ? copy.saving : repositoryStatus === 'pending' ? copy.pending : repositoryStatus === 'failed' ? copy.failed : copy.saved}</p>
    {repositoryStatus !== 'saved' && <button className="min-h-11 underline font-semibold" onClick={() => { void retryRepository(); }}>{copy.retry}</button>}
    {failedDrafts.length > 0 && <button className="min-h-11 ml-3 underline font-semibold" onClick={() => setOpen(true)}>{copy.reviewFailed}</button>}
    <BottomSheet open={open} title={copy.reviewFailed} onClose={() => { if (!busy) setOpen(false); }}>
      {error && <p role="alert" className="text-sm text-loss-strong">{error}</p>}
      <div className="space-y-4">{failedDrafts.map(draft => <section key={draft.id} className="space-y-2 rounded-xl border border-line p-3 text-sm">
        <p className="break-words font-semibold">{draft.description}</p><p>{writeError(new Error(draft.error), shop.language)}</p>
        <Button disabled={busy} onClick={() => { void run(draft, false); }}>{copy.retryDraft}</Button>
        <Button disabled={busy} variant="secondary" onClick={() => setRemove(draft)}>{copy.removeDraft}</Button>
      </section>)}</div>
    </BottomSheet>
    <ConfirmDialog busy={busy} open={Boolean(remove)} title={copy.removeDraft} body={copy.removeDraftBody} confirmLabel={busy ? copy.saving : copy.removeDraft} cancelLabel={copy.edit}
      onCancel={() => { if (!busy) setRemove(null); setOpen(false); }} onConfirm={() => { if (remove) void run(remove, true); }} />
  </div>;
}
