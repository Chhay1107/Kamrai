import type { PaperDocument } from '../utils/documents';

export function PaperPreview({ document: model }: { document: PaperDocument }) {
  return (
    <article lang={model.language} aria-label={`${model.title} ${model.reference}`}
      className="kamrai-paper bg-white border border-[#E2E8F0] rounded-lg overflow-hidden text-[#17211B]">
      <div className="h-1.5" style={{ backgroundColor: model.accent }} />
      <div className="p-4 space-y-4">
        <header className="flex flex-wrap justify-between gap-3 border-b border-[#E2E8F0] pb-4">
          <div className="min-w-0 flex-1 basis-[120px]">
            <h3 className="text-[18px] font-bold break-words" style={{ color: model.accent }}>{model.businessName}</h3>
            {model.phone && <p className="text-[11px] text-[#64748B] break-words mt-1">{model.phone}</p>}
          </div>
          <div className="min-w-0 max-w-full text-right space-y-1">
            <p className="text-[14px] font-bold">{model.title}</p>
            <p className="text-[10px] text-[#64748B] break-all">{model.reference}</p>
            <p className="text-[10px] text-[#64748B]">{model.date}</p>
          </div>
        </header>
        {model.status && <p className="text-[11px] font-bold" style={{ color: model.accent }}>{model.status}</p>}
        <table className="w-full table-fixed border-collapse text-[10px] leading-relaxed">
          <colgroup>{model.columns.map((col, i) => <col key={i} style={{ width: `${100 * col.weight / model.columns.reduce((s, c) => s + c.weight, 0)}%` }} />)}</colgroup>
          <thead><tr className="bg-[#F1F5F9]">{model.columns.map((col, i) => <th key={i} scope="col"
            className="px-1.5 py-2 font-bold break-words" style={{ textAlign: col.align || 'left' }}>{col.label}</th>)}</tr></thead>
          <tbody>{model.rows.map((row, index) => <tr key={index} className="border-b border-[#E2E8F0]">
            {row.map((cell, i) => <td key={i} className="px-1.5 py-2 align-top break-words tabular-nums"
              style={{ textAlign: model.columns[i].align || 'left' }}>{cell}</td>)}
          </tr>)}</tbody>
        </table>
        {!model.rows.length && <p className="text-[11px] text-[#64748B]">{model.language === 'km' ? 'មិនមានការលក់ក្នុងរយៈពេលនេះទេ។' : 'No sales in this period.'}</p>}
        <dl className="space-y-1.5 text-[11px]">
          {model.totals.map((total, i) => <div key={i}
            className={`grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-md px-2 py-2 ${total.emphasis ? 'bg-[#F0FDF4] font-bold' : ''}`}>
            <dt className="break-words" style={{ color: total.emphasis ? model.accent : '#64748B' }}>{total.label}</dt>
            <dd className="tabular-nums text-right break-words max-w-[150px]" style={{ color: total.emphasis ? model.accent : undefined }}>{total.value}</dd>
          </div>)}
        </dl>
        {model.notes.map((note, i) => <p key={i} className="text-[10px] text-[#64748B] break-words">{note}</p>)}
        {model.showSignature && <div className="grid grid-cols-2 gap-7 pt-10 pb-2">
          {model.signatureLabels.map(label => <p key={label} className="border-t border-[#94A3B8] pt-2 text-center text-[10px] text-[#64748B]">{label}</p>)}
        </div>}
        <p className="text-[10px] text-center text-[#64748B] break-words">{model.footer}</p>
      </div>
    </article>
  );
}
