import type { ReactNode } from 'react';
import { fillText, textFor, type Lang, type TextKey } from './translations';
import { formatMoney, type Currency } from './money';
import { MIN_ITEMS, progressLabel, type Flow, type ItemRow, type StepId } from './steps';
import type { ShopType } from './handoff';
import { ProductVisual } from '../components/ProductVisual';
import type { ProductVisualType } from '../types/kamrai';

const BTN = 'pressable w-full min-h-[52px] rounded-[12px] px-4 font-semibold text-[16px] leading-[26px] disabled:opacity-50';
const PRIMARY = `${BTN} bg-brand text-white active:bg-brand-strong`;
const SECONDARY = `${BTN} bg-surface text-brand border border-line-strong`;
const INPUT = 'w-full min-w-0 min-h-[48px] rounded-[12px] px-3 text-[16px] leading-[26px] bg-surface text-ink border border-line-strong focus:border-brand focus:ring-2 focus:ring-brand/20 outline-none';

export type T = ReturnType<typeof textFor>;
export const tr = (lang: Lang) => textFor(lang);

export function Layout(p: { lang: Lang; flow: Flow; step: StepId; showProgress?: boolean; title: string; children: ReactNode; footer?: ReactNode; nativeButton?: boolean }) {
  const t = tr(p.lang);
  const prog = progressLabel(p.flow, p.step);
  return (
    <main lang={p.lang}
      className="min-h-dvh bg-canvas text-ink flex flex-col">
      <div className="w-full max-w-[440px] mx-auto flex-1 flex flex-col px-5 pt-5 pb-28 gap-4">
        {p.showProgress !== false && (
          <div role="progressbar" aria-valuemin={1} aria-valuemax={prog.total} aria-valuenow={prog.current}
            aria-label={fillText(t.stepOf, prog)} className="space-y-1">
            <p className="text-[13px] leading-[20px] text-ink-muted">{fillText(t.stepOf, prog)}</p>
            <div className="h-1.5 rounded-full bg-line overflow-hidden">
              <div className="h-full bg-brand" style={{ width: `${(prog.current / prog.total) * 100}%` }} />
            </div>
          </div>
        )}
        <h1 className="text-[20px] font-bold leading-[32px]">{p.title}</h1>
        {p.children}
      </div>
      {/* with Telegram's native bottom button on screen, keep the in-page buttons clear of it */}
      {p.footer && <div className={`w-full max-w-[440px] mx-auto px-5 space-y-3 ${p.nativeButton ? 'pb-24' : 'pb-8'}`}>{p.footer}</div>}
    </main>
  );
}

export function Primary(p: { text: string; onClick: () => void; enabled: boolean; busy: boolean; hidden: boolean }) {
  if (p.hidden) return null;   // Telegram's MainButton is used instead
  return <button type="button" className={PRIMARY} disabled={!p.enabled || p.busy} onClick={p.onClick}>{p.text}</button>;
}
export function Secondary(p: { text: string; onClick: () => void; disabled?: boolean }) {
  return <button type="button" className={SECONDARY} onClick={p.onClick} disabled={p.disabled}>{p.text}</button>;
}

export function ErrorBanner(p: { lang: Lang; textKey: TextKey; onRetry?: () => void }) {
  const t = tr(p.lang);
  return (
    <div role="alert" className="rounded-[12px] p-3 bg-loss-soft border border-loss-line text-loss-strong text-[14px] leading-[22px] space-y-2">
      <p>{t[p.textKey]}</p>
      {p.onRetry && <button type="button" className="min-h-[48px] px-4 rounded-[12px] bg-loss text-white font-semibold" onClick={p.onRetry}>{t.retry}</button>}
    </div>
  );
}

export function LangSwitch(p: { lang: Lang; onChange: (l: Lang) => void }) {
  const t = tr(p.lang);
  return (
    <div role="group" aria-label={t.languageLabel} className="flex gap-2">
      {(['km', 'en'] as const).map((l) => (
        <button key={l} type="button" aria-pressed={p.lang === l} onClick={() => p.onChange(l)}
          className={`flex-1 min-h-[48px] rounded-[12px] font-semibold text-[16px] border ${p.lang === l
            ? 'bg-brand text-white border-transparent'
            : 'bg-surface text-ink border-line-strong'}`}>
          {l === 'km' ? t.langKm : t.langEn}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ screens

export function Welcome(p: { lang: Lang; onLang: (l: Lang) => void }) {
  const t = tr(p.lang);
  return <>
    <p className="text-[16px] leading-[26px]">{t.welcomeBody}</p>
    <LangSwitch lang={p.lang} onChange={p.onLang} />
  </>;
}

export function Consent(p: { lang: Lang }) {
  const t = tr(p.lang);
  const keep = [t.consentKeep1, t.consentKeep2, t.consentKeep3, t.consentKeep4, t.consentKeep5];
  return <>
    <p className="text-[16px] leading-[26px]">{t.consentIntro}</p>
    <ul className="list-disc pl-6 space-y-1 text-[16px] leading-[26px]">{keep.map((k) => <li key={k}>{k}</li>)}</ul>
    <p className="text-[16px] leading-[26px] font-semibold">{t.consentNoAudio}</p>
    <p className="text-[16px] leading-[26px]">{t.consentRights}</p>
    <p className="text-[16px] leading-[26px]">{t.consentActivity}</p>
  </>;
}

export function Declined(p: { lang: Lang; onClose: () => void }) {
  const t = tr(p.lang);
  return (
    <main lang={p.lang} className="min-h-dvh p-5 flex flex-col justify-center gap-4 bg-canvas text-ink">
      <div className="w-full max-w-[440px] mx-auto space-y-4">
        <h1 className="text-[20px] font-bold leading-[32px]">{t.declinedTitle}</h1>
        <p className="text-[16px] leading-[26px]">{t.declinedBody}</p>
        <button type="button" className={PRIMARY} onClick={p.onClose}>{t.close}</button>
      </div>
    </main>
  );
}

export function ShopBasics(p: {
  lang: Lang; name: string; type: ShopType | null; currency: Currency;
  onName: (v: string) => void; onType: (v: ShopType) => void; onCurrency: (v: Currency) => void;
}) {
  const t = tr(p.lang);
  const types: [ShopType, string][] = [['drinks_food', t.typeDrinksFood], ['accessories_goods', t.typeAccessories], ['general', t.typeGeneral]];
  const choice = (on: boolean) => `w-full min-h-[48px] rounded-[12px] px-4 text-left text-[16px] leading-[26px] border ${on
    ? 'border-brand bg-brand-soft text-ink font-semibold'
    : 'border-line-strong bg-surface text-ink'}`;
  return <>
    <label className="block space-y-1">
      <span className="text-[14px] leading-[22px] font-semibold">{t.shopNameLabel}</span>
      <input className={INPUT} value={p.name} maxLength={60} placeholder={t.shopNamePlaceholder} autoComplete="off"
        onChange={(e) => p.onName(e.target.value)} />
    </label>
    <fieldset className="space-y-2">
      <legend className="text-[14px] leading-[22px] font-semibold">{t.shopTypeLabel}</legend>
      {types.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={p.type === v} className={choice(p.type === v)} onClick={() => p.onType(v)}>{label}</button>
      ))}
    </fieldset>
    <fieldset className="space-y-2">
      <legend className="text-[14px] leading-[22px] font-semibold">{t.currencyLabel}</legend>
      {([['USD', t.currencyUsd], ['KHR', t.currencyKhr]] as [Currency, string][]).map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={p.currency === v} className={choice(p.currency === v)} onClick={() => p.onCurrency(v)}>{label}</button>
      ))}
    </fieldset>
  </>;
}

export function Items(p: {
  lang: Lang; currency: Currency; rows: ItemRow[]; badRows: string[]; validCount: number;
  onChange: (id: string, patch: Partial<ItemRow>) => void; onAdd: () => void; onDelete: (id: string) => void;
}) {
  const t = tr(p.lang);
  return <>
    <p className="text-[16px] leading-[26px] text-ink-muted">{t.itemsHint}</p>
    <ul className="space-y-3">
      {p.rows.map((r, i) => {
        const bad = p.badRows.includes(r.id);
        return (
          <li key={r.id} className="space-y-1">
            <div className="flex gap-2 items-start">
              <input aria-label={`${t.itemName} ${i + 1}`} className={`${INPUT} flex-1 min-w-0`} value={r.name} maxLength={80}
                onChange={(e) => p.onChange(r.id, { name: e.target.value })} />
              <input aria-label={`${t.itemPrice} ${i + 1}`} className={`${INPUT} w-[96px] text-right`} inputMode="decimal" value={r.price}
                aria-invalid={bad} onChange={(e) => p.onChange(r.id, { price: e.target.value })} />
              <button type="button" aria-label={`${t.deleteItem} ${i + 1}`} onClick={() => p.onDelete(r.id)}
                className="min-w-[48px] min-h-[48px] rounded-[12px] border border-line-strong bg-surface text-ink-muted text-[20px]">✕</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1 text-[13px] leading-[20px] text-ink-muted"><span>{p.lang === 'km' ? 'ថ្លៃដើម (មិនចាំបាច់)' : 'Cost (optional)'}</span><input aria-label={`${p.lang === 'km' ? 'ថ្លៃដើម' : 'Cost'} ${i + 1}`} className={INPUT} inputMode="decimal" value={r.cost ?? ''} onChange={e => p.onChange(r.id, { cost: e.target.value })} /></label>
              <label className="block space-y-1 text-[13px] leading-[20px] text-ink-muted"><span>{p.lang === 'km' ? 'ស្តុកដំបូង (មិនចាំបាច់)' : 'Opening stock (optional)'}</span><input aria-label={`${p.lang === 'km' ? 'ស្តុកដំបូង' : 'Opening stock'} ${i + 1}`} className={INPUT} inputMode="numeric" value={r.stock ?? ''} onChange={e => p.onChange(r.id, { stock: e.target.value })} /></label>
            </div>
            {bad && <p className="text-[13px] leading-[20px] text-loss">{t.itemRowProblem}</p>}
          </li>
        );
      })}
    </ul>
    <button type="button" className={SECONDARY} onClick={p.onAdd}>＋ {t.addItem}</button>
    {p.validCount < MIN_ITEMS && <p className="text-[14px] leading-[22px] text-ink-muted">{fillText(t.itemsNeedMore, { n: MIN_ITEMS })}</p>}
  </>;
}

export function Practice(p: {
  lang: Lang; currency: Currency; items: { id: string; name: string; priceMinor: number; visual?: string }[];
  cart: Record<string, number>; total: number; done: boolean;
  onTap: (id: string) => void;
}) {
  const t = tr(p.lang);
  if (p.done) {
    return <>
      <p className="text-[16px] leading-[26px]">{t.practiceDoneBody}</p>
      <div className="rounded-[12px] p-4 bg-surface border border-line">
        <p className="text-[14px] leading-[22px] text-ink-muted">{t.practiceTotal}</p>
        <p data-testid="practice-total" className="text-[34px] font-bold leading-[44px] tabular-nums">{formatMoney(p.total, p.currency)}</p>
      </div>
    </>;
  }
  return <>
    <p className="text-[16px] leading-[26px]">{t.practiceHint}</p>
    <div className="grid grid-cols-2 gap-3">
      {p.items.map((i) => (
        <button key={i.id} type="button" onClick={() => p.onTap(i.id)}
          className={`pressable min-h-[96px] rounded-[12px] p-3 text-left bg-surface border flex flex-col gap-2 ${p.cart[i.id] ? 'border-brand ring-1 ring-brand' : 'border-line'}`}>
          <ProductVisual visual={(i.visual ?? 'package') as ProductVisualType} size="sm" />
          <span className="block text-[14px] leading-[22px] font-semibold line-clamp-2">{i.name}{p.cart[i.id] ? ` ×${p.cart[i.id]}` : ''}</span>
          <span className="block text-[14px] leading-[22px] text-ink-muted tabular-nums">{formatMoney(i.priceMinor, p.currency)}</span>
        </button>
      ))}
    </div>
    <div className="rounded-[12px] p-4 bg-surface border border-line">
      {Object.keys(p.cart).length === 0
        ? <p className="text-[16px] leading-[26px] text-ink-muted">{t.practiceEmpty}</p>
        : <p className="text-[20px] font-bold leading-[32px] tabular-nums">{t.practiceTotal}: <span data-testid="practice-cart-total">{formatMoney(p.total, p.currency)}</span></p>}
    </div>
  </>;
}

export function ReportPreview(p: { lang: Lang; currency: Currency; sales: number; itemsSold: number; hour: number; onHour: (h: number) => void }) {
  const t = tr(p.lang);
  return <>
    <p className="text-[16px] leading-[26px]">{t.reportBody}</p>
    <div className="rounded-[12px] p-4 space-y-2 bg-surface border border-line">
      <p className="text-[13px] leading-[20px] text-ink-muted">{t.reportExample}</p>
      <p className="flex justify-between text-[16px] leading-[26px]"><span>{t.reportSales}</span><strong data-testid="report-sales">{formatMoney(p.sales, p.currency)}</strong></p>
      <p className="flex justify-between text-[16px] leading-[26px]"><span>{t.reportItemsSold}</span><strong>{p.itemsSold}</strong></p>
      <p className="text-[14px] leading-[22px] text-ink-muted">{t.reportProfitNote}</p>
    </div>
    <label className="block space-y-1">
      <span className="text-[14px] leading-[22px] font-semibold">{t.reportHourLabel}</span>
      <select className={INPUT} value={p.hour} onChange={(e) => p.onHour(Number(e.target.value))}>
        {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{fillText(t.hourValue, { hour: String(h).padStart(2, '0') })}</option>)}
      </select>
    </label>
  </>;
}

export function Done(p: {
  lang: Lang; invite: { link: string; copied: boolean } | null; busy: boolean;
  onInvite: () => void; onCopy: () => void; onShare: () => void;
}) {
  const t = tr(p.lang);
  return <>
    <p className="text-[16px] leading-[26px]">{t.doneBody}</p>
    {!p.invite
      ? <Secondary text={t.inviteStaff} onClick={p.onInvite} disabled={p.busy} />
      : <div className="rounded-[12px] p-4 space-y-3 bg-surface border border-line">
          <p className="text-[14px] leading-[22px]">{t.inviteHint}</p>
          <p data-testid="invite-link" className="text-[13px] leading-[20px] break-all select-all">{p.invite.link}</p>
          <div className="flex gap-2">
            <button type="button" className={SECONDARY} onClick={p.onCopy}>{p.invite.copied ? t.inviteCopied : t.inviteCopy}</button>
            <button type="button" className={SECONDARY} onClick={p.onShare}>{t.inviteShare}</button>
          </div>
        </div>}
  </>;
}

export function Join(p: { lang: Lang; shopName: string | null }) {
  const t = tr(p.lang);
  return <p className="text-[16px] leading-[26px]">{p.shopName ? fillText(t.joinBody, { shop: p.shopName }) : t.loading}</p>;
}
