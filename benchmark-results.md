# Voice entry benchmark

Run: 2026-12-11T02:45:33.604Z  ·  recordings: 5  ·  rule: at least 90% of sales exact or fixable with one tap

> **TEXT-ONLY run.** The transcripts are the reference sentences, so speech recognition is NOT measured. This is the parser's upper bound and **not** evidence that voice entry should ship. Record real shop-owner audio and rerun with `--providers`.

| Provider | Sales | Word acc. | Char acc. | Exact | One-tap fix | Fail | Usable (exact + one-tap) | Avg latency | Cost / 100 sales | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| text-only | 5 | n/a | n/a | 100% | 0% | 0% | 100% | 1 ms | n/a | PASS |

**Result: PASS** (parser-only)

Definitions: *exact* = draft equals the real sale, just tap Confirm. *One-tap fix* = one wrong quantity, one missing/extra line, one wrong payment, or only stray words shown. *Fail* = more than that (use the Sell screen). Word accuracy = 1 − WER on normalized text; char accuracy is more meaningful for unspaced Khmer. Cost = audio minutes per sale × `STT_PRICE_PER_MIN_<PROVIDER>`.

## Per recording

| Provider | File | Outcome | Transcript | Unmatched |
|---|---|---|---|---|
| text-only | s1 | exact (0 edits) | two iced coffee, one croissant, cash |  |
| text-only | s2 | exact (0 edits) | 3 bottled water and 2 croissants khqr |  |
| text-only | s3 | exact (0 edits) | កាហ្វេទឹកកក ពីរ ក្រូសង់ មួយ សាច់ប្រាក់ |  |
| text-only | s4 | exact (0 edits) | one noodle soup, two icd coffee |  |
| text-only | s5 | exact (0 edits) | គុយទាវ ២ ទឹកដប ១ ស្កេន |  |
