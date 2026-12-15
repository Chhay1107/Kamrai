import { useMemo, useState } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { useApp } from '../context/AppContext';
import { checkoutWarnings } from '../lib/profit';
import { cartAmounts, formatMinor, toMinor } from '../data/repositoryMoney';
import { experience, writeError } from '../i18n/profitExperience';
import { Button, ConfirmDialog, FormField } from './ui';

export function useCheckoutSafety() {
  const { cart, cartDiscount, shop, products, repositoryMode } = useApp();
  return useMemo(() => {
    const amounts = cartAmounts(cart, cartDiscount, shop);
    const warnings = checkoutWarnings(cart.map(line => ({ qty: line.quantity,
      unitPriceMinor: toMinor(line.unitPrice, shop.currency, shop.exchangeRate),
      unitCostMinor: line.unitCost === null ? null : toMinor(line.unitCost, shop.currency, shop.exchangeRate) })), toMinor(amounts.discount, shop.currency, shop.exchangeRate));
    const shortages = repositoryMode ? products.filter(product => typeof product.stock === 'number' && cart.filter(line => line.productId === product.id).reduce((sum, line) => sum + line.quantity, 0) > product.stock!) : [];
    return { warnings, shortages };
  }, [cart, cartDiscount, shop, products, repositoryMode]);
}
export function CheckoutSafety({ safety, onEdit }: { safety: ReturnType<typeof useCheckoutSafety>; onEdit: () => void }) {
  const { cart, shop, correctStock } = useApp();
  const copy = experience(shop.language);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<{ id: string; name: string; qty: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!safety.warnings.length && !safety.shortages.length) return null;
  return <section className="rounded-xl border border-[#FDE68A] bg-[#FEF3C7] p-3.5 space-y-3" aria-label={copy.guardian}>
    <h2 className="flex items-center gap-2 font-bold text-[#92400E]"><WarningCircle size={20} aria-hidden="true" />{copy.guardian}</h2>
    {safety.warnings.map(w => <div key={w.index} className="text-sm text-[#78350F]">
      <p className="font-bold break-words">{cart[w.index]?.name}</p>
      <p>{w.kind === 'below_cost' ? `${copy.belowCost} · ${copy.loss}: ${formatMinor(w.lossMinor!, shop.currency)}` : copy.unknown}</p>
    </div>)}
    {safety.shortages.length > 0 && <div className="space-y-3">
      <p className="font-bold text-sm">{copy.stock}</p><p className="text-sm">{copy.stockBody}</p>
      {safety.shortages.map(product => <div key={product.id} className="space-y-2">
        <FormField label={`${copy.counted} · ${product.name}`} type="number" inputMode="numeric" step="1" min="0" max="1000000" value={counts[product.id] ?? ''}
          onChange={e => setCounts(prev => ({ ...prev, [product.id]: e.target.value }))} />
        <Button variant="secondary" disabled={busy || !counts[product.id]?.trim() || !Number.isInteger(Number(counts[product.id])) || Number(counts[product.id]) < 0 || Number(counts[product.id]) > 1_000_000}
          onClick={() => setConfirm({ id: product.id, name: product.name, qty: Number(counts[product.id]) })}>{copy.correct}</Button>
      </div>)}
    </div>}
    {error && <p role="alert" className="text-sm text-[#991B1B]">{error}</p>}
    <Button variant="secondary" onClick={onEdit}>{copy.edit}</Button>
    <ConfirmDialog busy={busy} open={Boolean(confirm)} title={copy.correct} body={`${confirm?.name ?? ''}: ${confirm?.qty ?? ''}`} confirmLabel={busy ? copy.saving : copy.correct} cancelLabel={copy.edit}
      onCancel={() => { if (!busy) setConfirm(null); }} onConfirm={() => {
        if (!confirm || busy) return;
        if (!navigator.onLine) { setError(copy.onlineOnly); setConfirm(null); return; }
        setBusy(true); setError('');
        void correctStock(confirm.id, confirm.qty).then(() => setConfirm(null)).catch(e => { setError(writeError(e, shop.language)); setConfirm(null); }).finally(() => setBusy(false));
      }} />
  </section>;
}
