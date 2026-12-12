# Kamrai P0 Task Tracker

Source of truth for scope and contracts: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) (contract **v1.1**). Updated 2026-12-12.

## API readiness for Codex

| Area | Status | Use |
|---|---|---|
| Write contract (§4.2): sales with discount, expenses, restock, cost, stock, backfill, review, dismiss, digest mute | **Ready.** Implemented and tested | `src/lib/db.ts` wrappers (§4.7) |
| Checkout and restock preview maths | **Ready** | `src/lib/profit.ts`: `checkoutWarnings`, `weightedAverageCost`, `allocateDiscount` |
| Onboarding items with cost and opening stock | **Ready** | `createClient().saveItems(..., { costMinor?, stockQty? })` |
| Read contract (§4.3): `profit_summary`, `product_profit`, `profit_actions`, `home_overview` | **Contract frozen; backend in C4.** Codex can build against the mock | Shapes in §4.3; mock values from `summarize()` in `profit.ts` |
| Telegram digest and `?go=` deep links (§4.5) | Contract frozen; backend in C5 | Allowed `go` targets in §4.5 |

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

## In progress

- None.

## Remaining (in order)

1. **C4:** `profit_summary`, `product_profit`, `profit_actions`, `home_overview` in migration `…0012`; move `nightly_report_payload` off `daily_summary`; SQL tests for G2, G9, G10 and G11, plus a parity check against `profit.ts`.
2. **C5:** hourly cron, `digest_due`/`claim`/`mark_sent`, the `nightly-report` rewrite (owners only, a `web_app` button, the incomplete-day wording) and function tests. No live Telegram sends.
3. **C6:** security pass, backup/restore rehearsal on a copy, README and `.env.example` updates.
4. **Codex X1–X8** (see the plan).

## Changes needing Codex coordination

- `src/lib/db.ts`: use `createItem`/`updateItem` (`upsertItem` was removed and was unused). A product edit that changes cost must call `setItemCost`; a stock edit must call `adjustStock`. Direct table updates of `cost_minor` or `stock_qty` now fail with "permission denied".
- A custom-line cost left empty means **unknown**: send no `unitCostMinor`; never send 0 for "not entered".
- `create_sale` now takes the cart-level discount as `discountMinor`. Do not pre-split it or lower unit prices for a discount.
- An expense date defaults to Phnom Penh today; future dates are rejected with `future_date`.
- `onboarding/api.ts` is shared: Claude changed only the `saveItems` payload. Codex owns the onboarding screens that collect cost and stock.
- Error keys (§4.6) need Khmer and English strings (Codex).

## Blockers and open questions

- Q1–Q5 (plan §8) are unanswered. The defaults used: Q1 no legacy migration; **Q2 existing 0 costs treated as unknown (applied in 0011)**; Q3 an owner-only digest; Q4 a KHR-first pilot (USD costs are whole cents); Q5 Khmer copy review still needs an owner.
- `database.types.ts` should be regenerated with `npm run types:gen` once a database with migrations 0011+ is available.
