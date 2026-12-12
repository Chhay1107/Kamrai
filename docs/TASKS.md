# Kamrai P0 Task Tracker

Source of truth for scope and contracts: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) (contract **v1.3**). Updated 2026-12-12. Backend review: [QA_REPORT.md](QA_REPORT.md). Latest acceptance decision: **NO-GO**, [PILOT_READINESS.md](PILOT_READINESS.md).

## API readiness for Codex

| Area | Status | Use |
|---|---|---|
| Write contract (§4.2): sales with discount, expenses, restock, cost, stock, backfill, review, dismiss, digest mute | **Ready.** Implemented and tested | `src/lib/db.ts` wrappers (§4.7) |
| Checkout and restock preview maths | **Ready** | `src/lib/profit.ts`: `checkoutWarnings`, `weightedAverageCost`, `allocateDiscount` |
| Onboarding items with cost and opening stock | **Ready** | `createClient().saveItems(..., { costMinor?, stockQty? })` |
| Read contract (§4.3): `profit_summary`, `product_profit`, `profit_actions`, `home_overview` | **Ready.** Implemented and tested (C4) | `getProfitSummary`, `getProductProfit`, `getProfitActions`, `getHomeOverview` |
| Shop bootstrap, sales history, session token (Codex gaps 1–3) | **Ready** | `getShopBootstrap`, `listSales`, `createClient(...).accessToken()` |
| Custom-line cost repair | **Ready** | `setSaleLineCost` (action `fix = set_line_cost`) |
| Telegram digest and `?go=` deep links (§4.5) | **Ready (backend, C5).** Not deployed | The app must route `go=home|review|actions|item:<uuid>` |

## Completed

- **C1, migration `20260101000011_profit_core.sql`:**
  - Unknown cost is stored as `NULL`; existing `0` costs became `NULL` (Q2 default).
  - Sale lines get a discount split by largest remainder, plus `line_net_minor`.
  - Sale lines can no longer be edited; the only allowed change is filling an unknown cost.
  - New tables `expenses`, `stock_purchases`, `item_cost_log`, `day_reviews`, `action_dismissals`, `digest_log`, and `shops.digest_enabled`.
  - Column-level `UPDATE` grants on `items`, so cost and stock change only through logged functions.
  - New or changed functions: `create_sale(+p_discount_minor)`, `add_expense`, `void_expense`, `restock_item`, `set_item_cost`, `adjust_stock`, `backfill_sale_costs`, `confirm_day`, `dismiss_action`, `set_digest`, and an extended `save_onboarding_items`.
- **C2, `supabase/tests/11_profit_core.test.sql`:** 83 new assertions covering golden vectors G1, G3, G4, G5, G6 and G7, idempotent retries, the immutable sale history, the cost log, backfill rules, isolation for every new table and function, staff and owner limits, and anon access. Two existing tests were updated for the new grants (`01`: a direct stock UPDATE is now denied and `adjust_stock` is used; `03`: moving an item's shop is now "permission denied").
- **C3:**
  - `src/lib/profit.ts` and its tests (G1–G7, G9, G10, currency separation).
  - `db.ts`: discount argument, an offline expense queue (Dexie v2), and wrappers for all write functions; `upsertItem` is replaced by `createItem` + `updateItem`.
  - `database.types.ts` was updated by hand, because the Supabase CLI is not installed.
  - `onboarding/api.ts` sends cost and stock.

**Test results** (2026-12-12): SQL 357/357, TS 119/119, server 25/25, `npm run build` OK. E2E was not run (no frontend changes).

- **C4/C5 and QA fixes** (migration `…0012_profit_reads.sql`): profit reads and actions; `shop_bootstrap`, `list_sales`, `set_sale_line_cost`; the digest moved off the 0-cost `daily_summary` to `digest_due` (hourly at each shop's hour, owners only, atomic claim, at most 3 attempts, incomplete-profit wording, Mini App button); `getDailySummary` removed; `accessToken()` added. Tests: `12_profit_reads` (52), digest handler and formatter rewritten. **Results:** SQL 409/409, TS 134/134, server 25/25, e2e 19/19 plus legacy 2/2, build OK.

- **Pilot blockers B2–B5** (migration `…0013_pilot_blockers.sql`, digest handler, `listSales`): exclusive digest lease, same-day retry of failed digests, `(created_at, id)` sales cursor, token-safe transport errors. Results: SQL 428/428, Codex SQL probe 13/13, digest security probe 1/1, TS 136/136, server 25/25, Playwright 22 (B1 still an expected failure), build OK. See PILOT_READINESS "Blocker resolution".

## In progress

- **Final acceptance completed: NO-GO.** Existing regression suites pass, but the normal-entry journey and four targeted backend checks fail. See the acceptance handoff below; do not interpret passing mock-backed tests as pilot sign-off.
- **Codex X1–X3:** Phase 1 frontend increment implemented and tested against the typed client through a test-only HTTP adapter. Production Postgres cutover remains blocked; see the Codex handoff below. These tasks are not yet marked complete.

## Remaining (in order)

1. **Codex:** X1 cutover using the new bootstrap, session and sales wrappers, then X4–X7 and X8 (see QA_REPORT §5).
2. **Ops (needs approval):** apply 0011–0012 to the pilot Supabase project; deploy `telegram-auth` and `nightly-report`; set the Vault secrets and `PUBLIC_APP_URL`; confirm the hourly cron.
3. **C6 (Claude):** backup/restore rehearsal on a copy once the project exists; README and `.env.example` updates; regenerate `database.types.ts`.

**Additional acceptance gates:** Claude must resolve B2 digest claim exclusivity, B3 failed-delivery retry eligibility, B4 timestamp-tied sales pagination, and B5 bot-token redaction from transport errors. Existing v1.2 bootstrap/session/read wrappers are available; the old missing-endpoint dependencies below are historical, not current blockers.

## Changes needing Codex coordination

- `src/lib/db.ts`: use `createItem`/`updateItem` (`upsertItem` was removed and was unused). A product edit that changes cost must call `setItemCost`; a stock edit must call `adjustStock`. Direct table updates of `cost_minor` or `stock_qty` now fail with "permission denied".
- A custom-line cost left empty means **unknown**: send no `unitCostMinor`; never send 0 for "not entered".
- `create_sale` now takes the cart-level discount as `discountMinor`. Do not pre-split it or lower unit prices for a discount.
- An expense date defaults to Phnom Penh today; future dates are rejected with `future_date`.
- `onboarding/api.ts` is shared: Claude changed only the `saveItems` payload. Codex owns the onboarding screens that collect cost and stock.
- Error keys (§4.6) need Khmer and English strings (Codex), including the new `bad_range`.
- **New in v1.3:** `listSales` paging needs `before` **and** `beforeId` (the last row's `created_at` and `id`).
- **New in v1.2:** `getDailySummary` is removed; use `getProfitSummary`. Show "Profit incomplete" whenever `profit_complete = false` and label gross and estimated profit separately. Pass action `evidence` ids to `backfillSaleCosts` (`set_cost`) or `setSaleLineCost` (`set_line_cost`) only after the owner confirms. Use `bootstrap.business_date` as "today".

## Blockers and open questions

- Q1–Q5 (plan §8) are unanswered. The defaults used: Q1 no legacy migration; **Q2 existing 0 costs treated as unknown (applied in 0011)**; Q3 an owner-only digest; Q4 a KHR-first pilot (USD costs are whole cents); Q5 Khmer copy review still needs an owner.
- `database.types.ts` should be regenerated with `npm run types:gen` once a database with migrations 0011+ is available.

## Codex frontend handoff — 2026-12-12

### Implemented in this increment

- **X1 (partial):** `src/data/repository.ts` adapts the approved `db.ts` wrappers; `connectRepository.ts` accepts a verified profile and in-memory token provider. `AppProvider` accepts the repository without loading/writing legacy business storage or invoking legacy Telegram snapshot sync. Pending expenses and stock previews survive queue reload; rejected drafts have explicit retry/remove controls. **The normal app entry still uses the existing data path.** Do not call X1 complete or enable the cutover yet.
- **X2 (partial):** Existing checkout now uses Claude’s `checkoutWarnings`: per-item loss after discount, separate unknown-cost acknowledgement, edit or explicit “Sell anyway,” insufficient-cash blocking, and duplicate-click protection. Async rejection keeps the cart. The injected Postgres path sends one cart discount and stable retry UUIDs, displays queued receipts as provisional, and offers confirmed online stock correction before overselling. It does not present client-computed profit as an authoritative receipt result.
- **X3 (partial):** Expense forms await acceptance/queueing, retain input on rejection, validate cents/whole riel, and localize errors. The repository path supports withdrawals labelled as excluded from profit, immutable expense void with confirmation, and failed-draft recovery. Existing local expense editing remains available on the original path.
- Khmer/English copy added for these flows; native merchant review is still required. Shared form controls have unique labels/error associations; confirmation dialogs have accessible names, keyboard focus handling, and disabled controls while saving. No new dependencies or backend changes.

### Claude dependencies / contract gaps (resolved in v1.2; see QA_REPORT §1, items 4–6 and 3)

1. **Verified shop bootstrap:** expose a typed wrapper returning the actual shop profile, including `base_currency`, `default_exchange_rate`, language/type, owner role, digest settings, and server business date. `get_onboarding_progress` lacks the rate; frontend must not assume 4,000 for a returning shop.
2. **Session handoff:** expose the verified Telegram session/token refresh provider in memory for `configureDb`. The onboarding client currently keeps its token private. Do not persist tokens in browser business storage or introduce a second account/store.
3. **Sales reads:** add a typed, shop-scoped paginated sales-with-lines/detail wrapper, including discount allocations, cost snapshots, status/refund fields, currency/rate, and business dates. Existing write responses return a sale row without lines; `listSales`/detail are absent from §4.7. This blocks history restoration, authoritative receipts/void integration, and X1 completion. Please agree any wrapper additions before updating the frozen contract.
4. **C4/C5:** read wrappers for the frozen profit/action/home contracts and digest integration remain pending. The injected repository router explicitly withholds legacy profit/history/report views; it does not substitute sample totals. X4–X7 remain unimplemented.

### Remaining and validation

- Wire `connectRepository` behind `VITE_ONBOARDING=on` after the bootstrap/session/sales contracts are supplied; remove the onboarding-to-legacy handoff on that path. Verify returning owners, identity changes, offline reopen, and refreshed sales snapshots. Until then X1–X3 are integration work in progress.
- Then implement X4–X7 in approved phase order. Finish X8 against local Supabase and a real Android Telegram WebView before pilot readiness; no live Telegram sends were made here.
- Browser tests use only `e2e/fixtures/repository.html` plus the in-memory HTTP adapter in `e2e/mock.ts`. The fixture is not linked from or included in the production build; it is not a demo mode. No production mock data was added.
- Validation: `npm run test:all` passed using disposable local Postgres (no external database URL). Final `npm run test:ts`: **130/130**; **11** new repository/presentation tests. `npm run build` and `git diff --check` passed. Vite still warns about the main bundle exceeding 500 kB.
- Browser validation: **19/19** mock-backed checks (onboarding, repository checkout/expense/recovery, local POS); separate `VITE_ONBOARDING=off` cash/KHQR run **2/2**. After the final expense-date fix, the three affected browser checks passed again. Reviewed the settled checkout screenshot: loss evidence and edit action precede payment controls, with an explicit fixed “Sell anyway” button. Small-screen Khmer/USD checks passed at 360×740. Actual Supabase browser integration, physical Android/Telegram verification, dark-theme review, and native Khmer copy review are still pending; X8 is not complete.
- Fixed during validation: failed-save cart loss, retry duplication, stale stock previews, raw USD cents in rejected-draft descriptions, and blank default dates in expense history. No known failing automated checks. No production data changed; no commit, push, or deployment.

## Final acceptance handoff — 2026-12-12

- **Decision:** NO-GO for inviting 3–5 shops. [PILOT_READINESS.md](PILOT_READINESS.md) supersedes earlier readiness statements; X1–X8 are not complete.
- **Verified:** actual SQL financial/isolation tests; existing mobile onboarding/POS/queue regression paths; a new real-SQL loss → evidence → explicit future price change → next sale → reviewed owner-digest payload journey. Payload formatting works in Khmer/English with no delivery transport. This does not establish a whole-product UI pass.
- **New blockers for Claude:** two unfinished digest claims both succeed; failed scheduled sends are ineligible next hour; timestamp-only sales paging skips tied rows. Reproduce with `python3 e2e/pilot-backend-acceptance.py`: **10 pass, 3 fail**, intentional exit 1. A fake transport error also exposes its invented bot-token URL in the response and `digest_mark` payload: `node --test e2e/pilot-digest-security-acceptance.ts` fails. No actual credential was used. Backend files were not edited.
- **Frontend blocker:** normal-entry browser acceptance reproduces legacy login despite a completed Postgres shop. The test is annotated as a known expected failure, not accepted behavior; remove that annotation once X1 is completed. Home, Products, Reports, approvals and Telegram settings/routing still need the approved integration work.
- **Minor fixes:** `bad_range` now has corrective Khmer/English text plus a regression test; legacy Telegram status transport is intercepted in onboarding tests to prevent access to a running local bot server.
- **Results:** SQL **409/409**; final TS **135/135**; server **25/25**; browser **21 passed + 1 known acceptance failure**; separate flag-off browser **2/2**; build/admin typecheck passed. Physical Android, real Supabase/browser integration, copy review and backup/restore remain release gates. No production data or live notifications; no commit, push or deployment. Await founder approval.
