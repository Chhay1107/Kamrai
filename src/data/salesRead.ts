import { listSales, type SaleWithLines } from '../lib/db.ts';

export async function readSalesRange(shopId: string, from: string, to: string, read = listSales): Promise<SaleWithLines[]> {
  const result: SaleWithLines[] = [];
  const seen = new Set<string>();
  let before: string | undefined, beforeId: string | undefined;
  for (;;) {
    const page = await read(shopId, from, to, { limit: 200, before, beforeId });
    for (const row of page) { if (seen.has(row.id)) throw new Error('bad_input'); seen.add(row.id); result.push(row); }
    if (page.length < 200) return result;
    const last = page.at(-1)!;
    if (last.created_at === before && last.id === beforeId) throw new Error('bad_input');
    before = last.created_at; beforeId = last.id;
  }
}
