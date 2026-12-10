import { useCallback, useEffect, useRef, useState } from 'react';
import type { ShopState } from '../types/kamrai';
import { MiniAppError, miniAppRequest, readPending, writePending, clearPending, exportPending,
  setAccountFlush, type MiniAppBootstrap } from '../services/miniapp';

export type ShopSyncStatus = 'saved' | 'saving' | 'offline' | 'conflict' | 'expired';

export function useShopSync(state: ShopState, account?: MiniAppBootstrap) {
  const [status, setStatus] = useState<ShopSyncStatus>('saved');
  const [lastSavedAt, setLastSavedAt] = useState(account?.updatedAt || '');
  const latest = useRef(state); latest.current = state;
  const revision = useRef(account?.revision || 0);
  const saved = useRef(JSON.stringify(account?.initialCloudState || state));
  const running = useRef<Promise<void> | null>(null);
  const stopped = useRef(false);
  const ownerId = account?.owner.id;
  const cache = useCallback((pending: boolean) => {
    if (ownerId) writePending(ownerId, { state: latest.current, revision: revision.current, pending });
  }, [ownerId]);

  const flush = useCallback(async () => {
    if (!ownerId) return;
    if (stopped.current) throw new Error('Load the latest account data first.');
    if (running.current) return running.current;
    const run = async () => {
      try {
        while (JSON.stringify(latest.current) !== saved.current) {
          const current = latest.current;
          const serialized = JSON.stringify(current);
          cache(true); setStatus('saving');
          const result = await miniAppRequest<{ revision: number; updatedAt: string }>('state', 'PUT', { state: current, revision: revision.current });
          revision.current = result.revision;
          saved.current = serialized;
          setLastSavedAt(result.updatedAt);
          cache(JSON.stringify(latest.current) !== saved.current);
        }
        setStatus('saved'); cache(false);
      } catch (error) {
        cache(true);
        if (error instanceof MiniAppError && error.status === 409) { stopped.current = true; setStatus('conflict'); }
        else if (error instanceof MiniAppError && error.status === 401) { stopped.current = true; setStatus('expired'); }
        else setStatus('offline');
        throw error;
      }
    };
    const task = run(); running.current = task;
    try { await task; } finally { running.current = null; }
  }, [ownerId, cache]);

  useEffect(() => {
    if (!ownerId) return;
    const pending = JSON.stringify(state) !== saved.current;
    cache(pending);
    if (!pending) return;
    setStatus(previous => ['conflict','expired'].includes(previous) ? previous : 'saving');
    const timer = setTimeout(() => { void flush().catch(() => {}); }, 500);
    return () => clearTimeout(timer);
  }, [state, ownerId, cache, flush]);

  useEffect(() => {
    if (!ownerId) return;
    setAccountFlush(flush);
    const retry = () => { if (!stopped.current) void flush().catch(() => {}); };
    const timer = setInterval(retry, 15000);
    window.addEventListener('online', retry);
    return () => { clearInterval(timer); window.removeEventListener('online', retry); setAccountFlush(null); };
  }, [ownerId, flush]);

  const loadCloud = () => { if (ownerId) clearPending(ownerId); window.location.reload(); };
  const downloadLocal = () => { if (ownerId && readPending(ownerId)) exportPending(ownerId); };
  return account ? { status, lastSavedAt, owner: account.owner, flush, loadCloud, downloadLocal } : null;
}
