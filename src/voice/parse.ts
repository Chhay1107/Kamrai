// Rules-based parser: transcript -> draft sale lines, matched ONLY against the shop's own item list.
// Never invents items or prices: prices are not read from speech at all (the sale takes them from `items`).
// Anything it is not sure about goes to `unmatched`, to be shown to the owner, never guessed.
//
// Khmer notes: Khmer is written without spaces and the quantity usually FOLLOWS the noun
// ("coffee two glasses"), English puts it before ("two coffees"). Both orders are handled.
// The Khmer number words / fillers below were written by a developer and need native review.

export interface ShopItem { id: string; name: string; aliases?: string[] }
export type PaymentMethod = 'cash' | 'khqr' | 'other';
export interface ParsedLine { itemId: string; name: string; qty: number; confidence: number }
export interface ParsedSale { lines: ParsedLine[]; payment: PaymentMethod | null; unmatched: string[] }

/** Minimum similarity (0..1) for a fuzzy item match; below it the phrase is reported as unmatched. */
export const MATCH_THRESHOLD = 0.8;
/** Quantities above this are treated as a likely mishearing and reported, not sold. */
export const MAX_QTY = 50;

// ------------------------------------------------------------------ text helpers

const KHMER_DIGITS = '០១២៣៤៥៦៧៨៩';
const hasKhmer = (s: string) => /[ក-៿]/.test(s);

export function normalizeText(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[០-៩]/g, (d) => String(KHMER_DIGITS.indexOf(d)))
    .replace(/[​‌‍﻿]/g, ' ')          // zero-width spaces STT uses as word breaks
    .replace(/&/g, ' and ')
    .replace(/[.,;:!?()"'`“”‘’«»/\\|_\[\]{}<>~^*#@$%+=។៕៖]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string[], b: string[]): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 1 - edit distance / longer length, over Unicode code points. */
export function similarity(a: string, b: string): number {
  const x = Array.from(a), y = Array.from(b);
  const longest = Math.max(x.length, y.length);
  return longest === 0 ? 1 : 1 - levenshtein(x, y) / longest;
}

// ------------------------------------------------------------------ vocabulary

const EN_UNITS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const EN_TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const EN_SMALL = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

const KM_UNITS: [string, number][] = [
  ['ប្រាំមួយ', 6], ['ប្រាំពីរ', 7], ['ប្រាំបី', 8], ['ប្រាំបួន', 9],
  ['ប្រាំ', 5], ['មួយ', 1], ['ពីរ', 2], ['បី', 3], ['បួន', 4],
];
const KM_TENS: [string, number][] = [['ម្ភៃ', 20], ['សាមសិប', 30], ['សែសិប', 40], ['ហាសិប', 50], ['ដប់', 10]];
const kmUnitAlt = KM_UNITS.map(([w]) => w).join('|');
const kmTensAlt = KM_TENS.map(([w]) => w).join('|');

const EN_FILLERS = ['and', 'please', 'with', 'plus', 'also', 'then', 'i', 'want', 'would', 'like', 'sell', 'sold', 'sale',
  'give', 'me', 'us', 'the', 'of', 'some', 'total', 'pay', 'paid', 'paying', 'by', 'in', 'for', 'to', 'it', 'more', 'uh', 'um',
  'a', 'an', 'x'];
const KM_FILLERS = ['និង', 'ហើយ', 'ផង', 'សូម', 'ចង់', 'លក់', 'ឲ្យ', 'ឱ្យ', 'បាន', 'ដែរ', 'ទៀត'];
const EN_UNIT_WORDS = ['pcs', 'pc', 'pieces', 'piece', 'cups', 'cup', 'glasses', 'glass', 'bottles', 'bottle', 'plates', 'plate',
  'bowls', 'bowl', 'orders', 'order', 'portions', 'portion', 'of'];
const KM_UNIT_WORDS = ['កែវ', 'ដប', 'ចាន', 'ពែង', 'ឈុត', 'ប្រអប់', 'កញ្ចប់', 'ដុំ', 'ចំណែក'];

const PAYMENT_RULES: { method: PaymentMethod; re: RegExp }[] = [
  { method: 'cash', re: /\bcash\b|សាច់ប្រាក់|ប្រាក់សុទ្ធ/g },
  { method: 'khqr', re: /\bk ?h ?q ?r\b|\bqr\b|\bbakong\b|\bscan(?:ned)?\b|ស្កេន|បាគង/g },
  { method: 'other', re: /\b(?:card|visa|aba|wing|acleda|transfer|bank|credit|debt|owe)\b|កាត|ផ្ទេរប្រាក់|ធនាគារ|ជំពាក់/g },
];

// ------------------------------------------------------------------ matching

interface Term { itemId: string; text: string; km: boolean }
interface Mention { start: number; end: number; itemId: string; score: number; term: string }
interface QtyTok { start: number; end: number; value: number; weak: boolean; claimed: boolean }

function buildTerms(items: ShopItem[]): Term[] {
  const out: Term[] = [];
  for (const it of items) {
    for (const raw of [it.name, ...(it.aliases ?? [])]) {
      const text = normalizeText(raw);
      if (Array.from(text).length >= 2) out.push({ itemId: it.id, text, km: hasKhmer(text) });
    }
  }
  return out;
}

const isWordChar = (c: string | undefined) => !!c && /[a-z0-9]/.test(c);

function findMentions(t: string, terms: Term[]): { accepted: Mention[]; ambiguous: string[] } {
  const cands: Mention[] = [];

  // 1) exact occurrences
  for (const term of terms) {
    let from = 0;
    for (;;) {
      const i = t.indexOf(term.text, from);
      if (i < 0) break;
      from = i + 1;
      let end = i + term.text.length;
      const latinEdge = isWordChar(term.text[0]) || isWordChar(term.text[term.text.length - 1]);
      if (latinEdge) {
        if (isWordChar(t[i - 1])) continue;
        if (isWordChar(t[end])) {                                   // allow plural "coffees"
          if (t[end] === 's' && !isWordChar(t[end + 1])) end += 1;
          else if (t.slice(end, end + 2) === 'es' && !isWordChar(t[end + 2])) end += 2;
          else continue;
        }
      }
      cands.push({ start: i, end, itemId: term.itemId, score: 1, term: term.text });
    }
  }

  // 2) fuzzy, token windows (typos / spelling variants), terms of 4+ characters only
  const tokens: { s: number; e: number }[] = [];
  for (const m of t.matchAll(/\S+/g)) tokens.push({ s: m.index!, e: m.index! + m[0].length });
  for (const term of terms) {
    if (Array.from(term.text).length < 4) continue;
    const termTokens = term.text.split(' ').length;
    for (let n = Math.max(1, termTokens - 1); n <= termTokens + 1; n++) {
      for (let i = 0; i + n <= tokens.length; i++) {
        const s = tokens[i].s, e = tokens[i + n - 1].e;
        const sim = similarity(t.slice(s, e), term.text);
        if (sim >= MATCH_THRESHOLD && sim < 1) cands.push({ start: s, end: e, itemId: term.itemId, score: sim, term: term.text });
      }
    }
  }

  // 3) fuzzy, character windows for Khmer terms (Khmer text is often unspaced)
  const chars = Array.from(t);
  const offsets: number[] = [];                                     // code point index -> string index
  let pos = 0;
  for (const c of chars) { offsets.push(pos); pos += c.length; }
  offsets.push(pos);
  for (const term of terms) {
    if (!term.km) continue;
    const tc = Array.from(term.text);
    if (tc.length < 4) continue;
    for (let len = tc.length - 1; len <= tc.length + 1; len++) {
      for (let i = 0; i + len <= chars.length; i++) {
        const sim = 1 - levenshtein(chars.slice(i, i + len), tc) / Math.max(len, tc.length);
        if (sim >= MATCH_THRESHOLD + 0.02 && sim < 1) {
          cands.push({ start: offsets[i], end: offsets[i + len], itemId: term.itemId, score: sim, term: term.text });
        }
      }
    }
  }

  // Resolve: best score first, then longer span; no overlaps. Identical-span ties between different items => ambiguous.
  // Rank by matched characters (score x length) so "icd coffee" ~ "iced coffee" beats the exact but shorter "coffee".
  const weight = (c: Mention) => c.score * (c.end - c.start);
  cands.sort((a, b) => weight(b) - weight(a) || b.score - a.score || a.start - b.start);
  const accepted: Mention[] = [];
  const ambiguous: string[] = [];
  const overlaps = (a: Mention, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
  for (const c of cands) {
    if (accepted.some((a) => overlaps(a, c))) continue;
    const rivals = cands.filter((r) => r.itemId !== c.itemId && r.start === c.start && r.end === c.end && Math.abs(r.score - c.score) < 0.01);
    if (rivals.length) {
      ambiguous.push(t.slice(c.start, c.end));
      accepted.push({ ...c, itemId: '' });                          // reserve the span so nothing else claims it
      continue;
    }
    accepted.push(c);
  }
  return { accepted: accepted.sort((a, b) => a.start - b.start), ambiguous };
}

// ------------------------------------------------------------------ quantities

function findQuantities(t: string, masked: Uint8Array): QtyTok[] {
  const found: QtyTok[] = [];
  const free = (s: number, e: number) => { for (let i = s; i < e; i++) if (masked[i]) return false; return true; };
  const used = new Uint8Array(t.length);
  const add = (s: number, e: number, value: number, weak = false) => {
    if (!free(s, e)) return;
    for (let i = s; i < e; i++) if (used[i]) return;
    for (let i = s; i < e; i++) used[i] = 1;
    found.push({ start: s, end: e, value, weak, claimed: false });
  };
  const run = (re: RegExp, f: (m: RegExpMatchArray) => [number, boolean?]) => {
    for (const m of t.matchAll(re)) { const [v, weak] = f(m); add(m.index!, m.index! + m[0].length, v, weak ?? false); }
  };
  run(/\bx ?(\d+)\b/g, (m) => [Number(m[1])]);                      // "x3"
  run(/\b(\d+) ?x\b/g, (m) => [Number(m[1])]);                      // "3x"
  run(/\d+/g, (m) => [Number(m[0])]);
  const enRe = new RegExp(`\\b(?:(${Object.keys(EN_TENS).join('|')})(?:[ -]+(${EN_SMALL.join('|')}))?|(${Object.keys(EN_UNITS).join('|')})|(an?))\\b`, 'g');
  run(enRe, (m) => m[1] ? [EN_TENS[m[1]] + (m[2] ? EN_UNITS[m[2]] : 0)] : m[3] ? [EN_UNITS[m[3]]] : [1, true]);
  const kmRe = new RegExp(`(${kmTensAlt})(${kmUnitAlt})?|(${kmUnitAlt})`, 'gu');
  const kmVal = (w: string) => KM_UNITS.find(([k]) => k === w)?.[1] ?? KM_TENS.find(([k]) => k === w)?.[1] ?? 0;
  run(kmRe, (m) => m[1] ? [kmVal(m[1]) + (m[2] ? kmVal(m[2]) : 0)] : [kmVal(m[3])]);
  return found.sort((a, b) => a.start - b.start);
}

const GAP_WORD = new RegExp(`(?:${[...EN_UNIT_WORDS.map((w) => `\\b${w}\\b`), ...KM_UNIT_WORDS].join('|')})`, 'gu');
function gapEmpty(t: string, from: number, to: number): boolean {
  if (to < from) return false;
  return t.slice(from, to).replace(GAP_WORD, '').replace(/[\s-]/g, '') === '';
}

// ------------------------------------------------------------------ main

export function parseSale(transcript: string, shopItems: ShopItem[]): ParsedSale {
  const t = normalizeText(transcript ?? '');
  const result: ParsedSale = { lines: [], payment: null, unmatched: [] };
  if (!t) return result;

  const masked = new Uint8Array(t.length);
  const mask = (s: number, e: number) => { for (let i = s; i < e; i++) masked[i] = 1; };
  const ids = new Map(shopItems.map((i) => [i.id, i]));

  // 1. items (highest priority: an item called "Cash Cow Juice" must not be read as payment)
  const { accepted, ambiguous } = findMentions(t, buildTerms(shopItems));
  for (const m of accepted) mask(m.start, m.end);
  const mentions = accepted.filter((m) => m.itemId !== '');
  result.unmatched.push(...ambiguous);

  // 2. payment
  const seen = new Set<PaymentMethod>();
  const payPhrases: string[] = [];
  for (const rule of PAYMENT_RULES) {
    for (const m of t.matchAll(rule.re)) {
      if (masked.slice(m.index!, m.index! + m[0].length).some(Boolean)) continue;
      seen.add(rule.method);
      payPhrases.push(m[0]);
      mask(m.index!, m.index! + m[0].length);
    }
  }
  if (seen.size === 1) result.payment = [...seen][0];
  else if (seen.size > 1) result.unmatched.push(payPhrases.join(' / '));     // contradictory: ask, don't guess

  // 3. quantities, attached to the nearest mention (English: before it; Khmer: after it)
  const qtys = findQuantities(t, masked);
  const qtyOf = new Map<Mention, QtyTok>();
  // Word order: Khmer puts the number after the noun; English usually before. For Latin-script items, look at
  // the first mention: a number right before it => "2 coffee" style; only one right after it => "coffee 2" style.
  const first = mentions.find((m) => !hasKhmer(m.term));
  const latinPostfix = !!first
    && !qtys.some((q) => !q.weak && q.end <= first.start && gapEmpty(t, q.end, first.start))
    && qtys.some((q) => !q.weak && q.start >= first.end && gapEmpty(t, first.end, q.start));
  const preferAfter = (m: Mention) => hasKhmer(m.term) || latinPostfix;
  for (const m of mentions) {
    let best: QtyTok | undefined;
    if (preferAfter(m)) best = qtys.find((q) => !q.claimed && !q.weak && q.start >= m.end && gapEmpty(t, m.end, q.start));
    else best = [...qtys].reverse().find((q) => !q.claimed && q.end <= m.start && gapEmpty(t, q.end, m.start));
    if (best) { best.claimed = true; qtyOf.set(m, best); }
  }
  for (const m of mentions) {                                       // fallback: the other side
    if (qtyOf.has(m)) continue;
    const after = qtys.find((q) => !q.claimed && !q.weak && q.start >= m.end && gapEmpty(t, m.end, q.start));
    const before = [...qtys].reverse().find((q) => !q.claimed && !q.weak && q.end <= m.start && gapEmpty(t, q.end, m.start));
    const best = preferAfter(m) ? before ?? after : after ?? before;
    if (best) { best.claimed = true; qtyOf.set(m, best); }
  }

  const byItem = new Map<string, ParsedLine>();
  for (const m of mentions) {
    const q = qtyOf.get(m);
    const qty = q ? q.value : 1;
    if (q) mask(q.start, q.end);
    const item = ids.get(m.itemId)!;
    if (qty < 1 || qty > MAX_QTY) {                                 // implausible: show it, do not sell it
      const s = Math.min(m.start, q?.start ?? m.start), e = Math.max(m.end, q?.end ?? m.end);
      result.unmatched.push(t.slice(s, e));
      continue;
    }
    const prev = byItem.get(m.itemId);
    if (prev) { prev.qty += qty; prev.confidence = Math.min(prev.confidence, m.score); }
    else byItem.set(m.itemId, { itemId: m.itemId, name: item.name, qty, confidence: Math.round(m.score * 100) / 100 });
  }
  result.lines = mentions.map((m) => byItem.get(m.itemId)).filter((l, i, a): l is ParsedLine => !!l && a.indexOf(l) === i);

  // 4. weak "a/an", fillers and unit words are noise
  for (const q of qtys) if (q.weak) mask(q.start, q.end);
  const noise = new RegExp([
    ...[...EN_FILLERS, ...EN_UNIT_WORDS].map((w) => `\\b${w}\\b`),
    ...[...KM_FILLERS, ...KM_UNIT_WORDS].sort((a, b) => b.length - a.length),
  ].join('|'), 'gu');
  for (const m of t.matchAll(noise)) mask(m.index!, m.index! + m[0].length);

  // 5. whatever is left was not understood: show it
  let start = -1;
  const flush = (end: number) => {
    if (start < 0) return;
    const phrase = t.slice(start, end).trim();
    if (/[\p{L}\p{N}]/u.test(phrase)) result.unmatched.push(phrase);
    start = -1;
  };
  for (let i = 0; i < t.length; i++) {
    if (masked[i]) flush(i);
    else if (start < 0) start = i;
  }
  flush(t.length);
  return result;
}
