// Accuracy check for Capture to Entries: runs the REAL extractor on each photo in samples/capture
// and scores it against samples/capture/expected.json. Every run calls the Claude API (costs money).
//
//   node --env-file-if-exists=.env scripts/capture-eval.mjs [file-name-filter]
//   CAPTURE_MODEL=claude-sonnet-5-5 CAPTURE_EFFORT=medium node scripts/capture-eval.mjs
//
// Credentials: ANTHROPIC_API_KEY, or an `ant auth login` profile. Writes test-results/capture-eval-<time>.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createExtractor, CaptureError, DEFAULT_MODEL, DEFAULT_EFFORT } from '../server/capture-extract.mjs';
import { toMinor } from '../server/capture-normalize.mjs';

// USD per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-16).
const PRICES = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] };

const model = process.env.CAPTURE_MODEL || DEFAULT_MODEL;
const effort = process.env.CAPTURE_EFFORT || DEFAULT_EFFORT;
const filter = process.argv[2] || '';
const dir = new URL('../samples/capture/', import.meta.url);
const { samples } = JSON.parse(readFileSync(new URL('expected.json', dir), 'utf8'));
const businessDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(new Date());
const extract = createExtractor({ model, effort });

const simplify = s => String(s ?? '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '');
function similarity(a, b) {
  a = simplify(a); b = simplify(b);
  if (!a || !b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}
const itemScore = (exp, got) => Math.max(similarity(exp.item_written, got.item), similarity(exp.item_meaning, got.item));

/** Pairs expected and extracted rows greedily by item similarity (then page order). */
function pair(expected, got) {
  const pairs = [], used = new Set();
  const candidates = expected.flatMap((e, i) => got.map((g, j) => ({ i, j, s: itemScore(e, g) - Math.abs(i - j) * 0.01 })))
    .filter(c => c.s >= 0.4).sort((x, y) => y.s - x.s);
  const taken = new Set();
  for (const c of candidates) if (!taken.has(c.i) && !used.has(c.j)) { taken.add(c.i); used.add(c.j); pairs.push(c); }
  return { pairs, missed: expected.filter((_, i) => !taken.has(i)), extra: got.filter((_, j) => !used.has(j)) };
}

const tally = {}; const bump = (k, okay) => { tally[k] ??= { ok: 0, n: 0 }; tally[k].n++; if (okay) tally[k].ok++; };
const report = { model, effort, businessDate, at: new Date().toISOString(), samples: [] };
let cost = 0, failures = 0;

for (const sample of samples.filter(s => s.file.includes(filter))) {
  const image = readFileSync(new URL(sample.file, dir));
  let out;
  try { out = await extract({ image, businessDate }); }
  catch (error) {
    failures++;
    const code = error instanceof CaptureError ? `${error.code}${error.detail ? ` (${error.detail})` : ''}` : 'crash';
    console.log(`✗ ${sample.file}: extraction failed: ${code}`);
    report.samples.push({ file: sample.file, error: code });
    continue;
  }
  const price = PRICES[model];
  const sampleCost = price ? (out.usage.input_tokens * price[0] + out.usage.output_tokens * price[1]) / 1e6 : null;
  if (sampleCost) cost += sampleCost;
  const got = out.extracted.entries;
  const { pairs, missed, extra } = pair(sample.expected_entries, got);
  const rows = [];
  for (const { i, j } of pairs) {
    const e = sample.expected_entries[i], g = got[j];
    const money = (field, gotMinor) => {
      if (e[field] === null) return g.needs_review.includes(field) || g.needs_review.includes(field === 'amount' ? 'unit_price' : 'amount') ? 'flagged' : 'NOT_FLAGGED';
      return toMinor(e[field], e.currency) === gotMinor;
    };
    const r = {
      expected: e.item_written, got: g.item,
      date: g.date === e.date, item: similarity(e.item_written, g.item) >= 0.75 || similarity(e.item_meaning, g.item) >= 0.75,
      qty: g.qty === e.qty, unit_price: money('unit_price', g.unit_price_minor), amount: money('amount', g.amount_minor),
      currency: g.currency === e.currency, type: g.type === e.type, needs_review: g.needs_review, reasons: g.reasons,
    };
    for (const f of ['date', 'item', 'qty', 'currency', 'type']) bump(f, r[f]);
    for (const f of ['unit_price', 'amount']) bump(f, r[f] === true || r[f] === 'flagged');
    rows.push(r);
  }
  tally['rows found'] ??= { ok: 0, n: 0 }; tally['rows found'].n += sample.expected_entries.length; tally['rows found'].ok += pairs.length;
  tally['extra rows'] ??= { ok: 0, n: 0 }; tally['extra rows'].ok += extra.length;   // rows not on the page list (e.g. a total imported as an entry)
  report.samples.push({ file: sample.file, confirmed: sample.confirmed, status: out.status, usage: out.usage, cost_usd: sampleCost,
    page: out.extracted.page, rows, missed: missed.map(m => m.item_written), extra: extra.map(x => ({ item: x.item, amount_minor: x.amount_minor })) });
  console.log(`\n${sample.file}${sample.confirmed ? '' : '  (expected records NOT founder-confirmed)'}`);
  console.log(`  status ${out.status}, ${got.length} rows (expected ${sample.expected_entries.length}), ${out.usage.ms} ms, ${out.usage.input_tokens} in / ${out.usage.output_tokens} out tokens${sampleCost ? `, ≈ $${sampleCost.toFixed(4)}` : ''}`);
  console.log(`  page total check: ${out.extracted.page.total_check ?? 'n/a'}; skipped lines: ${out.extracted.page.skipped.length}`);
  for (const r of rows) console.log(`  · "${r.expected}" -> "${r.got}"  date:${r.date} item:${r.item} qty:${r.qty} unit:${r.unit_price} amount:${r.amount} cur:${r.currency} type:${r.type}  review:[${r.needs_review}]`);
  if (missed.length) console.log(`  missed: ${missed.map(m => m.item_written).join(', ')}`);
  if (extra.length) console.log(`  extra (not on the expected list): ${extra.map(x => x.item).join(', ')}`);
}

console.log(`\nAccuracy (${model}, effort ${effort}) — ambiguous values count as correct only when flagged for review:`);
for (const [k, v] of Object.entries(tally)) console.log(`  ${k.padEnd(11)} ${k === 'extra rows' ? v.ok : `${v.ok}/${v.n}`}`);
if (failures) console.log(`  extraction failures: ${failures}`);
if (cost) console.log(`  cost ≈ $${cost.toFixed(4)} (from usage × published prices)`);
report.tally = tally; report.cost_usd = cost; report.failures = failures;
mkdirSync(new URL('../test-results/', import.meta.url), { recursive: true });
const file = new URL(`../test-results/capture-eval-${report.at.replace(/[:.]/g, '-')}.json`, import.meta.url);
writeFileSync(file, JSON.stringify(report, null, 2));
console.log(`  details: ${file.pathname}`);
process.exitCode = failures ? 1 : 0;
