# Kamrai MVP Audit

Audited 2026-12-12 on `main` (clean). Scope: source only; `node_modules/`, `dist/`, `data/`, `tmp/`, `output/` ignored. No application code changed.
Tests run: `npm test` 25/25 and `npm run test:ts` 107/107 pass. `npm run test:sql` (needs Postgres) and `test:e2e` were not run.

## 1. Key finding: two parallel backends

The repo holds two data architectures that are only loosely joined. Every roadmap decision depends on which one wins.

| | **A. Local-first pilot (live path)** | **B. Supabase backend (newer, partly wired)** |
|---|---|---|
| Source of truth | Whole `ShopState` JSON blob in browser `localStorage` (`src/context/AppContext.tsx`), mirrored to SQLite as one JSON row per owner (`server/store.mjs`, table `shop_states`) | Normalised Postgres: `items`, `sales`, `sale_items`, `stock_movements`, `cash_closings` (`supabase/migrations/*`) |
| Money | USD floats, `roundCents` | Integer minor units, per-sale currency and exchange rate |
| Auth | Telegram `initData` HMAC, then a bearer credential (`server/miniapp-auth.mjs`, `server/index.mjs`) | Telegram `initData`, then a JWT (`supabase/functions/telegram-auth`), RLS |
| Used by | All POS, product, expense and report screens | Onboarding (`src/onboarding/`), the voice bot (`src/voice/`), the admin dashboard (`admin/`), the nightly report (`supabase/functions/nightly-report`) |

The sales entered in the Mini App (A) never reach the tables the voice bot, onboarding and nightly report read (B). `src/lib/db.ts` (typed Supabase client plus Dexie offline queue) is not called by any POS screen. B's `create_sale` is idempotent and keeps cost snapshots, but nothing in the POS UI uses it.

## 2. Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind 4, Phosphor icons. Custom `ScreenId` navigation with no router (`src/App.tsx`). Khmer/English strings in `src/i18n/translations.ts`.
- **Server (A):** Node 24 `node:http`, built-in SQLite, PDFKit with Noto Sans Khmer, grammY-free hand-rolled Telegram long polling (`server/*.mjs`). Deployed through `Dockerfile` and `railway.json` with `numReplicas: 1`.
- **Backend (B):** Supabase Postgres with 10 migrations, RLS, security-definer SQL functions, 2 Edge Functions, `pg_cron`.
- **Voice:** grammY bot, ElevenLabs/Whisper STT, rule-based Khmer parser (`src/voice/`).
- **Admin:** separate Vite app (`admin/`).
- **Tests:** node:test for server, SQL, Edge Functions and `src/**`; Playwright e2e for onboarding.

## 3. Feature status

| Area | Status | Where |
|---|---|---|
| POS (cart, quick sale, discount, cash/KHQR, change) | Implemented | `src/screens/SalesScreens.tsx`, `AppContext.tsx` (`completeSale`) |
| Sales history, transaction detail, void | Implemented (local) | `SalesScreens.tsx` |
| Products, categories, templates, photos | Implemented | `ProductScreens.tsx`, `src/data/seedData.ts` |
| Inventory | Minimal in A: optional stock count, deducted on sale and clamped at 0. B: ledger, thresholds, `low_stock_items()` | `AppContext.tsx:332`, `migrations/…0001`, `…0004` |
| Expenses | 5 fixed categories, flat amounts | `ExpenseScreens.tsx` |
| Profit | Gross and net, per sale, per product, margin %, missing-cost warning | `src/utils/calculations.ts`, `ReportScreens.tsx` |
| Telegram alerts | Daily or weekly report (text or PDF) plus invoice PDF. Scheduled push only | `server/telegram.mjs`, `server/report.mjs`, `supabase/functions/nightly-report` |
| Cash drawer closing | B only: `expected_cash()`, `close_day()`. No UI | `migrations/…0004` |
| Voice sale entry | Implemented but experimental and per-shop flagged | `src/voice/*`, `src/hooks/useVoicePrefill.ts` |
| Onboarding, consent, staff invites | Implemented behind `VITE_ONBOARDING=on` | `src/onboarding/`, `migrations/…0010` |
| PDF invoices and reports | Implemented | `server/pdf.mjs`, `src/utils/documents.ts` |
| Refund | B only (`refund_sale`). Not in the UI | `migrations/…0003` |
| **Missing** | Purchases and restock cost, supplier and COGS history, customers and credit (ជំពាក់), partial payments, partial refunds, price and cost change history, forecasting, scenario simulation, proactive loss alerts, roles in the A UI, multi-shop | n/a |

## 4. Profit logic

- `computeFinancialSummary` in `src/utils/calculations.ts` is the single source for the UI and the server reports (`server/report.mjs` imports it). It spreads the discount across lines proportionally and excludes voided sales. Lines with a null `unitCost` are kept out of gross profit and counted in `unknownCostRevenue`. That is honest, but it makes gross profit partial and it is the main hidden source of "fake profit".
- Costs are snapshotted into `CartItem.unitCost` at sale time. That is the right basis for margin history.
- **Gaps:**
  - Net profit subtracts all expenses in range. There is no allocation, no fixed vs variable split, no break-even, no inventory-value or shrinkage.
  - Stock is clamped at 0, so overselling is invisible.
  - Expense categories are fixed, with no recurring costs and no labour.
  - Profit is computed in USD floats, while B uses integer minor units. Two implementations exist (`calculations.ts` vs `daily_summary()` and `_shared/report.ts`) and can drift.
  - The cart `unitPrice` can be overridden, but there is no below-cost sale warning.
  - Money display for KHR rounds to 100 ៛ (`formatMoney`).

## 5. Reusable assets

- **Calculations:** `computeSaleProfit`, `computeProductStats`, `computeFinancialSummary`. These are pure and tested (`server/report.test.mjs`). They are the base for a loss-detection engine and a simulator.
- **Cost snapshots on sale lines** (A and B). Needed for any what-if replay.
- **Report and document pipeline:** `src/utils/documents.ts`, `server/pdf.mjs`. Reusable for alert digests and decision summaries.
- **Telegram plumbing:** the scheduler (`tick`), delivery de-dupe (`deliveries` table) and send retry in `server/telegram.mjs`. Per-chat rate handling exists.
- **Auth:** `validateTelegramInitData` (correct HMAC, replay window, duplicate-key check) and the staff-invite and consent RPCs.
- **B data model:** `stock_movements` trigger ledger, immutable sales, idempotent `create_sale`, `expected_cash`, and the `shop_members`-based RLS pattern.
- **Offline queue:** `src/lib/db.ts` (Dexie) with a UUID-idempotent retry design.
- **i18n and Khmer fonts:** `src/i18n`, `public/assets/fonts`. Khmer numerals and wording are already handled.

## 6. Technical debt and risks

**Architecture**
1. Split brain between A and B (section 1). Fix this first. Without it, any new feature is built twice or built on the wrong store.
2. A stores the whole shop as one JSON blob with a whole-state `PUT` guarded by a revision. Concurrent staff devices will hit 409 conflicts, with a "load cloud or download local" choice. There is no merge. The 8 MB request cap includes base64 product photos (`server/shop-state.mjs` allows ~700 KB per photo), so shops with many products will approach the limit.
3. Sale IDs in A are `KM-<time>-<rand>`, not UUIDs. They are unsuitable for the B idempotency path without mapping.
4. `numReplicas: 1` plus SQLite plus long polling. Fine for a pilot, with no horizontal scale. Backups and persistence depend on the `/data` volume.
5. `AppContext.tsx` is a large state container. `SalesScreens.tsx` is 1,148 lines. Business rules (stock deduction, void) live in the React context, not in a testable domain layer.

**Security**
6. The A server trusts the client to compute everything. Cost, price, totals and stock are client-sent, and `validateShopState` checks shape and range but not arithmetic (for example `total` vs `subtotal - discount`). A tampered or buggy client can write any profit. Fine for a single owner, not for staff or trust boundaries.
7. Rate limit is per `remoteAddress` and in memory. Behind Railway's proxy this will be the proxy address, so it limits globally. The CORS and origin allow-list is fine, but it depends on the `Host` header.
8. `/api/telegram/register` is unauthenticated and creates shop rows without limit (bounded only by the shared rate limit).
9. The invite code is a single shared secret (`PILOT_INVITE_CODE`). Entry is rate-limited only by the shared limiter.
10. B: the join code on `shops.join_code` never expires and has no rotation (noted in `CHANGES.md`). The newer staff-invite flow supersedes it, but the old path is still in `join_shop()`.
11. B: any shop member can void or refund. Staff can see cost and profit. There is no owner-only gating on margins.
12. Admin RPCs correctly use `assert_admin()` and an audit table. `admin/` is a separate deployment, so confirm that its origin and keys are not shared with the Mini App.
13. Voice: only transcript text is stored and the audio buffer is wiped (good). The voice bot needs the service-role key and JWT secret in env, so scope that process tightly.
14. `README.md` (and the repo root) still describe the older, localhost-only prototype. `CHANGES.md` says the original `kamrai_schema.sql` never existed, so B's schema has no external source of truth.

**Quality**
15. Tests are strong on SQL and server logic. UI and the profit screens have no component tests, and e2e covers onboarding only.
16. `src/lib/database.types.ts` is generated. `types:gen` needs a live `DATABASE_URL`, so it can drift from the migrations.
17. Profit reports run on the last synced snapshot. If the browser has not synced, the Telegram report is stale (a warning is shown, which is good).
18. Dates: A uses the device's local time (`toLocalDateKey`) for "today", while the server and B use Asia/Phnom_Penh. A device with a wrong timezone or clock can put a sale on the wrong day.

## 7. Opportunities for the profit-first direction

Ordered by value over effort. All extend what exists.

1. **Decide the system of record (prerequisite).** Recommendation: B (Postgres) for sales, items, stock and cost, because it is already immutable, idempotent and tested. Move the POS `completeSale`/void/product writes to `create_sale`, `void_sale` and `items` via `src/lib/db.ts`, keep the Dexie offline queue, and retire the JSON-blob sync (`useShopSync`, `server/store.mjs` `shop_states`). Keep A's PDF and Telegram services, re-pointed to B reads.
2. **Pure profit-engine module.** Extract the calculations from `calculations.ts` into a UI-free, integer-minor-unit module shared by the client, the Edge Functions and tests. Add per-line margin, contribution margin, break-even, and a cost-completeness score. Remove the duplicate formulas in `_shared/report.ts`.
3. **Loss detection (rules over existing data, no new tables).**
   - Sold below cost, or margin below a threshold (`unitPrice` vs `unitCost`).
   - Missing cost on frequently sold items. Today this is only a warning count (`missingCostSaleCount`).
   - Discount leakage (`sale.discount` ratio by day, by staff).
   - Voids and refunds by user and by hour.
   - Cash drawer gap (`cash_closings.diff_*`), which needs a UI on top of `close_day`.
   - Negative or zero stock with continued sales (needs the stock clamp removed).
   - Expense spike vs the trailing average.
4. **Telegram alerts as the delivery channel.** Extend the nightly job and `nightly_report_payload` with an "alerts" array, and add a real-time push for severe events (below-cost sale, large void). Reuse `deliveries` de-dupe or a new `alerts_sent` table. One message per issue with a single suggested action and a deep link into the Mini App.
5. **Decision simulator.** A pure function over the last N days of `sale_items` (price change, cost change, discount cap, drop a product, rent change) that returns projected profit delta. This needs only the data in section 5, plus price elasticity as an explicit user-set assumption. Do not infer elasticity from a small shop's data.
6. **Corrective actions.** One-tap fixes from an alert: set the missing cost, apply a suggested price, set a reorder threshold (`items.low_stock_threshold` exists), or mark an expense recurring. These write through the existing RPCs.
7. **Cost data capture.** A purchase or restock entry (qty and unit cost, with a `stock_movements` reason) gives true COGS, weighted-average cost and shrinkage. This is the biggest missing input for credible profit.
8. **Credit and customer balances.** Common in Cambodian MSMEs and a major hidden loss. It needs a new `customers` / `credit_entries` model. Defer until the profit core is stable.
9. **Role-based visibility.** Hide cost and margin from `staff` (RLS views or column privileges on `items.cost_minor`) before staff accounts are widely used.

## 8. Suggested next steps

1. Write a one-page decision record choosing B as the system of record, then a migration plan (data import from `shop_states` JSON into B for pilot shops).
2. Build the profit engine (item 2) and the loss-rule evaluator (item 3) with tests first. They are independent of the storage decision.
3. Add the alerts payload to the nightly report, then the Mini App "Money leaks" screen.
4. Replace `README.md`'s outdated "no accounts, localhost" sections once the architecture is settled.
