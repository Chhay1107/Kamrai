import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient, errorKey, type Client, type Progress, type SupabaseConfig } from './api';
import { createEventLog } from './events';
import { type ShopType } from './handoff';
import { priceToInput, type Currency } from './money';
import { back as backStep, checkItems, next as nextStep, resume, skip as skipStep, validShopName, type Flow, type ItemRow, type StepId } from './steps';
import { STAFF_PARAM, haptic, startParam, telegramLanguage, useBackButton, usePrimaryButton, webApp } from './telegram';
import templates from './templates.json';
import { textFor, type Lang, type TextKey } from './translations';
import { Consent, Declined, Done, ErrorBanner, Items, Join, Layout, Practice, Primary, ReportPreview, Secondary, ShopBasics, Welcome } from './screens';

interface Props { cfg: SupabaseConfig; initData: string; onFinished: (openSell?: boolean) => void; client?: Client; fetchImpl?: Parameters<typeof createClient>[2] }

type Template = { key: string; en: string; km: string; price: Record<Currency, number>; visual: string };
const TEMPLATES = templates as unknown as Record<ShopType, Template[]>;
// one draft per Telegram account, so two owners sharing a phone never see each other's shop
const draftKey = () => `kamrai_onboarding_draft_v1:${webApp()?.initDataUnsafe.user?.id ?? ''}`;
const STARTED_KEY = 'kamrai_onboarding_started';
const BOT = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined) || 'kamrAibot';
// Owner-only pilot: a staff member who joins cannot open the shop yet (the app requires the owner role), and
// t.me/<bot>?startapp= links need a Main Mini App set in @BotFather. Turn on once staff access is built.
const STAFF_INVITES = false;
const uuid = () => crypto.randomUUID();

interface Draft { lang?: Lang; name: string; type: ShopType | null; currency: Currency; rows: ItemRow[]; rowsKey: string; hour: number }
const emptyDraft = (): Draft => ({ name: '', type: null, currency: 'USD', rows: [], rowsKey: '', hour: 21 });
function loadDraft(): Draft {
  try { return { ...emptyDraft(), ...JSON.parse(localStorage.getItem(draftKey()) || '{}') }; } catch { return emptyDraft(); }
}

export function templateRows(type: ShopType, currency: Currency, lang: Lang): ItemRow[] {
  return TEMPLATES[type].map((i) => ({ id: uuid(), name: i[lang], price: priceToInput(i.price[currency], currency) }));
}
const visualOf = (name: string, type: ShopType | null): 'package' | string => {
  const hit = type ? TEMPLATES[type].find((t) => t.en === name || t.km === name) : undefined;
  return hit?.visual ?? 'package';
};

export default function OnboardingApp({ cfg, initData, onFinished, fetchImpl, client: providedClient }: Props) {
  const client: Client = useMemo(() => providedClient ?? createClient(cfg, initData, fetchImpl), [providedClient, cfg.url, cfg.anonKey, initData, fetchImpl]);
  const events = useMemo(() => createEventLog(), []);
  const staffToken = useMemo(() => STAFF_PARAM.exec(startParam())?.[1] ?? null, []);
  const draft0 = useMemo(loadDraft, []);

  const [phase, setPhase] = useState<'boot' | 'run' | 'declined' | 'fatal'>('boot');
  const [flow, setFlow] = useState<Flow>(staffToken ? 'staff' : 'owner');
  const [step, setStep] = useState<StepId>('welcome');
  const [lang, setLang] = useState<Lang>(draft0.lang ?? telegramLanguage());
  const [name, setName] = useState(draft0.name);
  const [type, setType] = useState<ShopType | null>(draft0.type);
  const [currency, setCurrency] = useState<Currency>(draft0.currency);
  const [rows, setRows] = useState<ItemRow[]>(draft0.rows);
  const [rowsKey, setRowsKey] = useState(draft0.rowsKey);
  const [hour, setHour] = useState(draft0.hour);
  const [shopId, setShopId] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [practice, setPractice] = useState<{ saleId: string; total: number; count: number } | null>(null);
  const [invite, setInvite] = useState<{ link: string; copied: boolean } | null>(null);
  const [joinShop, setJoinShop] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: TextKey; retry?: () => void } | null>(null);
  const t = textFor(lang);
  const booted = useRef(false);
  const consented = useRef(false);
  const practiceSaleId = useRef<string | null>(null);   // one id per practice cart: a double tap or a retry cannot add a second sale

  // what the owner typed survives a closed app or a lost connection
  useEffect(() => {
    try { localStorage.setItem(draftKey(), JSON.stringify({ lang, name, type, currency, rows, rowsKey, hour })); } catch { /* storage full or blocked */ }
  }, [lang, name, type, currency, rows, rowsKey, hour]);

  const check = useMemo(() => checkItems(rows, currency), [rows, currency]);
  const [showBad, setShowBad] = useState(false);

  // ---- helpers
  const run = useCallback(async (fn: () => Promise<void>, retry: () => void) => {
    setBusy(true); setError(null);
    try { await fn(); }
    catch (e) {
      const key = errorKey(e);
      setError({ key, retry: key === 'errorInviteInvalid' ? undefined : retry });
      haptic('error');
      events.log('error_shown', { step, message: e instanceof Error ? e.message.slice(0, 60) : 'error' }, shopId ?? undefined);
    } finally { setBusy(false); }
  }, [events, step, shopId]);

  const progressData = useCallback(() => ({ name, type, currency, rows, rowsKey, hour }), [name, type, currency, rows, rowsKey, hour]);
  const go = useCallback((s: StepId) => { setError(null); setStep(s); }, []);
  const saveStep = useCallback((s: StepId, data?: Record<string, unknown>) => client.saveProgress(s, data ?? progressData(), flow), [client, progressData, flow]);

  const finish = useCallback(() => {
    // Business records already exist in Postgres; do not copy them into the legacy store.
    localStorage.removeItem(draftKey());
    localStorage.removeItem(STARTED_KEY);
    localStorage.removeItem('kamrai_onboarding_handoff');
    haptic('success');
    onFinished(true);
  }, [onFinished]);

  // ---- boot / resume
  const boot = useCallback(async () => {
    setPhase('boot'); setError(null);
    try {
      // only when onboarding is actually shown: an owner who finished it opens the shop without a new 'started'
      const started = () => {
        if (!localStorage.getItem(STARTED_KEY)) localStorage.setItem(STARTED_KEY, String(Date.now()));
        events.log('onboarding_started');
      };
      const auth = await client.login();
      if (auth.kind === 'consent_required') {
        started();
        if (!draft0.lang) setLang(auth.language);
        setStep('welcome'); setPhase('run'); return;
      }
      consented.current = auth.consented;
      if (auth.consented) await events.attach((e) => client.logEvents(e));
      const prog: Progress | null = await client.getProgress();
      const s = resume({ consented: Boolean(prog?.consented), flow: staffToken ? 'staff' : (prog?.flow ?? 'owner'),
        step: prog?.step ?? null, shopCompleted: Boolean(prog?.shop?.completed) && !staffToken });
      if (prog?.shop?.completed && !staffToken) { localStorage.removeItem(draftKey()); onFinished(); return; }
      started();
      if (prog?.consented) {
        const d = prog.data as Partial<Draft>;
        const sh = prog.shop;
        if (sh) { setShopId(sh.id); setName(sh.name); setType(sh.type); setCurrency(sh.currency); setLang(sh.language); setHour(sh.report_hour); }
        if (Array.isArray(d.rows) && d.rows.length) { setRows(d.rows); setRowsKey(d.rowsKey ?? ''); }
      } else if (!draft0.lang) setLang(auth.language);
      setFlow(staffToken ? 'staff' : (prog?.flow ?? 'owner'));
      setStep(s); setPhase('run');
    } catch (e) {
      setError({ key: errorKey(e), retry: () => void boot() }); setPhase('fatal');
    }
  }, [client, events, draft0.lang, staffToken, onFinished]);

  // tell Telegram the app is ready and open it full height (otherwise onboarding sits in a half-height sheet that a swipe closes)
  useEffect(() => { const app = webApp(); app?.ready(); app?.expand(); }, []);
  useEffect(() => { if (booted.current) return; booted.current = true; void boot(); }, [boot]);

  useEffect(() => { if (phase === 'run') events.log('screen_shown', { step }, shopId ?? undefined); }, [phase, step, shopId, events]);

  // staff: look up the shop name for the invite
  useEffect(() => {
    if (phase !== 'run' || step !== 'join' || !staffToken || joinShop) return;
    client.invitePreview(staffToken).then((r) => setJoinShop(r.shopName)).catch((e) => setError({ key: errorKey(e) }));
  }, [phase, step, staffToken, joinShop, client]);

  // typed items are saved to the server a moment after the last edit (so closing the app keeps them)
  useEffect(() => {
    if (phase !== 'run' || step !== 'items' || !shopId || !consented.current) return;
    const id = setTimeout(() => { void saveStep('items').catch(() => undefined); }, 1500);
    return () => clearTimeout(id);
  }, [phase, step, shopId, rows, saveStep]);

  // ---- step actions
  const chooseLang = (l: Lang) => { setLang(l); events.log('language_chosen', { language: l }); haptic('tap'); };

  const agree = () => run(async () => {
    const auth = await client.consent();
    consented.current = auth.kind === 'session';
    await events.attach((e) => client.logEvents(e));
    events.log('consented');
    const first = nextStep(flow, 'consent')!;
    await saveStep(first, {});
    haptic('success'); go(first);
  }, () => void agree());

  const notNow = () => { void client.decline().catch(() => undefined); setPhase('declined'); };

  const submitShop = () => run(async () => {
    if (!type) return;
    const id = await client.createShop(name.trim(), type, currency, lang);
    setShopId(id);
    events.log('shop_created', { shop_type: type, currency, language: lang }, id);
    const key = `${type}:${currency}`;
    let nextRows = rows;
    if (rowsKey !== key || rows.length === 0) { nextRows = templateRows(type, currency, lang); setRows(nextRows); setRowsKey(key); }
    await client.saveProgress('items', { name: name.trim(), type, currency, rows: nextRows, rowsKey: key, hour }, flow);
    go('items');
  }, () => void submitShop());

  const submitItems = () => {
    if (!check.ok) { setShowBad(true); return Promise.resolve(); }
    return run(async () => {
      const n = await client.saveItems(shopId!, check.valid);
      events.log('items_added', { count: n }, shopId!);
      await saveStep('practice');
      go('practice');
    }, () => void submitItems());
  };

  const practiceItems = check.valid;
  const cartTotal = practiceItems.reduce((s, i) => s + (cart[i.id] ?? 0) * i.priceMinor, 0);
  const cartCount = Object.values(cart).reduce((a, b) => a + b, 0);

  const payPractice = () => run(async () => {
    const saleId = practice?.saleId ?? (practiceSaleId.current ??= uuid());
    const lines = Object.entries(cart).filter(([, q]) => q > 0).map(([itemId, qty]) => ({ itemId, qty }));
    await client.practiceSale(saleId, shopId!, currency, lines);
    setPractice({ saleId, total: cartTotal, count: cartCount });
    haptic('success');
  }, () => void payPractice());

  const endPractice = () => run(async () => {
    if (practice) {
      await client.voidPracticeSale(practice.saleId).catch(() => undefined);   // finishing also sweeps any leftover
      events.log('practice_sale_done', undefined, shopId!);
    }
    await saveStep('report');
    go('report');
  }, () => void endPractice());

  const completeAll = (withHour: boolean) => run(async () => {
    if (withHour) { await client.setReportHour(shopId!, hour); events.log('report_hour_set', { hour }, shopId!); }
    await client.completeOnboarding(shopId!);
    const started = Number(localStorage.getItem(STARTED_KEY)) || Date.now();
    events.log('onboarding_completed', { seconds_total: Math.round((Date.now() - started) / 1000) }, shopId!);
    await events.flush();
    haptic('success'); go('done');
  }, () => void completeAll(withHour));

  const makeInvite = () => run(async () => {
    const r = await client.createInvite(shopId!);
    events.log('staff_invited', undefined, shopId!);
    setInvite({ link: `https://t.me/${BOT}?startapp=staff_${r.token}`, copied: false });
  }, () => void makeInvite());
  const copyInvite = async () => {
    if (!invite) return;
    try { await navigator.clipboard.writeText(invite.link); } catch { /* clipboard blocked: the link is selectable on screen */ }
    setInvite({ ...invite, copied: true }); haptic('tap');
  };
  const shareInvite = () => {
    if (invite) webApp()?.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(invite.link)}`);
  };

  const joinNow = () => run(async () => {
    await client.acceptInvite(staffToken!);
    events.log('staff_joined');
    await events.flush();
    finish();
  }, () => void joinNow());

  const leaveToStart = useCallback(() => {
    const prev = backStep(flow, step);
    if (prev) go(prev);
  }, [flow, step, go]);
  const prev = backStep(flow, step);
  useBackButton(phase === 'run' && prev && !busy ? leaveToStart : null);

  // ---- the primary action of the current screen
  const primary = useMemo(() => {
    if (phase !== 'run') return null;
    switch (step) {
      case 'welcome': return { text: t.start, enabled: true, busy: false, onClick: () => go('consent') };
      case 'consent': return { text: t.agree, enabled: true, busy, onClick: () => void agree() };
      case 'shop': return { text: t.next, enabled: validShopName(name) && type !== null, busy, onClick: () => void submitShop() };
      case 'items': return { text: t.next, enabled: check.valid.length >= 3, busy, onClick: () => void submitItems() };
      case 'practice': return practice
        ? { text: t.next, enabled: true, busy, onClick: () => void endPractice() }
        : { text: t.practicePay, enabled: cartCount > 0, busy, onClick: () => void payPractice() };
      case 'report': return { text: t.next, enabled: true, busy, onClick: () => void completeAll(true) };
      case 'done': return { text: t.openSell, enabled: true, busy: false, onClick: finish };
      case 'join': return { text: t.joinButton, enabled: Boolean(joinShop), busy, onClick: () => void joinNow() };
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, step, t, busy, name, type, check.valid.length, practice, cartCount, joinShop, shopId, rows, currency, hour, cart, flow, lang]);
  const native = usePrimaryButton(primary);

  // ---- render
  if (phase === 'boot') return <main lang={lang} className="min-h-dvh grid place-items-center" role="status">{t.loading}</main>;
  if (phase === 'declined') return <Declined lang={lang} onClose={() => webApp()?.close?.()} />;
  if (phase === 'fatal') return (
    <main lang={lang} className="min-h-dvh p-5 grid place-items-center">
      <div className="w-full max-w-[440px] space-y-3"><h1 className="text-[24px] font-bold">{t.errorTitle}</h1>
        {error && <ErrorBanner lang={lang} textKey={error.key} onRetry={error.retry} />}</div>
    </main>
  );

  const title: Record<StepId, string> = {
    welcome: t.welcomeTitle, consent: t.consentTitle, shop: t.shopTitle, items: t.itemsTitle,
    practice: practice ? t.practiceDoneTitle : t.practiceTitle, report: t.reportTitle, done: t.doneTitle, join: t.joinTitle,
  };
  const reportSales = practice?.total ?? practiceItems.slice(0, 2).reduce((s, i) => s + i.priceMinor, 0);
  const reportCount = practice?.count ?? Math.min(2, practiceItems.length);
  const footer = (
    <>
      {primary && <Primary text={primary.text} enabled={primary.enabled} busy={primary.busy} hidden={native} onClick={primary.onClick} />}
      {step === 'consent' && <Secondary text={t.notNow} onClick={notNow} disabled={busy} />}
      {step === 'practice' && !practice && <Secondary text={t.skip} onClick={() => { const s = skipStep(flow, 'practice'); if (s) { void saveStep(s).catch(() => undefined); go(s); } }} />}
      {step === 'report' && <Secondary text={t.skip} onClick={() => void completeAll(false)} />}
    </>
  );

  return (
    <Layout lang={lang} flow={flow} step={step} title={title[step]} showProgress={step !== 'done'} footer={footer} nativeButton={native}>
      {error && <ErrorBanner lang={lang} textKey={error.key} onRetry={error.retry} />}
      {step === 'welcome' && <Welcome lang={lang} onLang={chooseLang} />}
      {step === 'consent' && <Consent lang={lang} />}
      {step === 'shop' && <ShopBasics lang={lang} name={name} type={type} currency={currency}
        onName={setName} onType={(v) => { setType(v); haptic('tap'); }} onCurrency={(v) => { setCurrency(v); haptic('tap'); }} />}
      {step === 'items' && <Items lang={lang} currency={currency} rows={rows} validCount={check.valid.length}
        badRows={showBad ? check.badRows : []}
        onChange={(id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))}
        onAdd={() => { setRows((rs) => [...rs, { id: uuid(), name: '', price: '' }]); haptic('tap'); }}
        onDelete={(id) => { setRows((rs) => rs.filter((r) => r.id !== id)); haptic('tap'); }} />}
      {step === 'practice' && <Practice lang={lang} currency={currency} items={practiceItems} cart={cart} total={practice?.total ?? cartTotal}
        done={Boolean(practice)} onTap={(id) => { setCart((c) => ({ ...c, [id]: (c[id] ?? 0) + 1 })); haptic('tap'); }} />}
      {step === 'report' && <ReportPreview lang={lang} currency={currency} sales={reportSales} itemsSold={reportCount} hour={hour} onHour={setHour} />}
      {step === 'done' && <Done lang={lang} invite={invite} busy={busy} onInvite={STAFF_INVITES ? () => void makeInvite() : undefined} onCopy={() => void copyInvite()} onShare={shareInvite} />}
      {step === 'join' && <Join lang={lang} shopName={joinShop} />}
    </Layout>
  );
}

