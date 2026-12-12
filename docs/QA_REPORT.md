# Kamrai QA Report: Backend Fixes and Final Technical Review

**Date:** 2026-12-12. **Scope:** a pilot with 3–5 Cambodian retailers. **Contract:** [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) v1.2.
**Note:** no earlier `QA_REPORT.md` existed. The QA input used here is Codex's handoff in [TASKS.md](TASKS.md) (commit `d71caaa`), plus this review.

## 1. Findings and resolution

| # | Pri | Finding | Resolution |
|---|---|---|---|
| 1 | P0 | **The Telegram report overstated profit.** `nightly_report_payload` used `daily_summary`, which counts unknown cost as 0 (see 0011). | Replaced by `digest_due`, built on `profit_summary`. A report with any unknown cost prints "Profit incomplete" and no profit figure. Gross profit and estimated profit are labelled separately, with an "estimate, not cash" note. |
| 2 | P0 | **Staff received the cost and profit report.** All shop members were recipients. | Owners only. |
| 3 | P0 | **No profit or action reads (C4).** The Postgres path had no authoritative Home or Reports figures. | Added `profit_summary`, `product_profit`, `profit_actions` (5 rules, ranked, dismissible except `missing_cost`) and `home_overview`, with `db.ts` wrappers. |
| 4 | P0 | **Codex gap 1: no shop bootstrap.** The real exchange rate was unavailable. | `shop_bootstrap()` / `getShopBootstrap()` returns the shop profile, rate, role, digest settings and the server business date. |
| 5 | P0 | **Codex gap 2: the session token was private.** | `createClient(...).accessToken()` provides the token in memory and refreshes it from `initData`. It is never persisted. |
| 6 | P0 | **Codex gap 3: no sales history read.** | `list_sales()` / `listSales()` returns sales with lines, discounts, cost snapshots and refund fields, newest first, with keyset paging. |
| 7 | P1 | **The chosen report hour was ignored** (the report always went at 21:00). | Hourly cron. `digest_due` matches each shop's Phnom Penh `report_hour`, skips muted shops, and skips shops inactive for 7 days. |
| 8 | P1 | **Concurrent or retried runs could duplicate or drop reports.** | An atomic `digest_claim`: at most one send per shop per day, up to 3 attempts, recorded by `digest_mark`. A manual `{date}` re-send is still possible. |
| 9 | P1 | **A custom-line sale with no cost made profit permanently incomplete** (there was no way to repair it). | `set_sale_line_cost` (owner only; fills unknown costs only), plus a `set_line_cost` action. |
| 10 | P1 | **`getDailySummary` exposed the 0-cost figure.** | Removed from `db.ts`. The SQL function stays, unused (P2: drop it later). |
| 11 | P2 | The onboarding practice sale hard-codes rate 4000 (`src/onboarding/api.ts`). | Deferred. The practice sale is voided at onboarding completion and never counted. |

**Files modified:**
- `supabase/migrations/20260101000012_profit_reads.sql` (new)
- `supabase/tests/12_profit_reads.test.sql` (new), `supabase/tests/07_refund_accounts.test.sql`
- `supabase/functions/_shared/report.ts`, `supabase/functions/nightly-report/handler.ts`, `nightly-report.test.ts`
- `src/lib/db.ts`, `src/lib/database.types.ts`
- `src/onboarding/api.ts`, `api.test.ts`
- `docs/IMPLEMENTATION_PLAN.md`, `docs/TASKS.md`

## 2. Final technical review

| Area | Status |
|---|---|
| POS and transactions | ✅ Idempotent `create_sale`; server-computed totals; exact discount split; void (same day) and full refund; sales and sale lines immutable. |
| Products and inventory | ✅ Stock ledger sums to stock; cost and stock change only through logged functions; oversold stock is flagged, not hidden. |
| Revenue, cost, expenses, profit | ✅ Golden vectors G1–G11 pass in **both** SQL and `profit.ts`. Unknown cost is null and makes profit incomplete. Withdrawals and voided expenses are excluded. |
| Historical accuracy | ✅ Cost snapshots per line. A cost edit affects only future sales. A backfill fills unknown costs only, audited in `item_cost_log`. |
| Profit Guardian | ✅ Checkout warning (client, offline) plus server actions: missing cost, price below cost, loss sales, negative stock, unreviewed day. Every action carries its evidence line ids. |
| Business Time Machine / simulation | ⏸ **Not built** (deferred in the approved plan). No code path can write from a simulation. |
| Merchant-approved actions | ✅ Every fix is an explicit owner or member function call. Nothing changes prices or costs automatically. |
| Frontend/backend compatibility | ⚠️ The wrappers exist and match the contract, but **Codex has not wired the Postgres path into the app entry yet** (X1); Home, Reports and Telegram settings (X4–X7) are pending. |
| Telegram Mini App auth | ✅ `initData` HMAC verified by `telegram-auth` (tests pass); JWT in memory; RLS on every table. |
| Telegram digest | ✅ Unit-tested with a fake Telegram. No live sends were made. ⚠️ Not yet deployed or scheduled on a real Supabase project. |
| USD / KHR | ✅ Integer minor units; per-currency rows that are never mixed; rate saved per sale. ⚠️ USD costs are whole cents (Q4). |
| Merchant isolation | ✅ Every new read and write is tested against another shop, staff and anon; internal and digest functions are service-role only. |
| Integrity and errors | ✅ Stable error keys (§4.6); no deletes on financial tables; range caps (400 days, 200 rows). |

## 3. Test results (2026-12-12, local disposable Postgres 15)

| Suite | Result |
|---|---|
| SQL (`npm run test:sql`) | **409/409**, 52 new in `12_profit_reads` |
| TS (`npm run test:ts`) | **134/134** (digest formatter and handler rewritten; `accessToken` test) |
| Server (`npm test`) | **25/25** |
| E2E (Playwright, mock-backed) | **19/19**; legacy POS config **2/2** |
| `npm run build`, admin typecheck, `git diff --check` | Pass (Vite warns that the bundle is over 500 kB) |

The e2e suites use Codex's in-memory fixture only (`e2e/fixtures`, not in the production build). No production mock data exists. No real Supabase project, Telegram call or production data was touched.

## 4. Remaining known limitations

- Partial refunds, restock reversal, staff roles and cost privacy in the app, and multi-shop are out of P0. USD costs below one cent can't be stored.
- `database.types.ts` was edited by hand; regenerate it with `npm run types:gen` against a migrated database.
- A Telegram timeout after delivery can duplicate a digest (there is no idempotency key on Telegram's side). This is disclosed in the plan.
- The local Node server and SQLite path (legacy) still runs for the flag-off build. Run only one bot `getUpdates` consumer per token. The digest uses `sendMessage` only.
- The Khmer copy (digest and warnings) is developer-written and needs native review (Q5).

## 5. Outstanding frontend dependencies (Codex)

1. **X1 cutover:** with `VITE_ONBOARDING=on`, call `getShopBootstrap()` after onboarding, configure `connectRepository` with `exchangeRate = default_exchange_rate` and `accessToken = client.accessToken`, and remove the onboarding-to-legacy handoff.
2. **History:** restore sales from `listSales` (keyset paging); use line `discount_minor` and `unit_cost_minor` for receipts; never recompute stored totals.
3. **X4 Home** from `getHomeOverview`; **X5** cost, restock and backfill (`backfillSaleCosts` for `set_cost`, `setSaleLineCost` for `set_line_cost`, passing the action `evidence` after owner confirmation); **X6 Reports** from `getProfitSummary` and `getProductProfit`; **X7** `?go=home|review|actions|item:<uuid>` routing and digest mute and hour.
4. Show "Profit incomplete" whenever `profit_complete = false`, and label gross profit and estimated profit separately.
5. Error key `bad_range` needs copy.

## 6. Remaining pilot blockers

| Blocker | Owner |
|---|---|
| Postgres path wired into the app entry, plus X4–X7 | Codex |
| Apply migrations 0011–0012 to the pilot Supabase project; deploy `telegram-auth` and `nightly-report`; set the Vault secrets and `PUBLIC_APP_URL`; confirm the hourly cron | Founder or ops, with Claude support (needs approval) |
| End-to-end run against a real Supabase project, plus one physical Android Telegram WebView check (X8) | Codex and founder |
| Backup and restore rehearsal on a copy (C6) | Claude, after the project exists |
| Native Khmer review of the warnings and the digest | Founder (Q5) |

## 7. Readiness recommendation

**The backend is technically ready for a 3–5 shop pilot. The full product is not ready yet.** The financial core, the isolation and the Telegram digest are implemented, and the automated tests cover them. Nothing found prints or stores a fabricated profit figure. Start the pilot only after the four blockers in section 6 are cleared, most importantly Codex's Postgres cutover and one real end-to-end run on the pilot Supabase project.
