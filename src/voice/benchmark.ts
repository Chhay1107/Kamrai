// Scoring helpers for scripts/benchmark-voice.ts (pure, unit-tested).
import { normalizeText, type ParsedSale, type PaymentMethod } from './parse.ts';

export interface ExpectedSale { lines: Map<string, number>; payment: PaymentMethod | null }   // itemId -> qty
export type Outcome = 'exact' | 'one_tap' | 'fail';

function editDistance<T>(a: T[], b: T[]): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Edit counts of hypothesis vs reference (words and characters) so callers can aggregate. */
export function transcriptErrors(reference: string, hypothesis: string) {
  const r = normalizeText(reference), h = normalizeText(hypothesis);
  const rw = r.split(' ').filter(Boolean), hw = h.split(' ').filter(Boolean);
  const rc = Array.from(r.replace(/ /g, '')), hc = Array.from(h.replace(/ /g, ''));
  return { wordEdits: editDistance(rw, hw), words: rw.length, charEdits: editDistance(rc, hc), chars: rc.length };
}

/**
 * How far is the draft from what the owner meant?
 *   edits = lines with a wrong quantity + missing lines + extra lines + (payment wrong ? 1 : 0)
 *   exact   : edits = 0 and nothing left unmatched  -> owner just taps Confirm
 *   one_tap : edits <= 1 (or only unmatched words)  -> one change (qty / add / remove / payment), then Confirm
 *   fail    : more than that                        -> faster to use the normal Sell screen
 * A missing payment is read as cash, as the bot does.
 */
export function scoreSale(expected: ExpectedSale, got: ParsedSale): { outcome: Outcome; edits: number } {
  const gotLines = new Map(got.lines.map((l) => [l.itemId, l.qty]));
  let edits = 0;
  for (const [id, qty] of expected.lines) if (gotLines.get(id) !== qty) edits++;
  for (const id of gotLines.keys()) if (!expected.lines.has(id)) edits++;
  if (expected.payment && (got.payment ?? 'cash') !== expected.payment) edits++;
  if (edits === 0 && got.unmatched.length === 0) return { outcome: 'exact', edits };
  return { outcome: edits <= 1 ? 'one_tap' : 'fail', edits };
}

export interface ProviderRun {
  provider: string;
  sales: number;
  exact: number; oneTap: number; fail: number;
  wordEdits: number; words: number; charEdits: number; chars: number;
  latencyMs: number[];
  audioMs: number;
}

export function summarize(run: ProviderRun, pricePerMinute: number | undefined, threshold = 0.9) {
  const n = Math.max(1, run.sales);
  const usable = (run.exact + run.oneTap) / n;
  return {
    provider: run.provider,
    sales: run.sales,
    wordAccuracy: run.words ? Math.max(0, 1 - run.wordEdits / run.words) : null,
    charAccuracy: run.chars ? Math.max(0, 1 - run.charEdits / run.chars) : null,
    exactPct: run.exact / n, oneTapPct: run.oneTap / n, failPct: run.fail / n,
    usablePct: usable,
    avgLatencyMs: run.latencyMs.length ? run.latencyMs.reduce((a, b) => a + b, 0) / run.latencyMs.length : 0,
    costPer100: pricePerMinute !== undefined && run.audioMs > 0 ? (run.audioMs / 60000 / n) * 100 * pricePerMinute : null,
    pass: usable >= threshold,
  };
}

// ------------------------------------------------------------------ CSV (small, quote-aware)

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}
