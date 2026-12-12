# Kamrai Implementation Plan (P0)

**Status:** Approved for implementation; B1 backend extension authorized 2026-12-13. **Date:** 2026-12-12.
**Inputs:** [MVP_AUDIT.md](MVP_AUDIT.md) (technical baseline) and [MVP_PLAN.md](MVP_PLAN.md) (product scope). This document does not repeat either.
**Contract version:** `v1.4`. Any change to section 4 needs a changelog line in section 9 and must be acknowledged by both owners.

## 1. Final technical recommendations

1. **Postgres (Supabase) becomes the only system of record.** This agrees with MVP_PLAN P0.1, with one simplification: there is no import tooling. Pilot shops onboard fresh into Postgres. The only data in the local path is the demo seed and test shops (confirm: Q1). This removes the import, reconciliation and cutover-rehearsal work.
2. **No dual write.** The Mini App switches its data layer to Postgres behind the existing `VITE_ONBOARDING=on` flag. The JSON-blob sync path (`useShopSync`, `/api/miniapp/state`, `shop_states`) stays untouched for the flag-off build and is deleted after the pilot.
3. **The server computes all money.** `create_sale` already computes totals from item rows, which closes the audit's "client-trusted totals" risk. The client computes only previews (the checkout loss warning) using `src/lib/profit.ts`, which mirrors the SQL rules and is checked against the same golden vectors.
4. **Rules over AI.** Every warning and action comes from a deterministic SQL rule with its evidence returned. There is no LLM and no paid STT in P0. The voice bot stays as it is (flagged per shop and experimental).
5. **Keep what works:**
   - The POS UI and cart.
   - The Telegram auth Edge Function.
   - The `create_sale`, `void_sale` and `refund_sale` idempotency.
   - The stock-movement ledger and practice-sale handling.
   - The PDFs retain the existing renderer/layout. Postgres owners use the authenticated server-data route in §4.8; client snapshots are not accepted on that route.
6. **Integer minor units only** (KHR riel, USD cents), stored per currency and never mixed. Each shop sells in its `base_currency`. Cash tender and change in the other currency keep the existing logic.

## 2. Review of the MVP_PLAN scope

| Feature | Verdict | Reuse | Main change | Complexity | Risk and the simpler alternative chosen |
|---|---|---|---|---|---|
| P0.1 One trusted record | **Approve, simplified** | Schema, RLS, `create_sale`, Dexie queue in `db.ts` | Frontend data layer moves to RPCs | High (mostly frontend) | Drop the import and reconciliation rehearsal (no real legacy data). Risk: hidden local-path usage. Mitigation: a per-device flag, with no data mixing. |
| P0.2 Fast capture | **Approve** | Existing cart UI, offline queue | Add expenses to the offline queue | Medium | Only sales and expenses work offline. Restock and cost edits need a connection and say so. |
| P0.3 Cost and restock | **Approve, simplified** | `stock_movements` trigger | Nullable cost, `restock_item`, weighted average, cost log | Medium | **"Block oversell" changes:** the client soft-blocks and offers a stock correction, but the server **never rejects** a synced sale for stock, because an offline sale already happened. Negative stock becomes an action. **Restock reversal is deferred.** Corrections use `adjust_stock` and `set_item_cost`, both audited. |
| P0.4 Honest profit | **Approve** | `daily_summary` logic, refund-day semantics | New `profit_summary` with known/unknown split | Medium | **Critical existing bug:** `cost_minor` defaults to `0` and onboarding writes `0`, so unknown cost currently counts as 100% margin. Fix: make cost nullable (Q2). |
| P0.5 Guardian and actions | **Approve, narrowed** | Cost snapshots | `profit_actions` SQL rules (5 kinds), dismissals | Medium | Compute actions on read; there is no stored action engine. The checkout warning runs client-side so it works offline. The server only flags. |
| P0.6 Daily review and digest | **Approve** | `nightly-report` function, `_shared/report.ts`, `shops.report_hour` | Hourly cron, claim table, review table, Mini App button | Medium | Today's cron is a fixed 21:00 and ignores `report_hour`. Fix it with an hourly job and an atomic per-shop/day claim. |
| P1 Stars, Plus, weekly review | **Postpone** | `shops.plan`, `effective_plan()` | n/a | High | Stars needs `successful_payment` updates, and the bot token's single `getUpdates` consumer is already contested (local server bot and voice bot). It needs webhook routing first. Every pilot shop is on a trial anyway. |
| Time Machine, themes | **Agree: defer** | n/a | n/a | n/a | n/a |
| Owner withdrawals | **Approve, minimal** | n/a | An expense category excluded from profit | Low | No separate ledger. |
| KHQR confirmation | **Simplify** | Existing `payment_method='khqr'` | None | None | It is a UI label ("merchant confirmed"). No schema change. |
| Staff roles and cost privacy | **Out of scope; risk noted** | `shop_members.role` | n/a | n/a | Staff invites exist and staff can read `items.cost_minor`. The pilot is owner-only (Q3). |

## 3. Ownership and conflict rules

| Area | Claude | Codex |
|---|---|---|
| Owns | `supabase/**`, `src/lib/db.ts`, `src/lib/database.types.ts`, `src/lib/profit.ts` (new), `src/voice/**`, `server/**` | `src/screens/**`, `src/components/**`, `src/context/**`, `src/hooks/**`, `src/i18n/**`, `src/onboarding/*.tsx`, `src/data/**` (new repository adapter), `e2e/**`, `admin/src/**` (UI only) |
| Shared, change by agreement | `src/onboarding/api.ts` (Claude edits the RPC calls, Codex edits the UI usage), `.env.example`, this file | Same |

- The contract (section 4) is frozen before parallel work starts. Codex builds against an in-memory adapter that implements section 4 (extending `e2e/mock.ts`), so Codex is never blocked by migrations.
- Each owner works on their own branch, Claude first per phase. Merge order: Claude's phase PR, then Codex's phase PR rebased onto it.
- Error codes (section 4.6) and action `kind` values are stable keys. Codex maps them to Khmer and English text. Claude writes the digest copy in `_shared/report.ts`. **Khmer copy is reviewed by a native merchant before the pilot.**

## 4. API contracts (v1)

All endpoints are Supabase RPCs called with the session from `telegram-auth`. The rules for every RPC:
- `security definer`, with `assert_member(shop)` (or `assert_owner` where marked).
- `revoke` from `anon`, `grant` to `authenticated`.
- Money is a `bigint` in minor units of the stated currency. Dates are Phnom Penh `date`s.
- Client-generated `uuid` ids make writes idempotent (a retry returns the original row; the same id used for another shop fails with `id_conflict`).
- Limits: `qty` 1–100,000; money 0–10¹²; text fields ≤ 200 characters.

### 4.1 Schema changes (migration `…0011_profit_core.sql`)

| Change | Detail |
|---|---|
| `items.cost_minor` | Becomes nullable; `null` means unknown. Existing `0` becomes `null` (Q2). New items default to `null`. |
| `sale_items.unit_cost_minor` | Becomes nullable. `line_cost_minor` becomes `null` when cost is unknown. |
| `sale_items.discount_minor` | `bigint not null default 0`, between 0 and the line gross. New generated `line_net_minor = qty*unit_price_minor - discount_minor`. Invariant: `sales.total_minor = Σ line_net_minor`. |
| `expenses` (new) | `id uuid pk, shop_id, amount_minor >0, currency, category in (transportation, rent, electricity, packaging, other, owner_withdrawal), expense_date date, note, created_by, created_at, voided_at`. Member read; writes only through RPC; no delete. |
| `stock_purchases` (new) | `id uuid pk, shop_id, item_id, qty >0, total_cost_minor ≥0, currency, unit_cost_after_minor, created_by, created_at, note`. Immutable. |
| `item_cost_log` (new) | Written by a trigger on every change to `items.cost_minor`, plus backfills: `item_id, old_cost, new_cost, source in (setup, manual, restock, backfill), sale_item_count, created_by, created_at`. |
| `stock_movements.reason` | Adds the value `purchase`. |
| `day_reviews` (new) | `shop_id, business_date, confirmed_at, confirmed_by, no_missing_expenses bool`, with primary key `(shop_id, business_date)`. |
| `action_dismissals` (new) | `shop_id, kind, subject_id, dismissed_until timestamptz`, with primary key `(shop_id, kind, subject_id)`. |
| `digest_log` (new) | `shop_id, business_date, attempts, sent_at, last_error`, with primary key `(shop_id, business_date)`. Service-role only. |
| `shops.digest_enabled` | `boolean default true`. The owner can update it. |
| `items` grants | Replace table-wide `UPDATE` with column-level grants (`name, price_minor, low_stock_threshold, track_stock, active, aliases`). Cost and stock change only through RPCs, so the change is always logged. |

### 4.2 Write RPCs

| RPC | Input to output | Rules |
|---|---|---|
| `create_sale` (signature replaced) | Existing params plus `p_discount_minor bigint default 0`, returning the `sales` row | Line cost = item cost converted, or `null`. A custom line's `unit_cost_minor` is optional (`null` = unknown, no longer 0). The discount must be ≤ gross and is allocated by **largest remainder** in proportion to line gross, with ties going to the earlier line, so Σ allocations = discount exactly. Stock may go negative; it is never rejected. |
| `add_expense(p_id, p_shop_id, p_amount_minor, p_currency, p_category, p_expense_date default today_pp, p_note)` | Returns the `expenses` row | Idempotent. `p_expense_date` must not be in the future. Queued offline. |
| `void_expense(p_id)` | Returns the `expenses` row | Idempotent; sets `voided_at`. |
| `restock_item(p_id, p_item_id, p_qty, p_total_cost_minor, p_note)` | Returns `{purchase_id, stock_qty, cost_minor}` | Weighted average, rounded half-up to the minor unit: if `old_cost` is known and `old_stock > 0`: `(old_stock*old_cost + total)/(old_stock+qty)`. If `old_stock ≤ 0`: `total/qty`. If `old_cost` is `null` and `old_stock > 0`: the cost **stays `null`**. Stock movement reason is `purchase`. The cost log source is `restock`. The amount is never an operating expense. Online only. An item that did not track stock starts tracking at the purchased quantity (old stock counts as 0). |
| `set_item_cost(p_item_id, p_cost_minor, p_reason)` | Returns the item | Affects future sales only. Logged as `manual` (`setup` during onboarding). |
| `adjust_stock(p_item_id, p_new_qty)` | Returns the item | `p_new_qty` is the counted quantity (0–1,000,000). Logged as a movement with reason `adjustment`; starts tracking stock. |
| `backfill_sale_costs(p_item_id, p_cost_minor, p_sale_item_ids uuid[])` | Returns `{updated}` | Updates only lines of that item whose `unit_cost_minor is null`; **never overwrites a known cost**. Owner only. Logged as `backfill` with a count. The ids must come from the action evidence the owner confirmed. |
| `confirm_day(p_shop_id, p_date, p_no_missing_expenses bool)` | Returns the `day_reviews` row | Allowed for today or earlier. Re-confirming updates the row. |
| `dismiss_action(p_shop_id, p_kind, p_subject_id)` | Returns void | Dismisses for 7 days. The `missing_cost` kind cannot be dismissed (it drives profit completeness). |
| `set_digest(p_shop_id, p_enabled)` | Returns void | Owner only. The digest hour stays in the existing `set_report_hour`. |
| `save_onboarding_items` (extended) | Items gain optional `cost_minor` (`null` = unknown) and `stock_qty` | `stock_qty` given → `track_stock=true`. The initial cost is logged as `setup`. |

### 4.3 Read RPCs

**`profit_summary(p_shop_id, p_from, p_to)`** returns one row per currency:

```
currency, sales_count, net_sales_minor, refunds_minor, known_cost_minor,
unknown_cost_net_minor, unknown_cost_lines, operating_expenses_minor,
known_contribution_minor, profit_complete bool,
gross_profit_minor (net_sales − refunds − known_cost; null if incomplete),
estimated_profit_minor (gross_profit − operating_expenses; null if incomplete)
```

**`product_profit(p_shop_id, p_from, p_to)`** returns `item_id|null, name, qty, net_minor, known_cost_minor, contribution_minor, unknown_cost_lines, loss_lines`.

**`home_overview(p_shop_id)`** is a single call for slow networks. It returns jsonb:

```json
{ "date": "2026-12-12", "summary": [/* profit_summary rows for today */],
  "review": { "confirmed_at": null, "no_missing_expenses": false },
  "actions": [/* ≤3 from profit_actions */], "last_sale_at": "…" }
```

**`profit_actions(p_shop_id)`** returns at most 3 actions, ordered by rank, then by impact:

```json
{ "kind": "missing_cost", "subject_id": "<item uuid>", "subject_name": "…", "currency": "KHR",
  "period": { "from": "…", "to": "…" }, "impact_minor": 12000, "line_count": 3,
  "evidence": ["<sale_item uuid>", …], "fix": "set_cost" }
```

| Rank | `kind` | Rule (last 14 days, non-voided and non-refunded sales unless stated) | `fix` |
|---|---|---|---|
| 1 | `missing_cost` | Item has sale lines with `unit_cost_minor is null`. Impact = their net. | `set_cost` (then the optional backfill) |
| 2 | `price_below_cost` | Active item with known cost and `price_minor < cost_minor` (will lose money on every future sale). | `edit_price` |
| 3 | `loss_sales` | Item has lines with `line_net < line_cost`. Impact = Σ loss. | `edit_price` / `set_cost` |
| 4 | `negative_stock` | `track_stock` and `stock_qty < 0`. | `adjust_stock` |
| 5 | `day_unreviewed` | Yesterday had sales and no `day_reviews` row. | `review_day` |

### 4.4 Financial rules (identical in SQL and `profit.ts`)

- **Line net** = `qty × unit_price − discount`. **Line cost** = `qty × unit_cost`, or unknown.
- For a period, per currency:
  - `made` = sales with `business_date` in range and status completed or refunded.
  - `refunded` = sales with `refund_business_date` in range.
  - Voided sales are excluded everywhere (void is same-day only).
- Formulas:
  - `net_sales = Σ made.total`
  - `refunds = Σ refunded.total`
  - `known_cost = Σ made known line cost − Σ refunded-with-restock known line cost`
  - `operating_expenses = Σ non-voided expenses in range, category ≠ owner_withdrawal`
- **Completeness:**
  - `unknown_cost_lines` = unknown-cost lines in `made ∪ refunded`.
  - `profit_complete = unknown_cost_lines = 0`.
  - `gross_profit = net_sales − refunds − known_cost` and `estimated_profit = gross_profit − operating_expenses` when complete, else both are `null`. The UI shows "Profit incomplete" and labels the two figures separately (gross profit vs estimated operating profit).
  - `known_cost` can be negative on a day whose refunds returned goods to stock.
  - `known_contribution = (net_sales − unknown_cost_net) − (refunds of known-cost lines) − known_cost`.
- **Loss warning (checkout):** for each line with known cost, `loss = line_cost − line_net` after discount allocation; warn if `> 0`. A line with unknown cost gets a separate "cost unknown" prompt.
- **Timezone:** "today" is always the server's Phnom Penh date (`home_overview.date`). The client never derives the business date from the device clock.

`src/lib/profit.ts` exports `allocateDiscount(lineGross[], discount)`, `lineLoss(line)`, `weightedAverageCost(oldStock, oldCost|null, qty, total)`, and `summarize(sales, expenses)` (used only by tests and the offline preview).

### 4.5 Telegram digest

- **Schedule:** `pg_cron` runs `0 * * * *`. It calls `nightly-report` with `{}`, and the function derives the current Phnom Penh hour.
- **`digest_due(p_date, p_hour)`** (service role) returns shops where all of these hold:
  - `report_hour = p_hour`
  - `digest_enabled`
  - onboarding is complete
  - the shop either has sales or expenses today, or had sales in the previous 7 days
  - the shop is not already in `digest_log` as sent, and has `attempts < 3`
- **Claim:** `digest_claim(shop, date)` upserts and increments attempts. Sending happens only after the claim, and `digest_mark_sent` runs after Telegram returns OK. This gives at most one digest per shop per day, with the rare duplicate that MVP_PLAN discloses.
- **Content** (from `profit_summary` and `profit_actions`):
  - Today's net sales, then either the estimated profit or "Profit incomplete: N sales without cost".
  - The top action, and the review state.
  - If the day has no review and the data looks incomplete, the headline asks for a review instead of stating a profit.
- **Button:** an inline `web_app` button opening `PUBLIC_APP_URL?go=<target>`, where `target ∈ home | review | actions | item:<uuid>`. The frontend validates `go` against this list.
- **Recipients:** owners only for P0 (`shop_members.role='owner'`). This changes from today's all-members behaviour and avoids leaking cost to staff.

### 4.6 Error codes (stable keys raised by RPCs)

`not_authenticated, not_a_member, not_the_owner, consent_required, id_required, id_conflict, sale_id_conflict, sale_id_required, bad_currency, bad_amount, bad_price, bad_qty, bad_category, bad_input, text_too_long, too_many_lines, no_lines, future_date, empty_sale, item_not_found, expense_not_found, sale_not_found, discount_exceeds_total, insufficient_payment, custom_line_needs_name_and_price, void_only_same_day, sale_is_voided, sale_is_refunded, not_dismissable, min_3_items, bad_item_name, bad_item_price, bad_item_cost, bad_item_stock`

Also `bad_range` (read ranges: `from <= to`, at most 400 days). The PostgREST error `message` starts with the key. `sale_id_conflict` is kept (instead of `id_conflict`) on sales for backward compatibility.

### 4.7 Typed client (`src/lib/db.ts`)

Codex calls only these wrappers, never `rpc()` directly: `createSale` (offline queue, `discountMinor`), `voidSale`, `addExpense` (offline queue), `voidExpense`, `listExpenses`, `listItems`, `createItem`, `updateItem` (name, price, threshold, track_stock, active, aliases only), `setItemCost`, `adjustStock`, `restockItem`, `backfillSaleCosts`, `confirmDay`, `dismissAction`, `setDigest`, `flushQueue`, `startQueueSync`, `listQueuedSales`, `listQueuedExpenses`. Checkout previews use `src/lib/profit.ts` (`checkoutWarnings`, `weightedAverageCost`, `allocateDiscount`). Reads (v1.2): `getShopBootstrap`, `getHomeOverview`, `getProfitSummary`, `getProductProfit`, `getProfitActions`, `listSales` (keyset: pass the last row's `created_at` as `before` and `id` as `beforeId`), `setSaleLineCost` (owner; custom lines whose `fix` is `set_line_cost`). Session: `createClient(...).accessToken()` from `src/onboarding/api.ts` is the in-memory token provider for supabase-js `accessToken`. `getDailySummary` was removed (it counted unknown cost as 0).

### 4.8 B1 documents and retained customization (v1.4, frontend handoff)

Implemented in `20260101000014_pilot_documents_customization.sql`, `src/lib/db.ts`, `src/lib/database.types.ts`, `server/postgres-documents.mjs` and `server/index.mjs`. Frontend integration is still required; B2–B6 are unchanged.

**Shop persistence** (all RPCs owner-only):

- `getShopCustomization(shopId)` → `{shop_id,name,shop_type,base_currency,default_exchange_rate,language,invoice_template}`.
- `updateShopCustomization(shopId, patch)` → the same saved object. Patch keys: `name` (1–60 characters), `shop_type` (existing three values or null), `language` (`km|en`), `default_exchange_rate` (whole 1–100000), `invoice_template`. Omitted fields stay unchanged. Currency/owner/financial-history changes are rejected.
- `invoice_template` is the **complete** existing editor object: `{businessName,phone,footer,accent,showSignature,language}`. Limits: 120/60/500 characters; accents `green|ink|blue`; boolean signature; `km|en`. Stored in `shops.invoice_template`. Appearance remains the existing receipt branding, not a new theme system.

**Product persistence:** new `items` fields are `name_km` (≤200), `category` (1–120), `visual` (existing 12 icon keys), `photo_url` (nullable PNG/JPEG/WebP base64 data URL, ≤700000 characters), `frequently_sold` and `verified` (booleans). `listItems()` returns them. `createItem()` accepts these in its existing insert; non-default metadata requires the owner. `setItemMetadata(itemId, patch)` patches only these six keys and returns the saved item. Clear a photo with null. Defaults: empty Khmer name, General/package, no photo, false/true. No remote photo fetches, SVG, arbitrary JSON or new storage service. Existing name, price, aliases, active/archive and threshold fields retain their contracts; cost/stock still use audited functions.

**Document HTTP contract:**

```http
POST /api/documents/invoice
Authorization: Bearer <await client.accessToken()>
Content-Type: application/json

{"shopId":"<uuid>","saleId":"<uuid>"}
```

Daily report: `POST /api/documents/daily` with `{"shopId":"<uuid>","date":"YYYY-MM-DD"}`; omitted date uses SQL Phnom Penh today. Response: `200 application/pdf` bytes. Optional `nativeDownload:true` returns `200 application/json` `{url,filename}` when HTTPS `PUBLIC_APP_URL` is configured; the opaque download URL expires after five minutes. Otherwise PDF bytes are returned. Never log or persist the bearer token. No client snapshot, totals, summary or costs are accepted. Missing/expired/invalid credentials → 401; owner denial → 403; invalid request/missing sale → 400; unavailable upstream → 503, fixed safe error text.

Node configuration: `SUPABASE_URL` + **public anon** `SUPABASE_ANON_KEY`, both required together. It forwards the user's JWT to PostgREST RPC `owner_document(p_shop_id,p_kind,p_sale_id?,p_date?)`; Supabase verifies the JWT, then `assert_owner` scopes the shop. No service-role credentials or legacy session/dual write. Legacy flag-off routes remain separate. The Node gateway does not need the JWT signing secret.

`owner_document` returns `{kind,date,generated_at,shop,sale,summary,sales}`. Invoice `sale` is the stored sales row plus `discount_minor` (SQL sum of stored allocations) and `lines` (stored net/discount/historical cost snapshots). Daily `summary` is exactly `profit_summary` per currency; `sales` lists stored totals/status/date/currency. All values share one SQL statement snapshot. Renderer uses these amounts without recalculating profit or converting at today's exchange rate. Unknown costs keep headline gross/estimated profit incomplete, with known contribution separately labelled. Invoice output never exposes internal costs. Existing PDF renderer, fonts and page layout are reused.

**Codex integration:**

1. `ConnectedApp`/repository: fetch `getShopCustomization` on bootstrap/reopen; map `invoice_template` to `shop.invoiceTemplate`. Map product snake-case fields in `productFromRow`; preserve nullable photos and booleans. Use existing business-type mapping, currency stays fixed.
2. `ConnectedScreens`, `InvoiceTemplateScreen`, `ProductScreens`, `AppContext`: reuse existing editors, await confirmed owner writes, retain input on failure and refresh saved responses. Existing `updateShop()` local mutations must not be treated as persisted in repository mode. Product metadata may be included at creation; edits use `setItemMetadata`, independently from logged financial edits.
3. `services/documents.ts`/connected receipt/reports: use the shared in-memory token, send IDs/date only, handle Blob or native download response, loading/401/error states and pending-queue warning. Remove the current unavailable message only after integration passes. Do not reuse legacy snapshot financial calculations for previews.
4. Acceptance: actual merchant UI save → close/reopen retains identity/template/photo/category/metadata; another owner/staff cannot edit/export. Both owner PDFs open; missing/expired/tampered/foreign-shop requests fail. PDF totals/discounts/historical costs agree with stored records; missing costs remain incomplete; currencies stay separate. Existing cash/KHQR POS and profit screens must still pass affected regressions.

## 5. Tasks and sequence

The phases are sequential. Inside a phase, C and X run in parallel against contract v1.

| ID | Owner | Task | Files | Depends on | Acceptance criteria |
|---|---|---|---|---|---|
| **Phase 1: data core** | | | | | |
| C1 | Claude | Migration 0011: section 4.1 schema plus the 4.2 write RPCs | `supabase/migrations/…0011_profit_core.sql` | Approval | Migrates on top of 0010. All existing SQL tests pass after the necessary updates. |
| C2 | Claude | SQL tests for C1 | `supabase/tests/11_profit_core.test.sql` | C1 | The golden vectors (section 6) pass. Exactly-once on retry. RLS isolation for every new table. The column grants block direct cost and stock edits. |
| C3 | Claude | `profit.ts`, plus `db.ts` wrappers for every RPC (expense in the offline queue), regenerated types, and `onboarding/api.ts` calls | `src/lib/*`, `src/onboarding/api.ts` | C1 | TS tests use the same vectors. A queued expense or sale replayed twice gives one row. |
| X1 | Codex | Repository adapter (Postgres plus in-memory mock) behind the flag; `AppContext` reads and writes through it | `src/data/repository.ts`, `src/context/AppContext.tsx`, `e2e/mock.ts` | Contract v1 | Flag off: today's behaviour is unchanged (existing e2e passes). Flag on: no `localStorage` business data. |
| X2 | Codex | Sell flow on `create_sale` with the cart-level discount, the client loss warning ("Sell anyway" or edit), the unknown-cost prompt, and the stock soft-block plus correction | `SalesScreens.tsx` | X1, C3 | The MVP_PLAN loss example (500៛) appears before saving. Offline and failed states are visible and never look saved. |
| X3 | Codex | Expense add and void (amount, category, defaulted date), including the owner-withdrawal category | `ExpenseScreens.tsx` | X1 | Works offline. Withdrawals are labelled as excluded from profit. |
| **Phase 2: profit and actions** | | | | | |
| C4 | Claude | `profit_summary`, `product_profit`, `profit_actions`, `home_overview`, `confirm_day`, `dismiss_action`; retire the `daily_summary` callers | Migration `…0012_profit_reads.sql`, tests `12_*.sql`, `db.ts` | C1 | Each action kind has a positive and a negative test. `missing_cost` cannot be dismissed. Profit is `null` whenever any unknown-cost line exists. |
| X4 | Codex | Home: recorded → completeness → up to 3 actions with evidence and fix or dismiss; daily review flow | `HomeScreen.tsx` | C4 | The figures match `home_overview` exactly. After a fix, the action disappears on refresh. |
| X5 | Codex | Products: cost (with "unknown"), opening stock, restock (quantity plus total cost, previewing the unit cost via `weightedAverageCost`), stock correction, backfill confirmation | `ProductScreens.tsx`, `onboarding/screens.tsx` | C3, C4 | The 10@3,000៛ + 10@4,000៛ case shows 3,500៛. A backfill lists the affected sales before confirming. |
| X6 | Codex | Reports and profit-by-product on the read RPCs; PDFs via §4.8 owner route | `ReportScreens.tsx`, `services/documents.ts` | C4 | No client-side profit maths in reports. PDFs open from Postgres data. |
| **Phase 3: Telegram** | | | | | |
| C5 | Claude | Hourly cron, `digest_due`/`claim`/`mark_sent`, `nightly-report` rewrite, Khmer/English copy, `web_app` button | Migration `…0013`, `supabase/functions/nightly-report/*`, `_shared/report.ts` | C4 | Function tests: one send per shop/day under concurrent invocations; a failure is retried at most 3 times; the incomplete-day wording is used; owners only; the token is never logged. |
| X7 | Codex | `?go=` deep-link routing, digest settings (time, mute) | `App.tsx`, `TelegramScreens.tsx`, `SettingsScreens.tsx` | C5 | Unknown `go` values fall back to Home. Mute takes effect from the next hour. |
| **Phase 4: pilot readiness** | | | | | |
| C6 | Claude | Security pass on the new RPCs; backup/restore rehearsal on a Supabase copy; `.env.example` and README update | `supabase/README.md`, `README.md` | C1–C5 | A restore reproduces identical `profit_summary` results. |
| X8 | Codex | E2E: onboarding → first sale → loss warning → expense → review → action fix, on a small Android viewport inside the Telegram WebView | `e2e/*.spec.ts` | All | Runs green in CI against the mock and once against a local Supabase. |

## 6. Testing requirements

**Golden vectors.** Each vector is asserted in the SQL tests (C2/C4) **and** the TS tests (C3):

| # | Case | Expected |
|---|---|---|
| G1 | Two items at 5,000៛, cost 3,000៛ each, 1,000៛ discount, 1,000៛ expense | net 9,000, cost 6,000, profit **2,000** |
| G2 | G1 with one cost removed | `profit_complete=false`, `estimated_profit=null`, 1 unknown line |
| G3 | G1 voided the same day | Excluded from totals; stock restored exactly once (a void retry does not restore again) |
| G4 | 5,000៛ item, cost 3,000៛, 2,500៛ discount | Loss warning **500៛**; a `loss_sales` action appears |
| G5 | Restock 10@3,000 and then 10@4,000 from zero stock | Cost **3,500៛** |
| G6 | Restock while the old cost is unknown and stock > 0 | Cost stays `null` |
| G7 | Discount of 100 over line grosses 1,000/1,000/1,000 | Allocation 34/33/33; sum is exact |
| G8 | USD sale paid in KHR with change in USD | Existing `expected_cash` results are unchanged |
| G9 | Refund on day 2 of a day-1 sale (with restock) | Day-1 totals unchanged; day 2 has `refunds = total` and the cost returned |
| G10 | Expense with category `owner_withdrawal` | Excluded from `operating_expenses` |
| G11 | Sale at 23:59 versus 00:01 Phnom Penh | Lands on the correct `business_date` |

**Also required:**
- RLS isolation tests for every new table and RPC.
- Concurrency tests for idempotent retries and the digest claim.
- The existing `npm run test:all` suite stays green.
- `npm run test:e2e` stays green for both flag states.
- No real Telegram calls in tests (the fetch fake already exists).

## 7. Explicitly out of P0

Stars and Plus gating, the weekly review, restock reversal, partial refunds, credit and customers, staff roles and cost privacy, multi-shop, forecasting and simulation, and AI or voice expansion. Deleting the local JSON path comes after the pilot.

## 8. Open questions for the founder

1. **Q1:** Is there any real merchant data in the local (`localStorage`/SQLite) path that must be migrated? This plan assumes none.
2. **Q2:** Treat every existing `cost_minor = 0` as unknown (`null`)? This is recommended, because no real pilot data exists yet.
3. **Q3:** Is the pilot owner-only (no staff invites)? Otherwise staff can see costs.
4. **Q4:** USD cents limit cost precision for very cheap items (for example $0.0375). Is a KHR-first pilot acceptable, or must sub-cent USD costs be supported (+schema work)?
5. **Q5:** Who reviews the Khmer copy for warnings and the digest?

## 9. Changelog

- v1.4 (2026-12-13, authorized B1 fixes): owner-authenticated server-data PDFs; retained shop/receipt/product customization persistence and typed wrappers (§4.8). Frontend handoff pending; no B2–B6 changes.

- v1 (2026-12-12): Initial contracts.
- v1.3 (2026-12-12, pilot blockers B2–B5): `list_sales` gains `p_before_id` (stable cursor); `digest_claim` takes an exclusive lease; failed digests retry on later hours the same day; digest errors use fixed codes.
- v1.2 (2026-12-12, C4/C5 + QA gaps): added `shop_bootstrap`, `list_sales`, `set_sale_line_cost`, the `accessToken()` provider, the `bad_range` error; `nightly_report_payload` was replaced by `digest_due`/`digest_claim`/`digest_mark` (hourly, owners only).
- v1.1 (2026-12-12, C1–C3): `adjust_stock` drops `p_reason`; restocking an untracked item starts tracking; `profit_summary` adds `gross_profit_minor`; full error-code list; section 4.7 typed client. `upsertItem` is replaced by `createItem` + `updateItem`.
