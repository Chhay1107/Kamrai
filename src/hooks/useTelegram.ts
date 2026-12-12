import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ensureTelegramSession, getTelegramSession, clearTelegramSession, telegramRequest, TelegramApiError,
  type ReportSnapshot, type TelegramStatus,
} from '../services/telegram';
import { miniAppCredential, flushAccount, requestBotAccess } from '../services/miniapp';

export type TelegramProblem = 'setup' | 'unavailable' | 'sync' | 'session' | null;

export function useTelegram(snapshot: ReportSnapshot, enabled = true) {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [problem, setProblem] = useState<TelegramProblem>(null);
  const [busy, setBusy] = useState(false);
  const [connectionUrl, setConnectionUrl] = useState<string | null>(null);
  const [connectionExpiresAt, setConnectionExpiresAt] = useState<number | null>(null);
  const latest = useRef(snapshot);
  latest.current = snapshot;
  const lastSynced = useRef('');
  const syncQueue = useRef<Promise<void>>(Promise.resolve());
  const busyRef = useRef(false);

  const recordError = useCallback((error: unknown, fallback: TelegramProblem = 'unavailable') => {
    setProblem(error instanceof TelegramApiError && error.status === 401 ? 'session' : fallback);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const result = await telegramRequest<TelegramStatus>(getTelegramSession() ? 'status' : 'config');
      setStatus(result);
      setProblem(!result.configured ? 'setup' : !result.ready ? 'unavailable' : null);
      if (result.connected) {
        setConnectionUrl(null);
        setConnectionExpiresAt(null);
      }
    } catch (error) { recordError(error); }
  }, [recordError]);

  const sync = useCallback(async (force = false) => {
    const run = async () => {
      if (!getTelegramSession()) return;
      if (miniAppCredential()) {
        await flushAccount();
        const result = await telegramRequest<TelegramStatus>('status');
        setStatus(result);
        setProblem(!result.ready ? 'unavailable' : null);
        return;
      }
      const data = latest.current;
      // Exclude transient connection flags from change detection and the uploaded payload.
      const payload = JSON.stringify({ shop: data.shop, sales: data.sales, expenses: data.expenses,
        telegram: { dailyReportEnabled: data.telegram.dailyReportEnabled,
          deliveryTime: data.telegram.deliveryTime, reportLanguage: data.telegram.reportLanguage,
          dailyPdfEnabled: data.telegram.dailyPdfEnabled !== false } });
      if (!force && payload === lastSynced.current) return;
      const result = await telegramRequest<TelegramStatus>('sync', 'PUT', JSON.parse(payload));
      lastSynced.current = payload;
      setStatus(result);
      setProblem(!result.configured ? 'setup' : !result.ready ? 'unavailable' : null);
    };
    const next = syncQueue.current.catch(() => {}).then(run);
    syncQueue.current = next;
    await next;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = setInterval(() => {
      void refresh();
      // A heartbeat lets reports distinguish an open shop with no sales from stale data.
      if (getTelegramSession()) void sync(true).catch(error => recordError(error, 'sync'));
    }, 30000);
    const online = () => { void sync(true).then(refresh).catch(error => recordError(error, 'sync')); };
    window.addEventListener('online', online);
    return () => { clearInterval(timer); window.removeEventListener('online', online); };
  }, [refresh, sync, recordError, enabled]);

  useEffect(() => {
    if (!enabled) return;
    if (!getTelegramSession()) return;
    const timer = setTimeout(() => { void sync().catch(error => recordError(error, 'sync')); }, 400);
    return () => clearTimeout(timer);
  }, [snapshot.shop, snapshot.sales, snapshot.expenses, snapshot.telegram, sync, recordError, enabled]);

  useEffect(() => {
    if (!enabled) return;
    if (!connectionUrl) return;
    const timer = setInterval(() => { void refresh(); }, 2500);
    return () => clearInterval(timer);
  }, [connectionUrl, refresh, enabled]);

  useEffect(() => {
    if (!enabled) return;
    if (!connectionExpiresAt) return;
    const timer = setTimeout(() => {
      setConnectionUrl(null);
      setConnectionExpiresAt(null);
    }, Math.max(0, connectionExpiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [connectionExpiresAt, enabled]);

  const resetSession = async () => {
    clearTelegramSession();
    lastSynced.current = '';
    setConnectionUrl(null);
    setConnectionExpiresAt(null);
    await refresh();
  };

  const runAction = async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setProblem(null);
    try { return await action(); }
    catch (error) { recordError(error); throw error; }
    finally { busyRef.current = false; setBusy(false); }
  };

  const connect = () => runAction(async () => {
    if (miniAppCredential()) await requestBotAccess();
    await ensureTelegramSession();
    await sync(true);
    const result = await telegramRequest<TelegramStatus | { url: string; expiresIn: number }>('connect', 'POST');
    if ('url' in result) {
      setConnectionUrl(result.url);
      setConnectionExpiresAt(Date.now() + result.expiresIn * 1000);
    } else setStatus(result);
  });

  const disconnect = () => runAction(async () => {
    const result = await telegramRequest<TelegramStatus>('disconnect', 'POST');
    setStatus(result);
    setConnectionUrl(null);
    setConnectionExpiresAt(null);
  });

  const sendReport = (period: 'daily' | 'weekly' = 'daily', forcePdf = false) => runAction(async () => {
    await sync(true);
    await telegramRequest(period === 'weekly' ? 'weekly' : forcePdf ? 'daily-pdf' : 'send', 'POST');
    return true;
  });

  const sendInvoice = (saleId: string) => runAction(async () => {
    await sync(true);
    await telegramRequest('invoice', 'POST', { saleId });
    return true;
  });

  return { status, problem, busy, connectionUrl, connect, disconnect, sendReport, sendInvoice, resetSession };
}
