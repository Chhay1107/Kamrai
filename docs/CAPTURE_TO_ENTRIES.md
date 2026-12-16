# Capture to Entries (pitch MVP)

A merchant sends one photo of a handwritten bookkeeping page to the bot. AI reads it into **draft** entries.
The merchant reviews and corrects them in the Mini App, then saves them as real sales and expenses.
Plan approved by the founder on 2026-12-16. Branch: `feat/capture-to-entries`. Staging only; production is on hold.

## Flow
1. Bot (`server/telegram.mjs`) receives a photo → finds the owner → downloads → hashes → `capture_begin`
   (duplicate check) → stores the photo privately → replies "Reading your page…".
2. Extraction (`server/capture-extract.mjs`, Claude vision, structured JSON) → `capture_finish` stores the draft.
   The AI never writes sales or expenses.
3. Bot replies with the count, the number needing review and a "Review" Web App button (`?go=capture:<id>`).
4. Review screen: photo, editable rows, exact-name product match or manual pick, totals by type and currency,
   MainButton "Save X entries" → confirmation.
5. `capture_save` (signed-in owner) writes through `create_sale` / `add_expense` in one transaction → completed.
6. The Mini App asks the Railway gateway to send the "saved" message (`capture_notice`, once).

## Decisions
| Topic | Decision |
|---|---|
| Model | Claude Opus 5.5 to start; cheaper model only after measured accuracy on `/samples` |
| Stock | Imports never change current stock (`kamrai.capture_no_stock`, set only inside `capture_save`) |
| Shape | One notebook row = one sale with one line, or one expense |
| Sale details | Payment `cash`, note `Notebook import`, time = noon Phnom Penh on the notebook date |
| Expense details | Category from the row, default `other`; note `Notebook import: <name>` |
| Product match | Exact name (or Khmer name) only; never creates products; unmatched = custom line (cost unknown) |
| Duplicates | Same photo bytes per shop = one import (`unique (shop_id, photo_sha256)`); failed imports may retry |
| Double save | `capture_save` locks the import; a completed import returns its stored result and writes nothing |
| Auth | Mini App uses the Supabase session minted by `telegram-auth` from verified `initData`; SQL checks the owner |
| Photo | Private bucket `capture-photos`, path `<shop_id>/<import_id>.<ext>`, members read via signed URL |
| Notice | At most once (`notified_at`); the Mini App's own success screen always shows the result |
| Currency | Every entry is saved in the shop's own currency (`wrong_currency:N`); other-currency rows are flagged for the owner to convert. The app's lists and Home figures assume one currency, and an other-currency expense stopped the app from opening |

## Extraction
- One Claude call per photo: image + system prompt + JSON schema (`output_config.format`), effort `high`,
  server-side refusal fallback (`fallbacks: "default"`). Model/effort override: `CAPTURE_MODEL`, `CAPTURE_EFFORT`.
- The model also copies each number as written; code re-reads it (Khmer numerals included) and flags disagreements.
- Code flags: unsure or missing fields, qty × price ≠ amount, derived amounts, future or >1-year-old dates,
  fractional qty/riel, page total ≠ sum of rows. A row with only an amount is one unit (not flagged).
- Errors map to fixed codes (`ai_not_configured`, `ai_unavailable`, `ai_refused`, `ai_bad_output`,
  `image_unsupported`, `image_too_large`); a failed read never produces entries.

## Bot behaviour
- Cloud bot only, and only when `SUPABASE_SERVICE_ROLE_KEY` is set (start-up log says "Notebook capture is on/off").
- Photo: largest size, ≤ 5 MB, kept in memory and wiped after use. One page at a time per chat, 3 at once overall.
- Albums: one "one page at a time" reply, nothing read. Image sent as a file: "send it as a photo".
- Same photo again: no second reading; the reply depends on the earlier import (waiting, saved, closed…).
- Photo storage failing does not stop the reading (the review screen then has no photo).
- Messages in the shop's language (en/km); unknown users get the Khmer "open Kamrai and set up" reply.

## Review screen
- Opened by `?go=capture:<id>` (owner Mini App only). Shows the photo (signed link, zoom), each row, totals per
  type and currency, and a hint when the page total differs from the rows.
- Rows the reader was unsure about are marked "Check"; the owner opens each and confirms. Rows with missing or
  invalid values are marked "Incomplete". MainButton "Save X entries" stays disabled until all are done.
- The owner can change type, date, currency, name, quantity, price, amount, category; link a sale to one of
  their products (same currency); add rows (page date by default) and delete rows; or discard the whole page.
- Save asks for confirmation, then `capture_save`. Edits are kept only while the screen is open.
- After saving: a success view (counts and totals per type, a note that entries keep their notebook dates and,
  when any row is not today, that Home shows today only), "Go to Home" and "Send another page" (closes the
  Mini App). The app's own lists reload so Home's recent sales include the new records. Opening a saved page
  later shows the same view from the stored result.

## Error states
| Case | Where | What the merchant sees / can do |
|---|---|---|
| Blurry or unreadable photo | bot | "Too hard to read" + how to retake; the same photo may be sent again |
| No entries found | bot, review link | "No sales or expenses found" + send a clearer photo |
| AI failure | bot | "Could not read right now, send the same photo again"; that photo is read again |
| AI not configured | bot | "Not available right now"; nothing recorded as entries |
| Duplicate photo | bot | Reply depends on the earlier import: still reading, waiting (Review button), saved, or closed |
| Invalid entries | review | Rows marked Incomplete with a field message; Save disabled until fixed |
| Row refused by the database | review | That row is marked Check (product link removed if the product is gone), message names the row |
| Save fails (network, server) | review | Nothing saved (one transaction), entries kept, Save again |
| Page saved/discarded elsewhere | review | Screen reloads and shows the page as it now is; nothing added |
| Repeated taps / Telegram updates | both | Busy buttons, one job per chat, same photo = one import, `capture_save` locks and returns the stored result |

## Saved message
- The Mini App calls `POST /api/capture/<id>/notify` on the Railway server with the owner's Supabase session.
  The server forwards that session to `capture_notice` (anon key; no service key on this path), which checks the
  owner, requires a saved import and answers at most once. The chat id comes from SQL, never from the client.
- The bot then sends counts and totals per currency in the shop language, with an "Open Kamrai" button.
  A failure here never affects the success view; errors map to fixed codes (401, 403, 409, 502, 503).

## Known limits (pitch)
- The old Home shows the chosen dates only. Demo with a page dated today; older dates are saved and appear
  when those dates are chosen in Reports.
- A page written in the other currency must be converted by the owner row by row (no automatic exchange).
- One photo at a time; no albums, no import history screen, no fuzzy matching.

## Environment (Railway staging, set by the founder)
`ANTHROPIC_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (bot-only capture functions and the photo bucket).
Optional: `CAPTURE_MODEL`, `CAPTURE_EFFORT`.

## Progress
- [x] Step 1: migration `20260101000016_capture_imports.sql` + `supabase/tests/16_capture.test.sql` (57 checks)
- [x] Step 2: extraction service (`server/capture-extract.mjs`), checks (`server/capture-normalize.mjs`),
  18 unit tests, accuracy script `scripts/capture-eval.mjs`. **Accuracy run pending:** the Claude Console org
  has no API credits yet (the run stops with `ai_unavailable (no_api_credits)`).
- [x] Step 3: bot photo handler and result message (`server/capture-bot.mjs`, `server/capture-store.mjs`),
  13 tests. Not yet run against real Supabase storage or real Telegram (needs staging migration + env).
- [x] Step 4: review screen (`src/screens/CaptureScreens.tsx`, `src/data/captureDraft.ts`), 9 unit tests,
  3 Playwright tests on the mocked backend (`e2e/capture-review.spec.ts`). The Save button already calls
  `capture_save`; step 5 adds the success screen and the bot's "saved" message.
- [x] Step 5: success screen, saved message (`server/capture-notice.mjs`, `POST /api/capture/:id/notify`),
  shop-currency rule; 4 server tests, 4 e2e tests (incl. Home figures and recent sales after saving)
- [x] Step 6a: error states reviewed; review screen handles refused rows, stale pages, discard errors (6 e2e tests)
- [x] Step 6b: staging backup, migration 0016, service key, deploy `6b969c60` (see STAGING.md)
- [ ] Step 6c: API key + credits, phone checks C-1..C-14 (FOUNDER_TESTING.md), accuracy report on 5–10 pages
