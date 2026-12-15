import { useApp } from '../context/AppContext';
import { experience, writeError } from '../i18n/profitExperience';

/** Cloud shop: the server's figures could not be read. Never show zeros as if they were real. */
export function ServerFiguresError({ error, retry }: { error: unknown; retry?: () => void }) {
  const { shop } = useApp();
  return (
    <div role="alert" className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-4 space-y-2">
      <p className="text-[14px] font-semibold text-[#991B1B]">{writeError(error, shop.language)}</p>
      {retry && <button type="button" onClick={retry} className="pressable min-h-[44px] px-4 rounded-xl bg-white border border-[#FECACA] text-[14px] font-bold text-[#991B1B]">{experience(shop.language).retry}</button>}
    </div>
  );
}
