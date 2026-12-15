import { useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { useConnected } from '../context/ConnectedContext';
import { connectedText } from '../i18n/connected';
import { experience, writeError } from '../i18n/profitExperience';
import { ConfirmDialog } from '../components/ui';

/** Explicit owner confirmation before any change to real (server) business records. */
export function useApproval() {
  const { shop, showToast, repositoryStatus } = useApp(); const copy = connectedText(shop.language); const connected = useConnected();
  const [pending, setPending] = useState<{ title: string; body: string; work: () => Promise<unknown> } | null>(null);
  const [busy, setBusy] = useState(false); const lock = useRef(false); const [error, setError] = useState<unknown>();
  return { ask: (title: string, body: string, work: () => Promise<unknown>) => { setError(undefined); setPending({ title, body, work }); },
    dialog: <><ConfirmDialog open={Boolean(pending)} busy={busy} title={pending?.title ?? ''} body={`${pending?.body ?? ''}${error ? `\n${(error instanceof Error && error.message === 'pending_sync' ? copy.pending : writeError(error, shop.language))}` : ''}`}
      confirmLabel={busy ? experience(shop.language).saving : copy.confirm} cancelLabel={copy.cancel} onCancel={() => { if (!lock.current) setPending(null); }} onConfirm={() => {
        if (!pending || lock.current) return;
        if (repositoryStatus !== 'saved') { setError(new Error('pending_sync')); return; }
        if (!navigator.onLine) { setError(new Error('network')); return; }
        lock.current = true; setBusy(true); setError(undefined);
        void pending.work().then(() => { connected?.refresh(); setPending(null); showToast(copy.saved); }).catch(setError).finally(() => { lock.current = false; setBusy(false); });
      }} /></> };
}

/**
 * Old screens: in a cloud shop every change is confirmed, then saved on the server;
 * in the legacy local app the old local change runs straight away, as before.
 */
export function useCloudSave() {
  const connected = useConnected(); const cloud = Boolean(connected);
  const approval = useApproval();
  return { cloud, shopId: connected?.bootstrap.shop_id ?? '', dialog: cloud ? approval.dialog : null,
    ask: (title: string, body: string, work: () => Promise<unknown>) => { if (cloud) approval.ask(title, body, work); else void work(); } };
}
