import { useEffect, useState, type ReactNode } from 'react';
import { getMiniApp, miniAppRequest, signInMiniApp, readPending, clearPending, exportPending,
  MiniAppError, type MiniAppBootstrap, type MiniAppLogin } from '../services/miniapp';
import { Button, FormField } from './ui';
import { applyHandoff, clearHandoff, readHandoff } from '../onboarding/handoff';

export function MiniAppGate({ children }: { children: (account?: MiniAppBootstrap) => ReactNode }) {
  const [account, setAccount] = useState<MiniAppBootstrap>();
  const [local, setLocal] = useState(false);
  const [mode, setMode] = useState<'loading'|'invite'|'telegram'|'error'|'conflict'>('loading');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [botName, setBotName] = useState('kamrAibot');
  const [pendingAccount, setPendingAccount] = useState<MiniAppLogin>();
  const [retry, setRetry] = useState(0);
  const finish = (result: MiniAppLogin) => {
    const draft = readPending(result.owner.id);
    if (draft?.pending && draft.revision !== result.revision) { setPendingAccount(result); setMode('conflict'); return; }
    // just finished the new onboarding and this Mini App shop is still empty: start it with the shop, currency,
    // language and starter items the owner just set up (the pending-draft case above is left untouched)
    const handoff = readHandoff();
    const base = draft?.pending ? draft.state : result.state;
    const state = handoff && !base.shop.onboardingComplete ? applyHandoff(base, handoff) : base;
    if (handoff) clearHandoff();
    setAccount({ ...result, initialCloudState: result.state, state });
  };
  useEffect(() => {
    let disposed = false;
    const app = getMiniApp();
    app?.ready(); app?.expand();
    app?.setHeaderColor('#F7F8FA'); app?.setBackgroundColor('#F7F8FA');
    void (async () => {
      try {
        if (app) {
          const result = await signInMiniApp(app.initData);
          if (!disposed) finish(result);
        } else {
          const config = await miniAppRequest<{ enabled: boolean; botUsername?: string }>('config');
          if (!disposed) {
            if (!config.enabled) setLocal(true);
            else { setBotName(config.botUsername || 'kamrAibot'); setMode('telegram'); }
          }
        }
      } catch (error) {
        if (!disposed) setMode(error instanceof MiniAppError && error.code === 'invite_required' ? 'invite' : 'error');
      }
    })();
    return () => { disposed = true; };
  }, [retry]);
  const join = async () => {
    const app = getMiniApp(); if (!app) return;
    setBusy(true);
    try { finish(await signInMiniApp(app.initData, code.trim())); }
    catch (error) { setMode(error instanceof MiniAppError && error.code === 'invite_required' ? 'invite' : 'error'); }
    finally { setBusy(false); }
  };
  if (local) return children();
  if (account) return children(account);
  return (
    <main className="min-h-dvh bg-[#F7F8FA] flex items-center justify-center p-5 font-['Kamrai_Document']" lang="km">
      <div className="w-full max-w-[390px] space-y-5">
        <div className="w-14 h-14 bg-[#15803D] text-white rounded-2xl flex items-center justify-center text-3xl font-bold">ក</div>
        <h1 className="text-[26px] font-bold text-[#17211B]">កម្រៃ សម្រាប់ហាងរបស់អ្នក</h1>
        <p className="text-[14px] text-[#64748B]">គណនីហាងផ្ទាល់ខ្លួន · វិក្កយបត្រ · ចំណេញប្រចាំថ្ងៃ</p>
        {mode === 'loading' && <p role="status">កំពុងភ្ជាប់គណនី Telegram…</p>}
        {mode === 'invite' && <form className="space-y-4" onSubmit={e => { e.preventDefault(); void join(); }}>
          <p role="status" className="text-[14px]">សូមបញ្ចូលកូដអញ្ជើញពីក្រុម កម្រៃ ដើម្បីចូលសាកល្បង។</p>
          <FormField label="កូដអញ្ជើញ / Invitation code" autoComplete="off" value={code} maxLength={100} onChange={e => setCode(e.target.value)} />
          <Button disabled={busy || !code.trim()}>{busy ? 'សូមរង់ចាំ…' : 'ចូលសាកល្បង'}</Button>
          <p className="text-[12px] text-[#64748B]">ទិន្នន័យ និងការកំណត់របស់ហាងនីមួយៗមានដោយឡែក។</p>
        </form>}
        {mode === 'telegram' && <div className="space-y-4">
          <p>សូមបើកពី Telegram ដើម្បីចូលគណនីហាងរបស់អ្នក។</p>
          <a className="flex items-center justify-center min-h-[48px] rounded-xl bg-[#15803D] text-white font-semibold" href={`https://t.me/${botName}`}>បើក Telegram</a>
          <p className="text-[12px] text-[#64748B]">ចុច Start រួចចុច “បើក កម្រៃ” ក្នុង bot។</p>
        </div>}
        {mode === 'error' && <div className="space-y-4">
          <p role="alert">មិនអាចភ្ជាប់បានទេ។ សូមពិនិត្យអ៊ីនធឺណិត ឬបើក កម្រៃ ឡើងវិញពី Telegram។</p>
          <Button onClick={() => { setMode('loading'); setRetry(n => n + 1); }}>សាកល្បងម្ដងទៀត</Button>
        </div>}
        {mode === 'conflict' && pendingAccount && <div className="space-y-3">
          <p role="alert">មានទិន្នន័យថ្មីពីឧបករណ៍ផ្សេង។ សូមទាញយកច្បាប់ចម្លងការកែប្រែមិនទាន់រក្សាទុក មុនពេលប្រើទិន្នន័យចុងក្រោយ។</p>
          <Button variant="secondary" onClick={() => exportPending(pendingAccount.owner.id)}>ទាញយកច្បាប់ចម្លង</Button>
          <Button onClick={() => { clearPending(pendingAccount.owner.id); setAccount({ ...pendingAccount, initialCloudState: pendingAccount.state }); }}>ប្រើទិន្នន័យដែលបានរក្សាទុក</Button>
        </div>}
      </div>
    </main>
  );
}
