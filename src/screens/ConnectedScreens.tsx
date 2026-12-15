import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as api from '../lib/db';
import { weightedAverageCost, checkoutWarnings } from '../lib/profit';
import { useApp } from '../context/AppContext';
import { useConnectedRequired, useRead } from '../context/ConnectedContext';
import { productFromRow } from '../data/repository';
import { formatMinor, toMinor } from '../data/repositoryMoney';
import { readSalesRange } from '../data/salesRead';
import { parseLaunchTarget } from '../data/launchTarget';
import { parsePrice, priceToInput } from '../onboarding/money';
import { connectedText } from '../i18n/connected';
import { experience, writeError } from '../i18n/profitExperience';
import { t } from '../i18n/translations';
import { BottomNav, TAB_ROOTS } from '../components/BottomNav';
import { BottomSheet, Button, ConfirmDialog, FormField, SkeletonCard, TopHeader, type ApprovalChange, type ApprovalScope } from '../components/ui';
import { ArrowClockwise, CaretRight, CheckCircle } from '@phosphor-icons/react';
import { formatBusinessDay } from '../i18n/dates';
import { ProductVisual } from '../components/ProductVisual';
import { CATEGORY_PRESETS, VISUAL_CHOICES } from './ProductScreens';
import { InvoiceTemplateScreen } from './InvoiceTemplateScreen';
import { readProductPhoto } from '../utils/productPhoto';
import { downloadOwnerDocument } from '../services/documents';
import type { InvoiceTemplate, Product } from '../types/kamrai';

const panel = 'rounded-2xl bg-surface p-4 space-y-3';
function useCopy() { return connectedText(useApp().shop.language); }
function Frame({ title, subtitle, right, children, tabs = true }: { title: string; subtitle?: string; right?: ReactNode; children: ReactNode; tabs?: boolean }) {
  const { goBack, shop, screen } = useApp();
  return <div className="flex-1 min-h-0 flex flex-col bg-canvas text-ink overflow-hidden">
    <TopHeader title={title} subtitle={subtitle ?? (title !== shop.name ? shop.name : undefined)} onBack={TAB_ROOTS.includes(screen) ? undefined : goBack} rightSlot={right} />
    <main className="flex-1 overflow-y-auto px-4 pt-2 pb-6 space-y-5">{children}</main>{tabs && <BottomNav />}</div>;
}
function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const { shop } = useApp();
  return <div className="rounded-2xl bg-loss-soft p-4 space-y-3 text-loss-strong"><p role="alert">{writeError(error, shop.language)}</p>{retry && <Button variant="secondary" onClick={retry}>{experience(shop.language).retry}</Button>}</div>;
}
function ReadState({ read }: { read: { loading: boolean; error?: unknown; reload: () => void } }) {
  return read.loading ? <SkeletonCard /> : read.error ? <ErrorState error={read.error} retry={read.reload} /> : null;
}
type AskOptions = { changes?: ApprovalChange[]; scope?: ApprovalScope; scopeLabel?: string; destructive?: boolean };
function useApproval() {
  const { shop, showToast, repositoryStatus } = useApp(); const copy = useCopy(); const connected = useConnectedRequired();
  const [pending, setPending] = useState<{ title: string; body: string; work: () => Promise<unknown>; opts: AskOptions } | null>(null);
  const [busy, setBusy] = useState(false); const lock = useRef(false); const [error, setError] = useState<unknown>();
  const scopeLabels: Record<ApprovalScope, string> = { future: copy.scopeFuture, past: copy.scopePast, record: copy.scopeRecord };
  const opts = pending?.opts ?? {};
  return { ask: (title: string, body: string, work: () => Promise<unknown>, options: AskOptions = {}) => { setError(undefined); setPending({ title, body, work, opts: options }); },
    dialog: <><ConfirmDialog open={Boolean(pending)} busy={busy} title={pending?.title ?? ''} body={`${pending?.body ?? ''}${error ? `\n${(error instanceof Error && error.message === 'pending_sync' ? copy.pending : writeError(error, shop.language))}` : ''}`}
      changes={opts.changes} changeHeaders={{ before: copy.current, after: copy.next }} destructive={opts.destructive}
      scope={opts.scope ? { kind: opts.scope, label: opts.scopeLabel ?? scopeLabels[opts.scope] } : undefined}
      confirmLabel={busy ? experience(shop.language).saving : copy.confirm} cancelLabel={copy.cancel} onCancel={() => { if (!lock.current) setPending(null); }} onConfirm={() => {
        if (!pending || lock.current) return;
        if (repositoryStatus !== 'saved') { setError(new Error('pending_sync')); return; }
        if (!navigator.onLine) { setError(new Error('network')); return; }
        lock.current = true; setBusy(true); setError(undefined);
        void pending.work().then(() => { connected.refresh(); setPending(null); showToast(copy.saved); }).catch(setError).finally(() => { lock.current = false; setBusy(false); });
      }} /></> };
}
/** Profit as the hero number, then how it was reached (sales → goods cost → gross → expenses). */
function Summary({ rows }: { rows: api.ProfitSummaryRow[] }) {
  const { shop, repositoryStatus } = useApp(); const copy = useCopy();
  const money = (n: number, c: api.Currency) => formatMinor(n, c);
  return <>{repositoryStatus !== 'saved' && <p role="status" className="rounded-xl bg-warn-soft p-3 text-[14px] text-warn">{copy.pending}</p>}
    {rows.filter(row => row.currency === shop.currency || row.sales_count || row.refunds_minor || row.operating_expenses_minor).map(row => {
      const currency = row.currency as api.Currency;
      const complete = repositoryStatus === 'saved' && row.profit_complete && row.estimated_profit_minor !== null && row.gross_profit_minor !== null;
      const lines: [string, string, boolean?][] = [
        [copy.sales, money(row.net_sales_minor, currency)],
        ...(row.refunds_minor ? [[copy.refunds, money(row.refunds_minor, currency)] as [string, string]] : []),
        [copy.costs, `− ${money(row.known_cost_minor, currency)}`],
        ...(complete ? [[copy.gross, money(row.gross_profit_minor!, currency), true] as [string, string, boolean]] : []),
        [copy.expenses, `− ${money(row.operating_expenses_minor, currency)}`],
      ];
      return <section key={row.currency} className="rounded-[20px] bg-surface p-4 space-y-4" aria-label={`${copy.estimate} ${currency}`}>
        <div className="space-y-1">
          <p className="text-[14px] text-ink-muted">{copy.estimate} · {currency}</p>
          <h2 className={`text-[34px] leading-[1.3] font-bold tabular-nums ${complete && row.estimated_profit_minor! < 0 ? 'text-loss' : 'text-ink'}`} data-testid={`profit-${currency}`}>{complete ? money(row.estimated_profit_minor!, currency) : copy.incomplete}</h2>
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
            {complete && Number(row.sales_count) > 0 && <span className="rounded-full bg-brand-soft px-2.5 py-0.5 font-semibold text-brand-strong">{copy.complete}</span>}
            <span>{copy.salesCount.replace('{n}', String(row.sales_count ?? 0))}</span>
          </p>
        </div>
        {!complete && <div className="rounded-xl bg-warn-soft p-3 text-[14px] text-warn space-y-1"><p>{copy.missing}: {row.unknown_cost_lines}</p><p>{copy.known}: {money(row.known_contribution_minor, currency)}</p></div>}
        <dl className="divide-y divide-line border-t border-line text-[14px]">{lines.map(([label, value, strong]) =>
          <div key={label} className="flex items-baseline justify-between gap-3 py-2"><dt className={strong ? 'font-semibold text-ink' : 'text-ink-muted'}>{label}</dt><dd className={`tabular-nums ${strong ? 'font-bold' : 'font-semibold'}`}>{value}</dd></div>)}</dl>
        <p className="text-[13px] text-ink-muted leading-[1.6]">{copy.explanation}</p>
      </section>;
    })}</>;
}
const actionTone = (kind: api.ProfitAction['kind']) => kind === 'price_below_cost' || kind === 'loss_sales' ? 'border-loss' : kind === 'day_unreviewed' ? 'border-info' : 'border-warn-accent';
function period(action: api.ProfitAction, lang: 'en' | 'km') {
  const from = formatBusinessDay(action.period.from, lang), to = formatBusinessDay(action.period.to, lang);
  return from === to ? from : `${from} – ${to}`;
}
function impact(action: api.ProfitAction) { return action.currency ? formatMinor(action.impact_minor, action.currency as api.Currency) : String(action.impact_minor); }
function ActionEditor({ action, close }: { action: api.ProfitAction; close: () => void }) {
  const app = useApp(); const { bootstrap, refresh } = useConnectedRequired(); const copy = useCopy(); const approval = useApproval();
  const product = app.products.find(p => p.id === action.subject_id);
  const currency = (action.currency ?? app.shop.currency) as api.Currency;
  const [raw, setRaw] = useState(action.fix === 'edit_price' && product ? priceToInput(toMinor(product.price, currency, app.shop.exchangeRate), currency) : '');
  const [confirmedEvidence, setConfirmedEvidence] = useState(false);
  const isCost = action.fix === 'set_cost' || action.fix === 'set_line_cost';
  const evidence = useRead(async () => {
    if (!action.evidence.length) return [];
    const rows = await readSalesRange(bootstrap.shop_id, action.period.from, action.period.to);
    return rows.flatMap(sale => sale.lines.filter(line => action.evidence.includes(line.id)).map(line => ({ ...line, date: sale.business_date, currency: sale.currency })));
  }, [action]);
  const amount = parsePrice(raw, currency);
  const stock = /^\d+$/.test(raw) && Number(raw) <= 1_000_000 ? Number(raw) : null;
  const updateProduct = (row: api.Item) => app.applyServerProduct(productFromRow(row, app.shop));
  const after = async () => { await app.reloadRepository(); refresh(); close(); };
  const title = copy[action.kind];
  const shopMoney = (n: number) => formatMinor(toMinor(n, app.shop.currency, app.shop.exchangeRate), app.shop.currency);
  const currentPrice = product ? shopMoney(product.price) : undefined;
  const currentCost = product ? (product.cost === null ? copy.unknown : shopMoney(product.cost)) : copy.unknown;
  return <><BottomSheet open onClose={close} title={title}>
    <div className="space-y-4 text-[15px]">
      <div className="rounded-xl bg-canvas p-3 space-y-1">
        <p className="font-bold break-words">{action.subject_name}</p>
        <p className="text-[13px] text-ink-muted">{period(action, app.shop.language)} · {action.line_count} · {copy.evidence}</p>
        <p className={action.kind === 'price_below_cost' || action.kind === 'loss_sales' ? 'font-semibold text-loss' : 'font-semibold'}>{action.kind === 'negative_stock' ? copy.stock : action.kind === 'missing_cost' ? copy.unknownRevenue : action.kind === 'price_below_cost' ? copy.unitShortfall : copy.recordedLoss}: {impact(action)}</p>
        {product && <p>{copy.currentPrice}: {currentPrice}</p>}
        {product && <p>{copy.cost}: {currentCost}</p>}
      </div>
      <FormField label={action.fix === 'adjust_stock' ? copy.stock : action.fix === 'edit_price' ? copy.price : copy.cost} inputMode={currency === 'USD' ? 'decimal' : 'numeric'} value={raw} onChange={e => { setRaw(e.target.value); setConfirmedEvidence(false); }} />
      <p className="text-[13px] text-ink-muted">{action.fix === 'set_line_cost' ? copy.evidenceHint : copy.futureOnly}</p>
      {action.fix === 'edit_price' && product && <Button disabled={amount === null} onClick={() => approval.ask(title, `${product.name}. ${copy.pastSafe}`, async () => { updateProduct(await api.updateItem(product.id, { price_minor: amount! })); await after(); },
        { scope: 'future', changes: [{ label: copy.price, before: currentPrice, after: formatMinor(amount!, currency) }] })}>{copy.savePrice}</Button>}
      {action.fix === 'adjust_stock' && product && <Button disabled={stock === null} onClick={() => approval.ask(title, product.name, async () => { await app.correctStock(product.id, stock!); await after(); },
        { scope: 'record', changes: [{ label: copy.stock, before: String(product.stock ?? '—'), after: String(stock) }] })}>{copy.correctStock}</Button>}
      {action.fix === 'set_cost' && product && <Button disabled={amount === null} onClick={() => approval.ask(copy.futureCost, `${product.name}. ${copy.futureOnly}`, async () => { updateProduct(await api.setItemCost(product.id, amount!, 'Owner confirmed')); refresh(); },
        { scope: 'future', changes: [{ label: copy.cost, before: currentCost, after: formatMinor(amount!, currency) }] })}>{copy.saveCost}</Button>}
      {(isCost || action.evidence.length > 0) && <section className="space-y-3">
        <h3 className="font-bold">{copy.evidence}</h3><ReadState read={evidence} />
        <ul className="divide-y divide-line rounded-xl border border-line text-[14px]">{evidence.data?.map(line => <li key={line.id} className="px-3 py-2">{line.date} · {line.name} × {line.qty} · {formatMinor(line.line_net_minor, line.currency as api.Currency)}</li>)}</ul>
        {isCost && <><label className="flex gap-3 items-start min-h-12"><input type="checkbox" className="mt-1 size-5 accent-brand" checked={confirmedEvidence} onChange={e => setConfirmedEvidence(e.target.checked)} /><span>{copy.evidenceHint}</span></label>
        <Button disabled={amount === null || !confirmedEvidence || evidence.loading || !!evidence.error || evidence.data?.length !== action.evidence.length || !action.evidence.length}
          onClick={() => approval.ask(copy.backfill, `${action.subject_name}. ${copy.evidenceHint}`, async () => {
            if (action.fix === 'set_line_cost') await api.setSaleLineCost(bootstrap.shop_id, action.evidence, amount!);
            else await api.backfillSaleCosts(action.subject_id, amount!, action.evidence);
            await after();
          }, { scope: 'past', scopeLabel: `${copy.scopePast} · ${action.evidence.length}`, changes: [{ label: `${copy.cost} × ${action.evidence.length}`, before: copy.unknown, after: formatMinor(amount!, currency) }] })}>{copy.backfill}</Button></>}
      </section>}
      {action.kind !== 'missing_cost' && <Button variant="tertiary" onClick={() => approval.ask(copy.dismiss, action.subject_name, async () => { await api.dismissAction(bootstrap.shop_id, action.kind as api.DismissableActionKind, action.subject_id); close(); })}>{copy.dismiss}</Button>}
    </div>
  </BottomSheet>{approval.dialog}</>;
}
function ListRow({ label, onClick, done }: { label: string; onClick: () => void; done?: boolean }) {
  return <button type="button" onClick={onClick} className="pressable w-full min-h-[56px] px-4 flex items-center justify-between gap-3 text-left font-semibold">
    <span>{label}</span>{done ? <CheckCircle size={20} weight="fill" className="text-gain shrink-0" aria-hidden /> : <CaretRight size={18} className="text-ink-faint shrink-0" aria-hidden />}</button>;
}
export function ConnectedHome({ actionsOnly = false }: { actionsOnly?: boolean }) {
  const app = useApp(); const connected = useConnectedRequired(); const copy = useCopy(); const approval = useApproval();
  const read = useRead(async () => { const value = await api.getHomeOverview(connected.bootstrap.shop_id); if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.date) || !Array.isArray(value.summary) || !Array.isArray(value.actions) || !value.review) throw new Error('bad_input'); return value; }, [connected.bootstrap.shop_id, connected.revision, app.sales, app.expenses, app.repositoryStatus]);
  const [active, setActive] = useState<api.ProfitAction | null>(null);
  useEffect(() => { if (read.data?.date) connected.setBusinessDate(read.data.date); }, [read.data?.date]);
  const lang = app.shop.language;
  const refresh = <button type="button" aria-label={copy.refresh} onClick={() => { void read.reload(); }} className="pressable w-11 h-11 rounded-xl flex items-center justify-center text-ink-muted hover:bg-surface"><ArrowClockwise size={20} weight="bold" aria-hidden /></button>;
  return <Frame title={actionsOnly ? copy.actions : app.shop.name} subtitle={read.data ? formatBusinessDay(read.data.date, lang) : undefined} right={refresh}><ReadState read={read} />
    {!read.loading && read.data && <>
      {!actionsOnly && <Summary rows={read.data.summary} />}
      <section className="space-y-3" aria-label={copy.actions}>
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-[17px] font-bold">{copy.actions}</h2>
          <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${read.data.actions.length ? 'bg-loss-soft text-loss-strong' : 'bg-brand-soft text-brand-strong'}`}>{read.data.actions.length ? `${copy.attention} · ${read.data.actions.length}` : copy.allClear}</span>
        </div>
        {!read.data.actions.length && <div className={panel}><p className="font-semibold">{copy.noActions}</p><p className="text-[13px] text-ink-muted">{copy.noActionsHint}</p></div>}
        {read.data.actions.map(action => <article key={`${action.kind}:${action.subject_id}`} className={`rounded-2xl bg-surface p-4 space-y-2 border-l-4 ${actionTone(action.kind)}`}>
          <div className="flex items-start justify-between gap-3"><h3 className="font-bold">{copy[action.kind]}</h3><span className={`shrink-0 font-bold tabular-nums ${action.kind === 'price_below_cost' || action.kind === 'loss_sales' ? 'text-loss' : 'text-ink'}`}>{impact(action)}</span></div>
          <p className="break-words">{action.subject_name}</p>
          <p className="text-[13px] text-ink-muted">{period(action, lang)}</p>
          <div className="flex items-center gap-2 pt-1">
            <Button size="md" fullWidth={false} variant="secondary" disabled={app.repositoryStatus !== 'saved'} onClick={() => { if (action.fix === 'review_day') { connected.setReviewDate(action.subject_id); app.navigate('daily-review'); } else setActive(action); }}>{copy.inspect}</Button>
            {action.fix === 'review_day' && <Button size="md" fullWidth={false} variant="tertiary" onClick={() => approval.ask(copy.dismiss, action.subject_name, () => api.dismissAction(connected.bootstrap.shop_id, action.kind as api.DismissableActionKind, action.subject_id))}>{copy.dismiss}</Button>}
          </div>
        </article>)}
      </section>
      {!actionsOnly && <div className="grid grid-cols-2 gap-2"><Button onClick={() => app.navigate('pos')}>{copy.sell}</Button><Button variant="secondary" onClick={() => app.navigate('add-expense')}>{copy.addExpense}</Button></div>}
    </>}
    <div className="rounded-2xl bg-surface divide-y divide-line overflow-hidden">
      {!read.loading && read.data && <ListRow label={read.data.review.confirmed_at ? copy.reviewed : copy.review} done={Boolean(read.data.review.confirmed_at)} onClick={() => { connected.setReviewDate(read.data!.date); app.navigate('daily-review'); }} />}
      <ListRow label={copy.records} onClick={() => app.navigate('sales-history')} />
    </div>
    {active && <ActionEditor action={active} close={() => setActive(null)} />}{approval.dialog}
  </Frame>;
}
export function ConnectedReview() {
  const app = useApp(); const c = useConnectedRequired(); const copy = useCopy(); const approval = useApproval();
  const [date, setDate] = useState(c.reviewDate ?? c.businessDate); const [confirmed, setConfirmed] = useState(false);
  const read = useRead(() => api.getProfitSummary(c.bootstrap.shop_id, date, date), [date, c.revision]);
  return <Frame title={copy.review}><FormField label={copy.review} type="date" max={c.businessDate} value={date} onChange={e => { setDate(e.target.value); setConfirmed(false); }} />
    <ReadState read={read} />{!read.loading && read.data && <Summary rows={read.data} />}
    <p>{copy.reviewHint}</p><Button variant="secondary" onClick={() => app.navigate('add-expense')}>{copy.addExpense}</Button>
    <label className="flex min-h-12 items-start gap-3"><input type="checkbox" className="mt-1 size-5" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /><span>{copy.confirmReview}</span></label>
    <Button disabled={!confirmed || !date || date > c.businessDate || read.loading || !!read.error || app.repositoryStatus !== 'saved'} onClick={() => approval.ask(copy.finishReview, `${formatBusinessDay(date, app.shop.language)}: ${copy.confirmReview}`, async () => { await api.confirmDay(c.bootstrap.shop_id, date, true); setConfirmed(false); app.navigate('home'); }, { scope: 'record' })}>{copy.finishReview}</Button>
    {app.repositoryStatus !== 'saved' && <p role="status">{copy.pending}</p>}{approval.dialog}
  </Frame>;
}
export function ConnectedProducts() {
  const app = useApp(); const copy = useCopy();
  return <Frame title={copy.products}><Button onClick={() => { app.setSelectedProductId(null); app.navigate('add-product'); }}>{copy.create}</Button>
    {!app.products.length && <p>{copy.noRecords}</p>}
    {app.products.filter(p => !p.archived).map(p => <button key={p.id} className={`${panel} w-full text-left`} onClick={() => { app.setSelectedProductId(p.id); app.navigate('product-detail'); }}>
      <span className="flex items-center gap-3"><ProductVisual visual={p.visual} photoUrl={p.photoUrl} size="sm" /><span><span className="block font-bold break-words">{p.name}</span><span className="block text-[13px] text-ink-muted">{p.category}</span></span></span><span className="block text-sm">{copy.price}: {formatMinor(toMinor(p.price, app.shop.currency, app.shop.exchangeRate), app.shop.currency)}</span>
      <span className="block text-sm">{copy.cost}: {p.cost === null ? copy.unknown : formatMinor(toMinor(p.cost, app.shop.currency, app.shop.exchangeRate), app.shop.currency)} · {copy.stock}: {p.stock ?? '—'}</span>
    </button>)}
  </Frame>;
}
export function ConnectedProduct({ create = false }: { create?: boolean }) {
  const app = useApp(); const c = useConnectedRequired(); const copy = useCopy(); const approval = useApproval();
  const launched = parseLaunchTarget(new URLSearchParams(location.search).get('go')).itemId;
  const product = create ? undefined : app.products.find(p => p.id === (app.selectedProductId ?? launched));
  const currency = app.shop.currency; const minor = (n: number) => toMinor(n, currency, app.shop.exchangeRate);
  const [name, setName] = useState(product?.name ?? '');
  const [price, setPrice] = useState(product ? priceToInput(minor(product.price), currency) : '');
  const [cost, setCost] = useState(product?.cost != null ? priceToInput(minor(product.cost), currency) : '');
  const [count, setCount] = useState(product?.stock != null ? String(product.stock) : '');
  const [qty, setQty] = useState(''); const [total, setTotal] = useState('');
  useEffect(() => { if (product) { setName(product.name); setPrice(priceToInput(minor(product.price), currency)); setCost(product.cost === null ? '' : priceToInput(minor(product.cost), currency)); setCount(product.stock == null ? '' : String(product.stock)); } }, [product?.id, product?.name, product?.price, product?.cost, product?.stock]);
  const operation = useRef<{ key: string; id: string } | null>(null);
  const stableId = (key: string) => { if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() }; return operation.current.id; };
  const priceMinor = parsePrice(price, currency), costMinor = cost.trim() ? parsePrice(cost, currency) : null;
  const stock = /^\d+$/.test(count) && Number(count) <= 1_000_000 ? Number(count) : null;
  const purchaseQty = /^\d+$/.test(qty) && Number(qty) >= 1 && Number(qty) <= 100_000 ? Number(qty) : null;
  const totalMinor = parsePrice(total, currency);
  const average = product && purchaseQty !== null && totalMinor !== null ? weightedAverageCost(product.stock ?? 0, product.cost === null ? null : minor(product.cost), purchaseQty, totalMinor) : null;
  const apply = (row: api.Item) => { app.applyServerProduct(productFromRow(row, app.shop)); c.refresh(); };
  if (!create && !product) return <Frame title={copy.products}><p>{copy.noRecords}</p><Button onClick={() => app.navigate('products')}>{copy.products}</Button></Frame>;
  return <Frame title={create ? copy.create : product!.name}>
    <section className={panel}>
      <FormField label={copy.name} maxLength={200} value={name} onChange={e => setName(e.target.value)} />
      <FormField label={`${copy.price} (${currency})`} inputMode={currency === 'USD' ? 'decimal' : 'numeric'} value={price} onChange={e => setPrice(e.target.value)} />
      {create && <><FormField label={`${copy.optionalCost} (${currency})`} inputMode={currency === 'USD' ? 'decimal' : 'numeric'} value={cost} onChange={e => setCost(e.target.value)} />
        <FormField label={copy.opening} inputMode="numeric" value={count} onChange={e => setCount(e.target.value)} /></>}
      <Button disabled={!name.trim() || priceMinor === null || (create && ((!!cost.trim() && costMinor === null) || (!!count.trim() && stock === null)))} onClick={() => approval.ask(create ? copy.create : copy.savePrice,
        `${name}: ${formatMinor(priceMinor!, currency)}. ${copy.pastSafe}`, async () => {
          if (create) {
            const key = JSON.stringify({ name, priceMinor, costMinor, stock }); const id = stableId(key);
            const existing = (await api.listItems(c.bootstrap.shop_id, { includeInactive: true })).find(p => p.id === id);
            const row = existing ?? await api.createItem({ id, shop_id: c.bootstrap.shop_id, name: name.trim(), currency,
              price_minor: priceMinor!, cost_minor: costMinor, track_stock: stock !== null, stock_qty: stock ?? 0 });
            apply(row); app.setSelectedProductId(row.id); app.navigate('products');
          } else apply(await api.updateItem(product!.id, { name: name.trim(), price_minor: priceMinor! }));
        }, { scope: create ? 'record' : 'future', changes: [
          ...(!create && product!.name !== name.trim() ? [{ label: copy.name, before: product!.name, after: name.trim() }] : []),
          { label: copy.price, before: product ? formatMinor(minor(product.price), currency) : undefined, after: priceMinor === null ? '' : formatMinor(priceMinor, currency) }] })}>{create ? copy.create : copy.savePrice}</Button>
    </section>
    {product && <>
      <section className={panel}><FormField label={`${copy.cost} (${currency})`} inputMode={currency === 'USD' ? 'decimal' : 'numeric'} value={cost} onChange={e => setCost(e.target.value)} helper={copy.futureOnly} />
        <Button disabled={!!cost.trim() && costMinor === null} onClick={() => approval.ask(copy.saveCost, `${name}: ${costMinor === null ? copy.unknown : formatMinor(costMinor, currency)}. ${copy.futureOnly}`, async () => { apply(await api.setItemCost(product.id, costMinor, 'Owner confirmed')); }, { scope: 'future', changes: [{ label: copy.cost, before: product.cost === null ? copy.unknown : formatMinor(minor(product.cost), currency), after: costMinor === null ? copy.unknown : formatMinor(costMinor, currency) }] })}>{copy.saveCost}</Button>
      </section>
      <section className={panel}><h2 className="font-bold">{copy.restock}</h2><p className="text-sm">{copy.purchaseHint}</p>
        <FormField label={copy.quantity} inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)} />
        <FormField label={`${copy.totalCost} (${currency})`} inputMode={currency === 'USD' ? 'decimal' : 'numeric'} value={total} onChange={e => setTotal(e.target.value)} />
        <p className="text-sm" data-testid="restock-average">{copy.afterCost}: {average === null ? copy.unknown : formatMinor(average, currency)}</p>
        <Button disabled={purchaseQty === null || totalMinor === null} onClick={() => approval.ask(copy.restock, `${name}: ${purchaseQty} · ${formatMinor(totalMinor!, currency)}. ${copy.afterCost}: ${average === null ? copy.unknown : formatMinor(average, currency)}`, async () => {
          await api.restockItem({ id: stableId(`restock:${product.id}:${qty}:${total}`), itemId: product.id, qty: purchaseQty!, totalCostMinor: totalMinor! });
          await app.reloadRepository(); operation.current = null; setQty(''); setTotal('');
        }, { scope: 'record', changes: [
          { label: copy.stock, before: String(product.stock ?? 0), after: String((product.stock ?? 0) + (purchaseQty ?? 0)) },
          { label: copy.cost, before: product.cost === null ? copy.unknown : formatMinor(minor(product.cost), currency), after: average === null ? copy.unknown : formatMinor(average, currency) }] })}>{copy.restock}</Button>
      </section>
      <section className={panel}><FormField label={copy.stock} inputMode="numeric" value={count} onChange={e => setCount(e.target.value)} />
        <Button disabled={stock === null} onClick={() => approval.ask(copy.correctStock, name, () => app.correctStock(product.id, stock!), { scope: 'record', changes: [{ label: copy.stock, before: String(product.stock ?? '—'), after: String(stock) }] })}>{copy.correctStock}</Button>
      </section>
      <ProductLook product={product} onSaved={apply} />
      <Button variant="danger" onClick={() => approval.ask(copy.archive, `${name}. ${copy.archiveHint}`, async () => { await api.updateItem(product.id, { active: false }); await app.reloadRepository(); app.navigate('products'); }, { scope: 'record', destructive: true })}>{copy.archive}</Button>
    </>}
    <p className="text-[13px] text-ink-muted">{copy.online}</p>{approval.dialog}
  </Frame>;
}
export function ConnectedReports() {
  const app = useApp(); const c = useConnectedRequired(); const copy = useCopy();
  const [from, setFrom] = useState(c.businessDate), [to, setTo] = useState(c.businessDate);
  const [range, setRange] = useState({ from, to });
  const summary = useRead(() => api.getProfitSummary(c.bootstrap.shop_id, range.from, range.to), [range, c.revision]);
  const products = useRead(() => api.getProductProfit(c.bootstrap.shop_id, range.from, range.to), [range, c.revision]);
  return <Frame title={copy.reports}>
    <form className={panel} onSubmit={e => { e.preventDefault(); setRange({ from, to }); }}>
      <FormField label={copy.from} type="date" required value={from} onChange={e => setFrom(e.target.value)} />
      <FormField label={copy.to} type="date" required max={c.businessDate} value={to} onChange={e => setTo(e.target.value)} />
      <Button>{copy.refresh}</Button>
    </form><ReadState read={summary} />{!summary.loading && summary.data && <Summary rows={summary.data} />}
    <section className={panel}><h2 className="font-bold">{copy.productProfit}</h2><ReadState read={products} />
      {!products.loading && products.data?.length === 0 && <p>{copy.noRecords}</p>}
      {!products.loading && products.data?.map((p, i) => <div key={`${p.item_id}:${i}`} className="border-t border-line pt-2 text-sm"><p className="font-bold break-words">{p.name} × {p.qty}</p>
        <p>{copy.sales}: {formatMinor(p.net_minor, app.shop.currency)}</p><p>{copy.contribution}: {p.unknown_cost_lines ? copy.incomplete : formatMinor(p.contribution_minor, app.shop.currency)}</p>
      </div>)}
    </section><Button variant="secondary" onClick={() => app.navigate('sales-history')}>{copy.records}</Button>
    <PdfButton label={`${copy.dailyPdf} · ${range.to}`} run={async () => downloadOwnerDocument('daily', { shopId: c.bootstrap.shop_id, date: range.to }, await c.client.accessToken(), `kamrai-daily-${range.to}.pdf`)} />
  </Frame>;
}
export function ConnectedHistory() {
  const app = useApp(); const c = useConnectedRequired(); const copy = useCopy();
  const read = useRead(() => api.listSales(c.bootstrap.shop_id, '1970-01-01', c.businessDate, { limit: 50 }), [c.revision]);
  const [extra, setExtra] = useState<api.SaleWithLines[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>();
  const [more, setMore] = useState(true); const loading = useRef(false);
  useEffect(() => { setExtra([]); setMore((read.data?.length ?? 0) === 50); }, [read.data]);
  const rows = [...(read.data ?? []), ...extra];
  return <Frame title={copy.records}><ReadState read={read} />{error ? <ErrorState error={error} /> : null}
    {!read.loading && !rows.length && <p>{copy.noRecords}</p>}
    {!read.loading && rows.map(sale => <button key={sale.id} className={`${panel} w-full text-left`} onClick={() => { app.setSelectedSaleId(sale.id); app.navigate('transaction-detail'); }}>
      <span className="block text-sm">{sale.business_date} · {copy[sale.status as 'completed' | 'voided' | 'refunded'] ?? sale.status}</span>
      <span className="block font-bold">{formatMinor(sale.total_minor, sale.currency as api.Currency)}</span><span className="block text-sm break-words">{sale.lines.map(line => `${line.name} × ${line.qty}`).join(', ')}</span>
    </button>)}
    {more && rows.length > 0 && <Button disabled={busy} onClick={() => {
      if (loading.current) return; loading.current = true; setBusy(true); setError(undefined);
      const last = rows.at(-1)!;
      void api.listSales(c.bootstrap.shop_id, '1970-01-01', c.businessDate, { limit: 50, before: last.created_at, beforeId: last.id })
        .then(page => { if (page.some(p => rows.some(r => r.id === p.id))) throw new Error('bad_input'); setExtra(previous => [...previous, ...page]); setMore(page.length === 50); })
        .catch(setError).finally(() => { loading.current = false; setBusy(false); });
    }}>{copy.more}</Button>}
  </Frame>;
}
export function ConnectedReceipt({ success = false }: { success?: boolean }) {
  const app = useApp(); const c = useConnectedRequired(); const copy = useCopy(); const approval = useApproval();
  const id = success ? app.lastCompletedSaleId : app.selectedSaleId;
  const queued = success && app.lastWriteStatus === 'queued';
  const read = useRead(async () => {
    if (queued || !id) return null;
    const rows = await readSalesRange(c.bootstrap.shop_id, '1970-01-01', c.businessDate);
    const sale = rows.find(row => row.id === id); if (!sale) throw new Error('sale_not_found'); return sale;
  }, [id, queued, c.revision]);
  const sale = read.data;
  const pdf = sale && !queued && <PdfButton label={copy.invoice} run={async () => downloadOwnerDocument('invoice', { shopId: c.bootstrap.shop_id, saleId: sale.id }, await c.client.accessToken(), `kamrai-invoice-${sale.business_date}.pdf`)} />;
  // After a sale: celebrate, offer the next sale. Voiding lives only on the sale detail screen.
  return <Frame title={success ? t(app.shop.language).saleRecordedTitle : copy.receipt}>
    {success && <div className="flex flex-col items-center gap-2 pt-2 text-center"><CheckCircle size={56} weight="fill" className="text-gain animate-pop-in" aria-hidden /></div>}
    {queued ? <p role="status" className="rounded-xl bg-warn-soft p-3 text-warn">{experience(app.shop.language).provisional}</p> : <ReadState read={read} />}
    {!read.loading && sale && <section className={panel}>
      <p className="text-[14px] text-ink-muted">{sale.business_date} · {copy[sale.status as 'completed' | 'voided' | 'refunded'] ?? sale.status}</p><h2 className={`text-[30px] leading-[1.3] font-bold tabular-nums ${sale.status === 'voided' ? 'line-through text-ink-muted' : ''}`}>{formatMinor(sale.total_minor, sale.currency as api.Currency)}</h2>
      <ul className="divide-y divide-line border-t border-line">{sale.lines.map(line => <li key={line.id} className="py-2.5 text-[14px] space-y-0.5"><p className="font-bold break-words">{line.name} × {line.qty}</p>
        <p className="text-ink-muted">{copy.total}: {formatMinor(line.line_net_minor, sale.currency as api.Currency)} · {copy.discount}: {formatMinor(line.discount_minor, sale.currency as api.Currency)}</p>
        <p className="text-ink-muted">{copy.cost}: {line.unit_cost_minor === null ? copy.unknown : formatMinor(line.unit_cost_minor, sale.currency as api.Currency)}</p>
      </li>)}</ul>
    </section>}
    {success ? <div className="space-y-2">
      <Button onClick={() => app.navigate('pos')}>{copy.sell}</Button>{pdf}
    </div> : <div className="space-y-2">{pdf}
      {sale && sale.status === 'completed' && sale.business_date === c.businessDate && <Button variant="danger" onClick={() => approval.ask(copy.voidSale, copy.voidHint, async () => { await api.voidSale(sale.id, 'Owner confirmed'); await app.reloadRepository(); },
        { scope: 'record', destructive: true, changes: [{ label: copy.total, before: formatMinor(sale.total_minor, sale.currency as api.Currency), after: copy.voided }] })}>{copy.voidSale}</Button>}
    </div>}
    {approval.dialog}
  </Frame>;
}
export function ConnectedSettings() {
  const app = useApp(); const c = useConnectedRequired(); const copy = useCopy(); const approval = useApproval();
  const read = useRead(() => api.getShopBootstrap(), [c.revision]);
  const [enabled, setEnabled] = useState(c.bootstrap.digest_enabled), [hour, setHour] = useState(String(c.bootstrap.report_hour));
  useEffect(() => { if (read.data) { setEnabled(read.data.digest_enabled); setHour(String(read.data.report_hour)); } }, [read.data]);
  const [name, setName] = useState(app.shop.name);
  const setLanguage = async (language: 'en' | 'km') => {
    try { await api.updateShopCustomization(c.bootstrap.shop_id, { language }); app.setLanguage(language); }
    catch (error) { app.showToast(writeError(error, app.shop.language), 'error'); }
  };
  return <Frame title={copy.settings}><section className={panel}>
    <h2 className="font-bold">{copy.shopDetails}</h2>
    <FormField label={copy.shopName} maxLength={60} value={name} onChange={e => setName(e.target.value)} />
    <Button variant="secondary" disabled={!name.trim() || name.trim() === app.shop.name} onClick={() => approval.ask(copy.saveShop, name.trim(), async () => {
      const saved = await api.updateShopCustomization(c.bootstrap.shop_id, { name: name.trim() }); app.updateShop({ name: saved.name });
    }, { scope: 'record', changes: [{ label: copy.shopName, before: app.shop.name, after: name.trim() }] })}>{copy.saveShop}</Button>
    <p>{copy.currency}: {app.shop.currency}</p><p>{copy.rate}: {app.shop.exchangeRate}</p>
    <label className="block space-y-2"><span>{copy.language}</span><select className="w-full min-h-12 border rounded-xl p-3" value={app.shop.language} onChange={e => void setLanguage(e.target.value as 'en' | 'km')}><option value="km">ខ្មែរ</option><option value="en">English</option></select></label>
    <Button variant="secondary" onClick={() => app.navigate('invoice-template')}>{copy.receiptLook}</Button>
  </section><section className={panel}><h2 className="font-bold">{copy.digest}</h2><ReadState read={read} />
    <label className="flex min-h-12 gap-3 items-center"><input type="checkbox" className="size-5" disabled={read.loading || !!read.error} checked={enabled} onChange={e => setEnabled(e.target.checked)} /><span>{enabled ? copy.enabled : copy.muted}</span></label>
    <label className="block space-y-2"><span>{copy.hour}</span><select className="w-full min-h-12 border rounded-xl p-3" disabled={read.loading || !!read.error} value={hour} onChange={e => setHour(e.target.value)}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select></label>
    <p className="text-sm">{copy.digestNote}</p>
    <Button disabled={read.loading || !!read.error} onClick={() => approval.ask(copy.saveDigest, `${enabled ? copy.enabled : copy.muted} · ${hour}:00`, async () => {
      // Each acknowledged response is reflected on refresh; never send a notification here.
      await c.client.setReportHour(c.bootstrap.shop_id, Number(hour)); await api.setDigest(c.bootstrap.shop_id, enabled);
    })}>{copy.saveDigest}</Button>
  </section>{approval.dialog}</Frame>;
}
/** Reuses the existing receipt editor; reads and saves the shop's server-side template. */
export function ConnectedInvoiceTemplate() {
  const c = useConnectedRequired(); const copy = useCopy();
  const read = useRead(() => api.getShopCustomization(c.bootstrap.shop_id), [c.bootstrap.shop_id]);
  if (read.loading || read.error || !read.data) return <Frame title={copy.receiptLook}><ReadState read={read} /></Frame>;
  return <InvoiceTemplateScreen initial={read.data.invoice_template as unknown as InvoiceTemplate} onSave={async template => {
    if (!navigator.onLine) throw new Error('network');
    await api.updateShopCustomization(c.bootstrap.shop_id, { invoice_template: template as unknown as api.ShopCustomization['invoice_template'] }); c.refresh();
  }} />;
}
function PdfButton({ label, run }: { label: string; run: () => Promise<void> }) {
  const { showToast } = useApp(); const copy = useCopy(); const [busy, setBusy] = useState(false);
  return <Button variant="secondary" disabled={busy} onClick={() => { setBusy(true); void run().catch(() => showToast(copy.pdfError, 'error')).finally(() => setBusy(false)); }}>{busy ? '…' : label}</Button>;
}
/** Category, built-in icon and optional photo (existing product editor choices); saved via set_item_metadata. */
function ProductLook({ product, onSaved }: { product: Product; onSaved: (row: api.Item) => void }) {
  const app = useApp(); const copy = useCopy();
  const [category, setCategory] = useState(product.category), [visual, setVisual] = useState(product.visual);
  const [photo, setPhoto] = useState<string | null>(product.photoUrl ?? null), [busy, setBusy] = useState(false);
  useEffect(() => { setCategory(product.category); setVisual(product.visual); setPhoto(product.photoUrl ?? null); }, [product.id, product.category, product.visual, product.photoUrl]);
  const chip = (active: boolean) => `pressable min-h-[38px] px-3 rounded-lg text-[13px] font-semibold border ${active ? 'bg-brand text-white border-brand' : 'bg-white text-ink border-line'}`;
  return <section className={panel}><h2 className="font-bold">{copy.productLook}</h2>
    <ProductVisual visual={visual} photoUrl={photo ?? undefined} size="lg" />
    <FormField label={copy.category} maxLength={120} value={category} onChange={e => setCategory(e.target.value)} />
    <div className="flex flex-wrap gap-2">{Array.from(new Set([...CATEGORY_PRESETS, product.category])).map(name =>
      <button type="button" key={name} aria-pressed={category === name} className={chip(category === name)} onClick={() => setCategory(name)}>{name}</button>)}</div>
    <p className="text-sm font-semibold">{copy.photo}</p>
    <div className="flex flex-wrap gap-2"><label className={`${chip(false)} inline-flex items-center cursor-pointer`}>{copy.uploadPhoto}
      <input type="file" accept="image/*" className="hidden" onChange={async e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
        try { setPhoto(await readProductPhoto(file)); } catch { app.showToast(copy.photoError, 'error'); } }} /></label>
      {photo && <button type="button" className={chip(false)} onClick={() => setPhoto(null)}>{copy.removePhoto}</button>}</div>
    <div className="grid grid-cols-6 gap-2">{VISUAL_CHOICES.map(v => <button type="button" key={v} aria-label={v} aria-pressed={!photo && visual === v}
      className={`pressable p-1.5 rounded-xl border flex items-center justify-center ${!photo && visual === v ? 'border-brand ring-1 ring-brand' : 'border-line bg-white'}`}
      onClick={() => { setVisual(v); setPhoto(null); }}><ProductVisual visual={v} size="sm" /></button>)}</div>
    <Button disabled={busy || !category.trim()} onClick={async () => {
      setBusy(true);
      try { onSaved(await api.setItemMetadata(product.id, { category: category.trim(), visual, photo_url: photo })); app.showToast(copy.saved); }
      catch (error) { app.showToast(writeError(error, app.shop.language), 'error'); }  // choices stay for retry
      finally { setBusy(false); }
    }}>{busy ? experience(app.shop.language).saving : copy.saveLook}</Button>
  </section>;
}
export default function ConnectedScreens() {
  const { screen } = useApp();
  switch (screen) {
    case 'home': return <ConnectedHome />;
    case 'actions': return <ConnectedHome actionsOnly />;
    case 'daily-review': return <ConnectedReview />;
    case 'products': return <ConnectedProducts />;
    case 'add-product': return <ConnectedProduct create key="create" />;
    case 'product-detail': return <ConnectedProduct key="edit" />;
    case 'reports': case 'profit-by-product': case 'profit-calc': return <ConnectedReports />;
    case 'sales-history': return <ConnectedHistory />;
    case 'sale-success': return <ConnectedReceipt success />;
    case 'transaction-detail': return <ConnectedReceipt />;
    case 'settings': case 'telegram': case 'telegram-preview': return <ConnectedSettings />;
    case 'invoice-template': return <ConnectedInvoiceTemplate />;
    default: return null;
  }
}
