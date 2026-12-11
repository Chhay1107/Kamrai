// Voice benchmark: decides whether voice entry ships.
//
//   node --env-file=.env scripts/benchmark-voice.ts --providers elevenlabs,whisper --dir path/to/recordings
//   node scripts/benchmark-voice.ts --text-only            # parser-only on samples/voice (no audio, no API keys)
//
// --dir      folder with <file>.ogg|mp3|m4a|wav|webm audio, optional <file>.txt reference transcripts,
//            catalog.json and expected.csv   (default: samples/voice)
// --expected CSV  file,item,qty[,payment]  one row per item per recording (default <dir>/expected.csv)
// --catalog  JSON [{ id, name, aliases?, currency?, price_minor? }]            (default <dir>/catalog.json)
// --providers comma list of elevenlabs,whisper (default: $STT_PROVIDER)
// --text-only use <file>.txt as the "transcript": measures the PARSER only (an upper bound, not a ship decision)
// --out      results file (default benchmark-results.md)       --threshold 0.9
// Price per audio minute for cost: STT_PRICE_PER_MIN_ELEVENLABS / STT_PRICE_PER_MIN_WHISPER (USD).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSale, normalizeText, type ShopItem, type PaymentMethod } from '../src/voice/parse.ts';
import { createSttProvider } from '../src/voice/stt.ts';
import { parseCsv, scoreSale, summarize, transcriptErrors, type ExpectedSale, type ProviderRun } from '../src/voice/benchmark.ts';

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string, d?: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };

const dir = opt('dir', 'samples/voice')!;
const textOnly = flag('text-only');
const threshold = Number(opt('threshold', '0.9'));
const outFile = opt('out', 'benchmark-results.md')!;
const providers = textOnly ? ['text-only'] : (opt('providers', process.env.STT_PROVIDER ?? '')!).split(',').map((s) => s.trim()).filter(Boolean);
if (providers.length === 0) { console.error('Pass --providers elevenlabs,whisper (or set STT_PROVIDER), or use --text-only.'); process.exit(2); }

const catalog: ShopItem[] = JSON.parse(readFileSync(opt('catalog', join(dir, 'catalog.json'))!, 'utf8'));
const idByName = new Map(catalog.map((i) => [normalizeText(i.name), i.id]));
const hints = catalog.flatMap((i) => [i.name, ...(i.aliases ?? [])]);

// expected.csv -> per-file expected sale
const [header, ...rows] = parseCsv(readFileSync(opt('expected', join(dir, 'expected.csv'))!, 'utf8'));
const col = (n: string) => header.map((h) => h.trim().toLowerCase()).indexOf(n);
const [cFile, cItem, cQty, cPay] = ['file', 'item', 'qty', 'payment'].map(col);
if (cFile < 0 || cItem < 0 || cQty < 0) throw new Error('expected.csv needs columns: file,item,qty[,payment]');
const expected = new Map<string, ExpectedSale>();
for (const r of rows) {
  const file = r[cFile].trim();
  const id = idByName.get(normalizeText(r[cItem]));
  if (!id) throw new Error(`expected.csv: "${r[cItem]}" is not in catalog.json`);
  const e = expected.get(file) ?? { lines: new Map(), payment: null };
  e.lines.set(id, (e.lines.get(id) ?? 0) + Number(r[cQty]));
  const pay = cPay >= 0 ? r[cPay]?.trim().toLowerCase() : '';
  if (pay) e.payment = pay as PaymentMethod;
  expected.set(file, e);
}

const AUDIO_EXT = ['ogg', 'oga', 'opus', 'mp3', 'm4a', 'wav', 'webm'];
const MIME: Record<string, string> = { ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', webm: 'audio/webm' };
const readText = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim() : undefined);

const runs: ProviderRun[] = [];
const details: string[] = [];
for (const name of providers) {
  const stt = textOnly ? undefined : createSttProvider(process.env, name);
  const run: ProviderRun = { provider: name, sales: 0, exact: 0, oneTap: 0, fail: 0, wordEdits: 0, words: 0, charEdits: 0, chars: 0, latencyMs: [], audioMs: 0 };
  for (const [file, exp] of expected) {
    run.sales++;
    const reference = readText(join(dir, `${file}.txt`));
    let transcript = '';
    const t0 = performance.now();
    try {
      if (textOnly) {
        if (reference === undefined) throw new Error(`missing ${file}.txt`);
        transcript = reference;
      } else {
        const ext = AUDIO_EXT.find((e) => existsSync(join(dir, `${file}.${e}`)));
        if (!ext) throw new Error(`no audio file for "${file}" in ${dir}`);
        const r = await stt!.transcribe(new Uint8Array(readFileSync(join(dir, `${file}.${ext}`))), MIME[ext], hints);
        transcript = r.text;
        run.audioMs += r.durationMs;
      }
    } catch (e) {
      run.fail++;
      details.push(`| ${name} | ${file} | ERROR | ${(e as Error).message.replace(/\|/g, '/')} | |`);
      continue;
    }
    const parsed = parseSale(transcript, catalog);
    run.latencyMs.push(performance.now() - t0);
    if (reference !== undefined && !textOnly) {
      const te = transcriptErrors(reference, transcript);
      run.wordEdits += te.wordEdits; run.words += te.words; run.charEdits += te.charEdits; run.chars += te.chars;
    }
    const { outcome, edits } = scoreSale(exp, parsed);
    if (outcome === 'exact') run.exact++; else if (outcome === 'one_tap') run.oneTap++; else run.fail++;
    details.push(`| ${name} | ${file} | ${outcome} (${edits} edit${edits === 1 ? '' : 's'}) | ${transcript.replace(/\|/g, '/')} | ${parsed.unmatched.join(' · ').replace(/\|/g, '/')} |`);
  }
  runs.push(run);
}

const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(0)}%`);
const summaries = runs.map((r) => summarize(r, Number(process.env[`STT_PRICE_PER_MIN_${r.provider.toUpperCase()}`]) || undefined, threshold));
const table = [
  '| Provider | Sales | Word acc. | Char acc. | Exact | One-tap fix | Fail | Usable (exact + one-tap) | Avg latency | Cost / 100 sales | Verdict |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...summaries.map((s) => `| ${s.provider} | ${s.sales} | ${pct(s.wordAccuracy)} | ${pct(s.charAccuracy)} | ${pct(s.exactPct)} | ${pct(s.oneTapPct)} | ${pct(s.failPct)} | ${pct(s.usablePct)} | ${s.avgLatencyMs.toFixed(0)} ms | ${s.costPer100 === null ? 'n/a' : '$' + s.costPer100.toFixed(2)} | ${s.pass ? 'PASS' : 'FAIL'} |`),
].join('\n');

const verdict = summaries.some((s) => s.pass) ? 'PASS' : 'FAIL';
const note = textOnly
  ? '> **TEXT-ONLY run.** The transcripts are the reference sentences, so speech recognition is NOT measured. This is the parser\'s upper bound and **not** evidence that voice entry should ship. Record real shop-owner audio and rerun with `--providers`.\n'
  : '';
const md = [
  '# Voice entry benchmark', '',
  `Run: ${new Date().toISOString()}  ·  recordings: ${expected.size}  ·  rule: at least ${(threshold * 100).toFixed(0)}% of sales exact or fixable with one tap`, '',
  note, table, '',
  `**Result: ${verdict}**${textOnly ? ' (parser-only)' : ''}`, '',
  'Definitions: *exact* = draft equals the real sale, just tap Confirm. *One-tap fix* = one wrong quantity, one missing/extra line, one wrong payment, or only stray words shown. *Fail* = more than that (use the Sell screen). Word accuracy = 1 − WER on normalized text; char accuracy is more meaningful for unspaced Khmer. Cost = audio minutes per sale × `STT_PRICE_PER_MIN_<PROVIDER>`.', '',
  '## Per recording', '',
  '| Provider | File | Outcome | Transcript | Unmatched |', '|---|---|---|---|---|', ...details, '',
].join('\n');
writeFileSync(outFile, md);
console.log(md);
console.log(`\nwrote ${outFile}`);
process.exit(verdict === 'PASS' ? 0 : 1);
