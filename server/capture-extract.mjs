// Capture to Entries: reads one photo of a handwritten bookkeeping page with Claude (vision + JSON output).
// The result is a DRAFT only (see capture-normalize.mjs); saving real records needs the owner's confirmation.
import Anthropic from '@anthropic-ai/sdk';
import { FIELDS, normalizeExtraction } from './capture-normalize.mjs';

export const DEFAULT_MODEL = 'claude-opus-5-5';
export const DEFAULT_EFFORT = 'high';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export class CaptureError extends Error {
  /** code: ai_not_configured | ai_unavailable | ai_refused | ai_bad_output | image_unsupported | image_too_large */
  constructor(code, detail = null) { super(code); this.name = 'CaptureError'; this.code = code; this.detail = detail; }
}

const nullable = schema => ({ anyOf: [schema, { type: 'null' }] });
const CONFIDENCE = { type: 'string', enum: ['high', 'medium', 'low'] };
const text = { type: 'string' };
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

/** What the model must return. Numbers use Arabic digits in major units (dollars, riel). */
// The API compiles at most 16 nullable/union parameters per schema (400 otherwise): copied text uses "" instead of null.
export const EXTRACTION_SCHEMA = object({
  page: object({
    quality: { type: 'string', enum: ['clear', 'hard_to_read', 'unreadable'] },
    kind: { type: 'string', enum: ['notebook', 'receipt', 'other'] },
    total: nullable(object({ amount: { type: 'number' }, currency: nullable({ type: 'string', enum: ['KHR', 'USD'] }), written: text })),
    skipped: { type: 'array', items: object({
      reason: { type: 'string', enum: ['crossed_out', 'subtotal', 'running_total', 'header', 'other'] }, text }) },
  }),
  entries: { type: 'array', items: object({
    row: { type: 'integer' },
    type: nullable({ type: 'string', enum: ['sale', 'expense'] }),
    expense_category: nullable({ type: 'string', enum: ['transportation', 'rent', 'electricity', 'packaging', 'other'] }),
    date: nullable({ type: 'string', format: 'date' }),
    date_source: { type: 'string', enum: ['written', 'inherited', 'page', 'none'] },
    written_date: text,
    item: nullable(text),
    qty: nullable({ type: 'number' }), written_qty: text,
    unit_price: nullable({ type: 'number' }), written_unit_price: text,
    amount: nullable({ type: 'number' }), written_amount: text,
    currency: nullable({ type: 'string', enum: ['KHR', 'USD'] }),
    confidence: object(Object.fromEntries(FIELDS.map(f => [f, CONFIDENCE]))),
    needs_review: { type: 'array', items: { type: 'string', enum: FIELDS } },
    note: text,
  }) },
});

export const SYSTEM_PROMPT = `You read photos of handwritten bookkeeping pages from small shops in Cambodia and list every money record on the page as JSON.
The owner will check your list before anything is saved, so be accurate and honest about what you cannot read.

Pages may be in Khmer, English or both, written by hand, sometimes on a printed form. Read each row:
- item: the item or description exactly as written (keep Khmer script; do not translate or "correct" it).
- qty, unit_price, amount: as numbers in Arabic digits. Convert Khmer numerals (០១២៣៤៥៦៧៨៩) to 0-9. Money is in major units: dollars (1.50) or riel (15000). Also copy each value exactly as written into written_qty, written_unit_price, written_amount (keep Khmer numerals, symbols and separators as on the page).
- currency: USD for $, ដុល្លារ, dollar or cent amounts; KHR for ៛, រៀល, riel. With no mark, decide only when it is clear (amounts like 2.50 are USD; whole amounts in hundreds or thousands like 5000 are usually KHR). If unclear, use null.
- type: "sale" for money coming in (sold, ចំណូល, លក់, or rows of the shop's own sales invoice/receipt); "expense" for money going out (bought, paid, ចំណាយ, ទិញ, costs). If unclear, null. For expenses, expense_category: transportation, rent, electricity, packaging, otherwise other.
- date: YYYY-MM-DD. Cambodian dates are day/month/year. date_source: "written" if on the row, "inherited" if the row is under a date written above it, "page" if from the page header/footer, "none" if no date applies (then date is null). If the year is not written, use the year of the business date given below, unless that puts the date after the business date, then use the previous year, and mark the date confidence "medium".

Rules:
- Never invent numbers, items or dates. Anything you cannot read is null. Copied text fields (written_*, note, skipped text, total written) are "" when there is nothing to copy. A row with only an amount has qty null and unit_price null.
- Skip rows that are clearly crossed out, and subtotal, running total, balance or carried-forward lines; list them in page.skipped instead of entries. A page grand total goes in page.total, not entries.
- confidence per field: high = clearly legible; medium = probably right; low = guessed or partly illegible. Put every field that the owner should check in needs_review, including any row where qty × unit_price does not equal amount.
- One row on the page = one entry, in page order (row = 1, 2, 3...). Ignore printed form labels, shop name, phone numbers and invoice numbers.
- page.quality: "unreadable" if the photo is too blurry, dark or cut off to read; "hard_to_read" if parts are uncertain. If the photo has no bookkeeping records, return no entries.`;

/** JPEG / PNG / WebP by their first bytes; anything else is refused. */
export function imageMediaType(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * @param client  an Anthropic client (injected in tests)
 * @returns extract({ image: Uint8Array, businessDate: 'YYYY-MM-DD', baseCurrency? }) ->
 *          { status, extracted, model, usage: {input_tokens, output_tokens, thinking_tokens, ms} }
 */
export function createExtractor({ client = new Anthropic({ timeout: 120_000 }), model = DEFAULT_MODEL, effort = DEFAULT_EFFORT,
  now = () => Date.now(), newId } = {}) {
  return async function extract({ image, businessDate, baseCurrency = null }) {
    const mediaType = imageMediaType(image);
    if (!mediaType) throw new CaptureError('image_unsupported');
    if (image.length > MAX_IMAGE_BYTES) throw new CaptureError('image_too_large');
    const started = now();
    let response;
    try {
      response = await client.beta.messages.create({
        model, max_tokens: 16000,
        // A safety-classifier decline is retried server-side on Anthropic's default fallback model.
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        output_config: { effort, format: { type: 'json_schema', schema: EXTRACTION_SCHEMA } },
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: Buffer.from(image).toString('base64') } },
          { type: 'text', text: `Business date today (Phnom Penh): ${businessDate}.${baseCurrency ? ` The shop's main currency is ${baseCurrency}; use it only as a weak hint.` : ''}\nList the records on this page.` },
        ] }],
      });
    } catch (error) {
      // Never pass SDK errors on: they can include request details. Map to fixed codes; `detail` is for logs only.
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) throw new CaptureError('ai_not_configured', `http_${error.status}`);
      if (error instanceof Anthropic.BadRequestError && /credit balance/i.test(error.message)) throw new CaptureError('ai_unavailable', 'no_api_credits');
      if (error instanceof Anthropic.APIError) throw new CaptureError('ai_unavailable', error.status ? `http_${error.status}` : 'connection');
      if (/authentication|api key|apiKey/i.test(error?.message ?? '')) throw new CaptureError('ai_not_configured', 'no_credentials');
      throw new CaptureError('ai_unavailable', 'unknown');
    }
    if (response.stop_reason === 'refusal') throw new CaptureError('ai_refused');
    if (response.stop_reason === 'max_tokens') throw new CaptureError('ai_bad_output');
    const block = response.content.find(b => b.type === 'text');
    let raw;
    try { raw = JSON.parse(block?.text ?? ''); } catch { throw new CaptureError('ai_bad_output'); }
    const { status, extracted } = normalizeExtraction(raw, { businessDate, ...(newId ? { newId } : {}) });
    const u = response.usage ?? {};
    return {
      status, extracted, model: response.model ?? model,
      usage: { input_tokens: u.input_tokens ?? 0, output_tokens: u.output_tokens ?? 0,
        thinking_tokens: u.output_tokens_details?.thinking_tokens ?? null, ms: now() - started },
    };
  };
}
