import { lazy, Suspense, useState, useMemo, useCallback, type ReactNode } from 'react';
import { getMiniApp } from '../services/miniapp';
import { createClient, supabaseConfig } from './api';

import { OwnerSessionContext } from './session';

const OnboardingApp = lazy(() => import('./OnboardingApp'));

/**
 * Shows the Supabase-backed onboarding inside Telegram, before the Mini App. It is off unless VITE_ONBOARDING=on and the
 * Supabase variables are set, so the existing flow (and local development in a browser) is unchanged by default.
 */
export function OnboardingGate({ children }: { children: ReactNode }) {
  const [finished, setFinished] = useState(false);
  const [openSell, setOpenSell] = useState(false);
  const cfg = supabaseConfig();
  const app = getMiniApp();
  const enabled = import.meta.env.VITE_ONBOARDING === 'on' && cfg !== null && app !== null;
  const client = useMemo(() => cfg && app ? createClient(cfg, app.initData) : null, [cfg?.url, cfg?.anonKey, app?.initData]);
  const finish = useCallback((sell = false) => { setOpenSell(sell); setFinished(true); }, []);
  if (!enabled || !cfg || !app || !client) return <>{children}</>;
  if (finished) return <OwnerSessionContext.Provider value={{ client, cfg, openSell }}>{children}</OwnerSessionContext.Provider>;
  return (
    <Suspense fallback={null}>
      <OnboardingApp cfg={cfg} initData={app.initData} client={client} onFinished={finish} />
    </Suspense>
  );
}
