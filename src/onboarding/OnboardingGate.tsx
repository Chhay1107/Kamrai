import { lazy, Suspense, useState, type ReactNode } from 'react';
import { getMiniApp } from '../services/miniapp';
import { supabaseConfig } from './api';

const OnboardingApp = lazy(() => import('./OnboardingApp'));

/**
 * Shows the Supabase-backed onboarding inside Telegram, before the Mini App. It is off unless VITE_ONBOARDING=on and the
 * Supabase variables are set, so the existing flow (and local development in a browser) is unchanged by default.
 */
export function OnboardingGate({ children }: { children: ReactNode }) {
  const [finished, setFinished] = useState(false);
  const cfg = supabaseConfig();
  const app = getMiniApp();
  const enabled = import.meta.env.VITE_ONBOARDING === 'on' && cfg !== null && app !== null;
  if (!enabled || finished || !cfg || !app) return <>{children}</>;
  return (
    <Suspense fallback={null}>
      <OnboardingApp cfg={cfg} initData={app.initData} onFinished={() => setFinished(true)} />
    </Suspense>
  );
}
