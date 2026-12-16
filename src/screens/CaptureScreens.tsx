// Capture to Entries: the owner reviews a notebook page the bot read, fixes or adds rows, then confirms.
// Rows are drafts until capture_save; that function re-checks everything and writes sales/expenses in one step.
import { useMemo, useState, type ReactNode } from 'react';
import { CheckCircle, MagnifyingGlassPlus, NotePencil, Plus, WarningCircle } from '@phosphor-icons/react';
import * as api from '../lib/db';
import { useApp } from '../context/AppContext';
import { useConnectedRequired, useRead } from '../context/ConnectedContext';
import { parseLaunchTarget } from '../data/launchTarget';
import {
  CAPTURE_CATEGORIES, blankRow, pageDate, draftRows, draftStatus, draftTotals, pageTotalCheck, rowAmount, rowProblems, saveEntries,
  type DraftRow, type ExtractedEntry, type ExtractedPage, type Field, type MatchableItem,
} from '../data/captureDraft';
import { formatMoney, parsePrice, type Currency } from '../onboarding/money';
import { haptic, usePrimaryButton } from '../onboarding/telegram';
import { notifyCaptureSaved } from '../services/capture';
import { getMiniApp } from '../services/miniapp';
import { captureText } from '../i18n/capture';
import { BottomSheet, Button, ConfirmDialog, FormField, SegmentedControl, SkeletonCard, StatusBadge, TopHeader } from '../components/ui';

type Copy = ReturnType<typeof captureText>;
const panel = 'rounded-2xl border border-[#E2E8F0] bg-white p-4';

interface Loaded { capture: api.CaptureImport | null; items: MatchableItem[]; photoUrl: string | null }

export function CaptureReviewScreen() {
  const { shop, goBack, navigate } = useApp();
  const { bootstrap } = useConnectedRequired();
  const copy = captureText(shop.language);
  const captureId = parseLaunchTarget(new URLSearchParams(location.search).get('go')).captureId ?? '';
  const read = useRead<Loaded>(async () => {
    const capture = captureId ? await api.getCaptureImport(captureId) : null;
    if (!capture || capture.status !== 'ready') return { capture, items: [], photoUrl: null };
    const [items, photoUrl] = await Promise.all([
      api.listItems(capture.shop_id),
      capture.photo_path ? api.captureSignedPhotoUrl(capture.photo_path).catch(() => null) : Promise.resolve(null),
    ]);
    return { capture, items, photoUrl };
  }, [captureId]);

  const frame = (children: ReactNode) => <div className="flex-1 min-h-0 flex flex-col bg-[#F7F8FA] text-[#17314B] overflow-hidden">
    <TopHeader title={copy.title} subtitle={shop.name} onBack={goBack} />
    <main className="flex-1 overflow-y-auto px-4 pt-4 pb-24 space-y-4">{children}</main></div>;

  if (read.loading && !read.data) return frame(<><p role="status" className="sr-only">{copy.loading}</p><SkeletonCard /><SkeletonCard /></>);
  if (read.error) return frame(<div className={`${panel} space-y-3`}><p role="alert">{copy.loadFailed}</p>
    <Button variant="secondary" onClick={() => void read.reload()}>{copy.retry}</Button></div>);
  const capture = read.data?.capture;
  if (capture?.status === 'completed' && capture.shop_id === bootstrap.shop_id && capture.result) {
    return frame(<CaptureSaved result={capture.result as unknown as api.CaptureSaveResult} copy={copy} />);
  }
  if (!capture || capture.shop_id !== bootstrap.shop_id || capture.status !== 'ready') {
    const state = !capture || capture.shop_id !== bootstrap.shop_id ? 'missing' : capture.status as keyof Copy['states'];
    return frame(<div className={`${panel} space-y-3`}><p role="status">{copy.states[state] ?? copy.states.missing}</p>
      {state === 'processing' && <Button variant="secondary" onClick={() => void read.reload()}>{copy.refresh}</Button>}
      <Button variant={state === 'processing' ? 'tertiary' : 'primary'} onClick={() => navigate('home', { replace: true })}>{copy.home}</Button></div>);
  }
  return <Review key={capture.id} capture={capture} items={read.data!.items} photoUrl={read.data!.photoUrl} copy={copy} frame={frame} onStale={() => void read.reload()} />;
}

function Review({ capture, items, photoUrl, copy, frame, onStale }: Loaded & { capture: api.CaptureImport; copy: Copy; frame: (c: ReactNode) => ReactNode; onStale: () => void }) {
  const { shop, navigate, reloadRepository } = useApp();
  const { businessDate, refresh, client } = useConnectedRequired();
  const extracted = (capture.extracted ?? {}) as { page?: ExtractedPage; entries?: ExtractedEntry[] };
  const [rows, setRows] = useState<DraftRow[]>(() => draftRows(extracted.entries ?? [], items));
  const [editing, setEditing] = useState<{ row: DraftRow; isNew: boolean } | null>(null);
  const [zoom, setZoom] = useState(false);
  const [confirming, setConfirming] = useState<'save' | 'discard' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ result: api.CaptureSaveResult; otherDays: boolean } | null>(null);
  const [noticeSent, setNoticeSent] = useState(false);

  const status = draftStatus(rows, businessDate, shop.currency);
  const totals = draftTotals(rows);
  const mismatch = pageTotalCheck(extracted.page, rows);
  const counts = { sale: rows.filter(r => r.type === 'sale').length, expense: rows.filter(r => r.type === 'expense').length };
  const itemById = useMemo(() => new Map(items.map(i => [i.id, i])), [items]);
  const overlay = Boolean(editing || zoom || confirming);

  // Rows the owner still has to open: incomplete first, then unchecked. While any are left, the main button says
  // so and opens the next one (a switched-off Telegram button can stay blue and silently ignore taps).
  const pending = rows.filter(r => rowProblems(r, businessDate, shop.currency).length || !r.checked);
  const next = pending.find(r => rowProblems(r, businessDate, shop.currency).length) ?? pending[0];
  const primary = () => status.ready ? setConfirming('save') : next && setEditing({ row: next, isNew: false });
  const nativeButton = usePrimaryButton(overlay || saved ? null : {
    text: status.ready ? copy.save(rows.length) : copy.checkFirst(pending.length), enabled: rows.length > 0, busy, onClick: primary });

  async function save() {
    setBusy(true); setError('');
    try {
      const result = await api.saveCaptureImport(capture.id, saveEntries(rows, businessDate, shop.currency));
      haptic('success');
      // Server figures and the app's own lists (recent sales, expenses) both pick up the new records.
      refresh(); void reloadRepository().catch(() => {});
      setConfirming(null);
      setSaved({ result, otherDays: rows.some(r => r.date !== businessDate) });
      // The bot's "saved" message is extra: this screen already shows the result, so failures are ignored.
      void client.accessToken().then(token => notifyCaptureSaved(capture.id, token)).then(r => setNoticeSent(r.sent)).catch(() => {});
    } catch (e) {
      setConfirming(null);
      const [code, n] = e instanceof api.DbError ? e.message.split(':') : [''];
      // Saved or discarded in another window: show the page as it is now.
      if (code === 'import_not_ready' || code === 'import_not_found') return onStale();
      // The database refused one row (e.g. its product was removed meanwhile): mark it for the owner to check.
      const index = Number(n) - 1;
      if (Number.isInteger(index) && index >= 0 && index < rows.length) {
        setRows(current => current.map((r, i) => i !== index ? r
          : { ...r, checked: false, ...(code === 'item_not_found' ? { itemId: null } : {}) }));
        return setError(code === 'item_not_found' ? copy.productGone(index + 1) : copy.rowRefused(index + 1));
      }
      setError(!navigator.onLine ? copy.online : code === 'not_the_owner' || (e as api.DbError)?.code === '42501' ? copy.ownerOnly : copy.saveFailed);
    } finally { setBusy(false); }
  }
  async function discard() {
    setBusy(true); setError('');
    try {
      const status = await api.cancelCaptureImport(capture.id);
      // Anything but "cancelled" means the page changed elsewhere (e.g. saved): show it as it is now.
      if (status !== 'cancelled') { setConfirming(null); return onStale(); }
      navigate('home', { replace: true });
    }
    catch (e) {
      setConfirming(null);
      if (e instanceof api.DbError && e.message.startsWith('import_not_found')) return onStale();
      setError(!navigator.onLine ? copy.onlineDiscard : copy.discardFailed);
    }
    finally { setBusy(false); }
  }
  const commit = (row: DraftRow) => {
    setRows(current => editing?.isNew ? [...current, row] : current.map(r => (r.key === row.key ? row : r)));
    setEditing(null);
  };

  if (saved) return <>{frame(<CaptureSaved result={saved.result} otherDays={saved.otherDays} noticeSent={noticeSent} copy={copy} />)}</>;

  return <>
    {frame(<>
      <p className="text-sm text-[#475569] leading-relaxed">{copy.intro}</p>

      {photoUrl ? <button type="button" onClick={() => setZoom(true)} className={`${panel} pressable w-full flex items-center gap-3 text-left`}>
        <img src={photoUrl} alt={copy.photo} className="h-20 w-16 rounded-lg object-cover border border-[#E2E8F0]" />
        <span className="flex-1"><span className="block font-semibold">{copy.photo}</span><span className="text-sm text-[#64748B]">{copy.zoomIn}</span></span>
        <MagnifyingGlassPlus size={22} className="text-[#3B7CB9]" />
      </button> : <p className="text-sm text-[#64748B]">{copy.noPhoto}</p>}

      <div role="status" className={`rounded-xl p-3 text-sm flex gap-2 ${status.problems || status.unchecked ? 'bg-amber-50 text-amber-900' : 'bg-[#E6F0FA] text-[#1F4E7A]'}`}>
        {status.problems || status.unchecked ? <WarningCircle size={20} className="shrink-0" /> : <CheckCircle size={20} className="shrink-0" />}
        <span>{status.problems ? copy.toFix(status.problems) : status.unchecked ? copy.toCheck(status.unchecked) : copy.allChecked}</span>
      </div>
      {mismatch && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        {copy.pageTotal(formatMoney(mismatch.written, mismatch.currency), formatMoney(mismatch.rows, mismatch.currency))}</p>}

      <ul className="space-y-2" aria-label={copy.title}>{rows.map(row => <li key={row.key}>
        <RowCard row={row} copy={copy} problems={rowProblems(row, businessDate, shop.currency)} product={row.itemId ? itemById.get(row.itemId) : undefined}
          onOpen={() => setEditing({ row, isNew: false })} />
      </li>)}</ul>
      <Button variant="secondary" onClick={() => setEditing({ row: blankRow(crypto.randomUUID(), pageDate(rows, businessDate), shop.currency as Currency), isNew: true })}>
        <Plus size={18} weight="bold" />{copy.addEntry}</Button>

      <section className={`${panel} space-y-2`} aria-label={copy.totals}>
        <h2 className="font-bold">{copy.totals}</h2>
        {(['sale', 'expense'] as const).map(type => <div key={type} className="flex justify-between gap-3 text-sm">
          <span className="text-[#64748B]">{type === 'sale' ? copy.sales : copy.expenses}</span>
          <span className="font-semibold tabular-nums text-right">{(['USD', 'KHR'] as const).filter(c => totals[type][c] !== undefined)
            .map(c => formatMoney(totals[type][c]!, c)).join(' · ') || copy.none}</span>
        </div>)}
      </section>

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!nativeButton && <Button disabled={!rows.length || busy} onClick={primary}>{status.ready ? copy.save(rows.length) : copy.checkFirst(pending.length)}</Button>}
      <Button variant="tertiary" disabled={busy} onClick={() => setConfirming('discard')}>{copy.discard}</Button>
    </>)}

    {editing && <RowEditor shopCurrency={shop.currency as Currency} key={editing.row.key} initial={editing.row} isNew={editing.isNew} items={items} copy={copy} businessDate={businessDate}
      onClose={() => setEditing(null)} onDone={commit}
      onDelete={() => { setRows(current => current.filter(r => r.key !== editing.row.key)); setEditing(null); }} />}
    {zoom && photoUrl && <PhotoZoom url={photoUrl} copy={copy} onClose={() => setZoom(false)} />}
    <ConfirmDialog open={confirming === 'save'} title={copy.confirmTitle(rows.length)} body={copy.confirmBody(counts.sale, counts.expense)}
      confirmLabel={copy.confirm} cancelLabel={copy.back} busy={busy} onConfirm={() => void save()} onCancel={() => setConfirming(null)} />
    <ConfirmDialog open={confirming === 'discard'} title={copy.discardTitle} body={copy.discardBody} destructive
      confirmLabel={copy.discardConfirm} cancelLabel={copy.back} busy={busy} onConfirm={() => void discard()} onCancel={() => setConfirming(null)} />
  </>;
}

/** After saving (or when opening a page that is already saved): what was added, per type and currency. */
function CaptureSaved({ result, otherDays = false, noticeSent = false, copy }: { result: api.CaptureSaveResult; otherDays?: boolean; noticeSent?: boolean; copy: Copy }) {
  const { navigate } = useApp();
  const app = getMiniApp();
  const sums = (type: 'sales_minor' | 'expenses_minor') => (['USD', 'KHR'] as const)
    .filter(c => (result.totals?.[c]?.[type] ?? 0) > 0).map(c => formatMoney(result.totals[c]![type], c)).join(' · ');
  return <section className={`${panel} space-y-4 text-center`} aria-live="polite">
    <CheckCircle size={48} weight="fill" className="mx-auto text-[#1F7A4D]" />
    <h2 className="text-xl font-bold">{copy.doneTitle(result.saved)}</h2>
    <dl className="space-y-2 text-left">
      {([['sales', result.sales, 'sales_minor'], ['expenses', result.expenses, 'expenses_minor']] as const).filter(([, n]) => n > 0).map(([key, n, type]) =>
        <div key={key} className="flex justify-between gap-3"><dt className="text-[#64748B]">{copy[key]} · {copy.doneCount(n)}</dt>
          <dd className="font-bold tabular-nums">{sums(type)}</dd></div>)}
    </dl>
    <p className="text-sm text-[#475569]">{copy.doneDates}{otherDays ? ` ${copy.doneOtherDays}` : ''}</p>
    {noticeSent && <p role="status" className="text-sm text-[#1F4E7A]">{copy.doneTelegram}</p>}
    <Button onClick={() => navigate('home', { replace: true })}>{copy.home}</Button>
    {app?.close && <Button variant="secondary" onClick={() => app.close?.()}>{copy.another}</Button>}
    {app?.close && <p className="text-xs text-[#64748B]">{copy.anotherHint}</p>}
  </section>;
}

function RowCard({ row, copy, problems, product, onOpen }: { row: DraftRow; copy: Copy; problems: Field[]; product?: MatchableItem; onOpen: () => void }) {
  const amount = rowAmount(row);
  const unit = row.currency ? parsePrice(row.unitPrice, row.currency) : null;
  const warn = (f: Field) => problems.includes(f) || (!row.checked && row.flags.includes(f));
  const mark = (f: Field, text: ReactNode) => <span className={warn(f) ? 'rounded bg-amber-100 px-1 text-amber-900' : ''}>{text}</span>;
  return <button type="button" onClick={onOpen} className={`${panel} pressable w-full text-left space-y-1.5 ${problems.length ? 'border-red-300' : !row.checked ? 'border-amber-300' : ''}`}>
    <div className="flex items-center justify-between gap-2">
      {mark('type', <StatusBadge tone={row.type ? 'neutral' : 'warning'}>{row.type === 'sale' ? copy.sale : row.type === 'expense' ? copy.expense : copy.chooseType}</StatusBadge>)}
      {problems.length ? <StatusBadge tone="error">{copy.incomplete}</StatusBadge>
        : !row.checked ? <StatusBadge tone="warning">{copy.check}</StatusBadge> : <NotePencil size={18} className="text-[#94A3B8]" />}
    </div>
    <p className="font-semibold break-words">{mark('item', row.name || '—')}{product && <span className="ml-2 text-xs font-normal text-[#64748B]">· {copy.linked}</span>}</p>
    <p className="text-sm text-[#475569] tabular-nums flex flex-wrap gap-x-2">
      {mark('date', row.date || '—')}
      {row.type === 'sale' && <span>{mark('qty', row.qty || '?')} × {mark('unit_price', unit !== null && row.currency ? formatMoney(unit, row.currency) : row.unitPrice || '?')}</span>}
      {mark('currency', row.currency ?? '?')}
    </p>
    <p className="text-lg font-bold tabular-nums">{mark('amount', amount !== null && row.currency ? formatMoney(amount, row.currency) : '—')}</p>
  </button>;
}

function RowEditor({ initial, isNew, items, copy, businessDate, shopCurrency, onClose, onDone, onDelete }: {
  initial: DraftRow; isNew: boolean; items: MatchableItem[]; copy: Copy; businessDate: string; shopCurrency: Currency;
  onClose: () => void; onDone: (row: DraftRow) => void; onDelete: () => void;
}) {
  const [row, setRow] = useState(initial);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<DraftRow>) => setRow(r => ({ ...r, ...patch }));
  const problems = rowProblems(row, businessDate, shopCurrency);
  const wrongCurrency = Boolean(row.currency && row.currency !== shopCurrency);
  const show = (f: Field) => !problems.includes(f) ? undefined
    : f === 'currency' && wrongCurrency ? copy.wrongCurrency(shopCurrency)
    : tried || initial.flags.length === 0 || row !== initial ? copy.errors[f] : undefined;
  const hint = (f: Field, written?: string | null) => !initial.checked && initial.flags.includes(f)
    ? [copy.unsure, written ? copy.written(written) : ''].filter(Boolean).join(' · ') : undefined;
  const choices = items.filter(i => i.active && i.currency === row.currency);
  const amount = rowAmount(row);
  const select = 'w-full min-h-[48px] rounded-xl border border-[#E2E8F0] bg-white px-3 text-[15px]';

  return <BottomSheet open onClose={onClose} title={isNew ? copy.newTitle : copy.editTitle}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); setTried(true); if (!problems.length) onDone({ ...row, checked: true }); }}>
      <div className="space-y-1.5"><p className="text-[14px] font-semibold">{copy.type}</p>
        <SegmentedControl options={[{ value: 'sale', label: copy.sale }, { value: 'expense', label: copy.expense }]} value={row.type ?? ('' as 'sale')}
          onChange={type => set({ type, itemId: type === 'sale' ? row.itemId : null })} />
        {show('type') && <p className="text-[12px] text-[#DC2626] font-medium">{show('type')}</p>}</div>
      <FormField label={copy.date} type="date" value={row.date} min="2000-01-01" max={businessDate} onChange={e => set({ date: e.target.value })}
        error={show('date')} helper={hint('date', row.written?.date)} />
      <div className="space-y-1.5"><p className="text-[14px] font-semibold">{copy.currency}</p>
        <SegmentedControl options={[{ value: 'USD', label: 'USD $' }, { value: 'KHR', label: 'KHR ៛' }]} value={row.currency ?? ('' as Currency)}
          onChange={currency => set({ currency, itemId: items.find(i => i.id === row.itemId)?.currency === currency ? row.itemId : null })} />
        {(show('currency') || hint('currency')) && <p className={`text-[12px] ${show('currency') ? 'text-[#DC2626] font-medium' : 'text-amber-800'}`}>{show('currency') ?? hint('currency')}</p>}</div>
      {row.type === 'sale' && choices.length > 0 && <div className="space-y-1.5">
        <label htmlFor="capture-product" className="text-[14px] font-semibold">{copy.product}</label>
        <select id="capture-product" className={select} value={row.itemId ?? ''} onChange={e => {
          const item = choices.find(i => i.id === e.target.value);
          set({ itemId: item?.id ?? null, ...(item && !row.name.trim() ? { name: item.name } : {}) });
        }}>
          <option value="">{copy.noProduct}</option>
          {choices.map(i => <option key={i.id} value={i.id}>{i.name}{i.name_km && i.name_km !== i.name ? ` · ${i.name_km}` : ''}</option>)}
        </select>
        <p className="text-[12px] text-[#64748B]">{copy.productHint}</p></div>}
      <FormField label={row.type === 'expense' ? copy.nameOptional : copy.name} value={row.name} maxLength={120} onChange={e => set({ name: e.target.value })}
        error={show('item')} helper={hint('item')} />
      {row.type === 'expense' ? <>
        <FormField label={copy.amount} inputMode="decimal" value={row.amount} onChange={e => set({ amount: e.target.value })}
          suffix={row.currency === 'KHR' ? '៛' : '$'} error={show('amount')} helper={hint('amount', row.written?.amount)} />
        <div className="space-y-1.5"><label htmlFor="capture-category" className="text-[14px] font-semibold">{copy.category}</label>
          <select id="capture-category" className={select} value={row.category} onChange={e => set({ category: e.target.value as DraftRow['category'] })}>
            {CAPTURE_CATEGORIES.map(c => <option key={c} value={c}>{copy.categories[c]}</option>)}</select></div>
      </> : <>
        <div className="grid grid-cols-2 gap-3">
          <FormField label={copy.qty} inputMode="numeric" value={row.qty} onChange={e => set({ qty: e.target.value })} error={show('qty')} helper={hint('qty', row.written?.qty)} />
          <FormField label={copy.unitPrice} inputMode="decimal" value={row.unitPrice} onChange={e => set({ unitPrice: e.target.value })}
            suffix={row.currency === 'KHR' ? '៛' : '$'} error={show('unit_price')} helper={hint('unit_price', row.written?.unit_price)} />
        </div>
        <p className="text-sm flex justify-between"><span className="text-[#64748B]">{copy.lineTotal}</span>
          <span className="font-bold tabular-nums">{amount !== null && row.currency ? formatMoney(amount, row.currency) : '—'}</span></p>
        {hint('amount', row.written?.amount) && <p className="text-[12px] text-amber-800">{copy.amount}: {hint('amount', row.written?.amount)}</p>}
        {show('amount') && <p className="text-[12px] text-[#DC2626] font-medium">{show('amount')}</p>}
      </>}
      <Button type="submit">{copy.done}</Button>
      {!isNew && <Button type="button" variant="tertiary" className="!text-[#DC2626]" onClick={onDelete}>{copy.remove}</Button>}
    </form>
  </BottomSheet>;
}

function PhotoZoom({ url, copy, onClose }: { url: string; copy: Copy; onClose: () => void }) {
  const [big, setBig] = useState(false);
  return <div role="dialog" aria-modal="true" aria-label={copy.photo} className="absolute inset-0 z-50 flex flex-col bg-black">
    <div className="flex justify-end p-2"><Button variant="secondary" size="md" fullWidth={false} onClick={onClose}>{copy.closePhoto}</Button></div>
    <div className="flex-1 overflow-auto" style={{ touchAction: 'pan-x pan-y pinch-zoom' }}>
      <img src={url} alt={copy.photo} onClick={() => setBig(v => !v)}
        className={big ? 'max-w-none w-[220%]' : 'w-full h-full object-contain'} />
    </div>
  </div>;
}
