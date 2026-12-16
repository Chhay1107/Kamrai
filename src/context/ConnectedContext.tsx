import { createContext, useContext, useState, useCallback, type ReactNode, useEffect, useRef, type DependencyList } from 'react';
import { getShopBootstrap, type ShopBootstrap } from '../lib/db';
import type { Client } from '../onboarding/api';

interface ConnectedValue { bootstrap: ShopBootstrap; client: Client; revision: number; businessDate: string; setBusinessDate: (date: string) => void; reviewDate: string | null; setReviewDate: (date: string | null) => void; refresh: () => void }
const Context = createContext<ConnectedValue | null>(null);
export function ConnectedProvider({ bootstrap, client, children }: { bootstrap: ShopBootstrap; client: Client; children: ReactNode }) {
  const [businessDate, setBusinessDate] = useState(bootstrap.business_date);
  const [reviewDate, setReviewDate] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(v => v + 1), []);
  // The business day comes from the server (Phnom Penh), never the phone clock. Re-read it when the Mini App
  // comes back to the foreground and every few minutes, so an app left open past midnight moves to the new day.
  const current = useRef(businessDate); current.current = businessDate;
  useEffect(() => {
    let active = true;
    const check = () => {
      if (document.visibilityState === 'hidden') return;
      void getShopBootstrap().then(b => {
        if (!active || !b?.business_date || b.business_date === current.current) return;
        setBusinessDate(b.business_date); refresh();
      }).catch(() => { /* offline: keep the last known day */ });
    };
    const timer = setInterval(check, 5 * 60_000);
    document.addEventListener('visibilitychange', check); window.addEventListener('online', check);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', check); window.removeEventListener('online', check); };
  }, [refresh]);
  return <Context.Provider value={{ bootstrap, client, revision, businessDate, setBusinessDate, reviewDate, setReviewDate, refresh }}>{children}</Context.Provider>;
}
export const useConnected = () => useContext(Context);
export function useConnectedRequired() {
  const value = useConnected();
  if (!value) throw new Error('Connected shop required');
  return value;
}
export function useRead<T>(load: () => Promise<T>, dependencies: DependencyList) {
  const current = useRef(load); current.current = load;
  const sequence = useRef(0);
  const [state, setState] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: true });
  const reload = useCallback(async () => {
    const n = ++sequence.current;
    setState(previous => ({ ...previous, error: undefined, loading: true }));
    try { const data = await current.current(); if (sequence.current === n) setState({ data, loading: false }); }
    catch (error) { if (sequence.current === n) setState({ error, loading: false }); }
  }, []);
  useEffect(() => { void reload(); return () => { sequence.current++; }; }, dependencies);
  return { ...state, reload };
}
