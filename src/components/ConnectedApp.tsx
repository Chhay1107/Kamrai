import { useEffect, useRef, useState } from 'react';
import { useOwnerSession } from '../onboarding/session';
import { openOwnerRepository } from '../data/connectRepository';
import { AppProvider } from '../context/AppContext';
import { ConnectedProvider } from '../context/ConnectedContext';
import { experience, writeError } from '../i18n/profitExperience';
import { getMiniApp } from '../services/miniapp';
import { ScreenRouter } from '../App';
import { Button } from './ui';
import { parseLaunchTarget } from '../data/launchTarget';

type Boot = Awaited<ReturnType<typeof openOwnerRepository>>;
export default function ConnectedApp() {
  const session = useOwnerSession();
  const [boot, setBoot] = useState<Boot>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const pending = useRef<Promise<Boot> | null>(null);
  const lang = getMiniApp()?.initDataUnsafe.user?.language_code === 'en' ? 'en' : 'km';
  const copy = experience(lang);
  useEffect(() => {
    if (!session) { setError(new Error('not_authenticated')); return; }
    let active = true;
    const app = getMiniApp(); app?.ready(); app?.expand();
    pending.current ??= openOwnerRepository(session.cfg, session.client);
    void pending.current.then(value => { if (active) setBoot(value); }).catch(e => { if (active) setError(e); pending.current = null; });
    return () => { active = false; };
  }, [session?.client, attempt]);
  if (boot && session) {
    const launch = parseLaunchTarget(new URLSearchParams(location.search).get('go'));
    return <ConnectedProvider bootstrap={boot.bootstrap} client={session.client}>
      <AppProvider key={`${boot.bootstrap.user_id}:${boot.bootstrap.shop_id}`} repository={boot.repository} initialState={boot.state}
        initialScreen={launch.screen ?? (session.openSell ? 'pos' : 'home')}><ScreenRouter /></AppProvider>
    </ConnectedProvider>;
  }
  return <main className="miniapp-root flex items-center justify-center p-5 bg-[#F7F8FA]" lang={lang}><div className="w-full max-w-sm space-y-4">
    <h1><img src={`${import.meta.env.BASE_URL}assets/brand/kamrai-logo.png`} alt="កម្រៃ · Kamrai" className="h-10 w-auto" /></h1><p role={error ? 'alert' : 'status'}>{error ? writeError(error, lang) : copy.loading}</p>
    {Boolean(error) && <Button onClick={() => { setError(undefined); setAttempt(v => v + 1); }}>{copy.retry}</Button>}
  </div></main>;
}
