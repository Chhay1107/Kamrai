import { useCallback, useEffect, useState } from 'react';
import {
  auditLog, configured, fmtKhr, fmtPct, fmtUsd, isAdmin, listShops, listVoice, sb, setVoice,
  type AuditRow, type Shop, type VoiceEntry,
} from './api';

type Tab = 'shops' | 'voice' | 'audit';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { error: err } = await sb.auth.signInWithPassword({ email, password });
      if (err) throw err;
      if (!(await isAdmin())) { await sb.auth.signOut(); throw new Error('This account is not an admin.'); }
      onDone();
    } catch (x) { setError(msg(x)); } finally { setBusy(false); }
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>Kamrai Admin</h2>
      <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></label>
      <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
      {error && <div className="err">{error}</div>}
      <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}

function Shops({ onOpenVoice }: { onOpenVoice: (shopId: string) => void }) {
  const [shops, setShops] = useState<Shop[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const load = useCallback(() => listShops().then(setShops).catch((e) => setError(msg(e))), []);
  useEffect(() => { void load(); }, [load]);
  async function toggle(s: Shop) {
    if (!confirm(`${s.voice_enabled ? 'Turn OFF' : 'Turn ON'} voice entry for "${s.name}"?`)) return;
    setBusyId(s.shop_id); setError('');
    try { await setVoice(s.shop_id, !s.voice_enabled); await load(); } catch (e) { setError(msg(e)); } finally { setBusyId(''); }
  }
  if (!shops) return <p className="muted">{error || 'Loading…'}</p>;
  return (
    <>
      {error && <div className="err">{error}</div>}
      <p className="muted">Sales are the last 30 Phnom Penh days, completed only. USD and KHR are never added together.</p>
      <table>
        <thead><tr>
          <th>Shop</th><th>Plan</th><th className="num">Members</th><th className="num">Sales</th><th className="num">USD</th><th className="num">KHR</th>
          <th className="num">Voice entries</th><th className="num">Voice accuracy</th><th>Voice</th>
        </tr></thead>
        <tbody>
          {shops.map((s) => (
            <tr key={s.shop_id}>
              <td>{s.name}<div className="muted">{new Date(s.created_at).toLocaleDateString()}</div></td>
              <td>{s.plan}</td>
              <td className="num">{s.members}</td>
              <td className="num">{s.sales_30d}</td>
              <td className="num">{fmtUsd(s.usd_minor_30d)}</td>
              <td className="num">{fmtKhr(s.khr_minor_30d)}</td>
              <td className="num"><a href="#" onClick={(e) => { e.preventDefault(); onOpenVoice(s.shop_id); }}>{s.voice_total}</a></td>
              <td className="num" title={`${s.voice_uncorrected} of ${s.voice_completed} saved without correction`}>{fmtPct(s.voice_accuracy)}</td>
              <td>
                <span className={`pill ${s.voice_enabled ? 'on' : ''}`}>{s.voice_enabled ? 'on' : 'off'}</span>{' '}
                <button disabled={busyId === s.shop_id} onClick={() => void toggle(s)}>{s.voice_enabled ? 'Turn off' : 'Turn on'}</button>
              </td>
            </tr>
          ))}
          {shops.length === 0 && <tr><td colSpan={9} className="muted">No shops yet.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function Voice({ shopId, clearShop }: { shopId?: string; clearShop: () => void }) {
  const [rows, setRows] = useState<VoiceEntry[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { setRows(null); listVoice(shopId).then(setRows).catch((e) => setError(msg(e))); }, [shopId]);
  if (!rows) return <p className="muted">{error || 'Loading…'}</p>;
  return (
    <>
      <div className="row">
        <span className="muted">{shopId ? `Showing ${rows[0]?.shop_name ?? 'one shop'}` : 'Showing all shops'} (latest 100). Transcript text only; audio is never stored.</span>
        {shopId && <button onClick={clearShop}>Show all</button>}
      </div>
      <table>
        <thead><tr><th>When</th><th>Shop</th><th>Status</th><th>Transcript</th><th>Not understood</th><th>STT</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.created_at).toLocaleString()}</td>
              <td>{r.shop_name}</td>
              <td><span className={`pill ${r.status === 'confirmed' || r.status === 'edited' ? 'on' : r.status === 'cancelled' ? 'bad' : ''}`}>{r.status}</span>
                {r.was_corrected && <div className="muted">corrected</div>}</td>
              <td className="tr">{r.transcript}</td>
              <td>{Array.isArray(r.unmatched) && r.unmatched.length ? r.unmatched.map(String).join(', ') : '—'}</td>
              <td>{r.stt_provider}{r.audio_ms ? <div className="muted">{(r.audio_ms / 1000).toFixed(1)}s</div> : null}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">No voice entries.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function Audit() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { auditLog().then(setRows).catch((e) => setError(msg(e))); }, []);
  if (!rows) return <p className="muted">{error || 'Loading…'}</p>;
  return (
    <table>
      <thead><tr><th>When</th><th>Action</th><th>Shop</th><th>Detail</th><th>Admin</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>{new Date(r.created_at).toLocaleString()}</td><td>{r.action}</td>
            <td className="muted">{r.shop_id?.slice(0, 8)}</td><td><code>{JSON.stringify(r.detail)}</code></td>
            <td className="muted">{r.admin_id.slice(0, 8)}</td>
          </tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={5} className="muted">No admin actions yet.</td></tr>}
      </tbody>
    </table>
  );
}

export default function App() {
  const [state, setState] = useState<'loading' | 'out' | 'in'>('loading');
  const [tab, setTab] = useState<Tab>('shops');
  const [voiceShop, setVoiceShop] = useState<string | undefined>();

  useEffect(() => {
    if (!configured) return;
    sb.auth.getSession().then(async ({ data }) => {
      if (!data.session) return setState('out');
      try { setState((await isAdmin()) ? 'in' : 'out'); } catch { setState('out'); }
    });
    const { data } = sb.auth.onAuthStateChange((_e, session) => { if (!session) setState('out'); });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!configured) return <main><p className="err">Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then rebuild.</p></main>;
  if (state === 'loading') return <main><p className="muted">Loading…</p></main>;
  if (state === 'out') return <Login onDone={() => setState('in')} />;
  return (
    <>
      <header>
        <h1>Kamrai Admin</h1>
        <nav>
          {(['shops', 'voice', 'audit'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => { setTab(t); if (t !== 'voice') setVoiceShop(undefined); }}>
              {t === 'shops' ? 'Shops' : t === 'voice' ? 'Voice entries' : 'Audit log'}
            </button>
          ))}
        </nav>
        <button onClick={() => void sb.auth.signOut()}>Sign out</button>
      </header>
      <main>
        {tab === 'shops' && <Shops onOpenVoice={(id) => { setVoiceShop(id); setTab('voice'); }} />}
        {tab === 'voice' && <Voice shopId={voiceShop} clearShop={() => setVoiceShop(undefined)} />}
        {tab === 'audit' && <Audit />}
      </main>
    </>
  );
}
