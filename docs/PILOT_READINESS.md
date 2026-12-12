# Kamrai pilot readiness

**NO-GO — updated 2026-12-13.** *(B6 update: founder staging live at @KamraiiBot from `97bd0ac`; B6-hosted backend checks 33/33 and B6-restore rehearsal pass. Remaining: B1-PDF/customization UI wiring (Codex), founder phone test, B6-device/copy.)* B1-PDF and B1-customization backend fixes are complete locally on top of `7a45709`, contract v1.4, and ready for Codex integration. Connected screens still need the integrations below; this is not whole-product acceptance. B2–B5 were not revisited and B6 remains unchanged. Acceptance standards are unchanged.

Scope: affected checks only, following [the approved plan](IMPLEMENTATION_PLAN.md) and [MVP scope](MVP_PLAN.md). No production data, live notifications, commits, pushes or deployments were used.

## Verified fixes

| Previous issue | Current evidence |
|---|---|
| B1: returning owner entered the legacy store | Normal `/` now shares the verified onboarding session, loads `shop_bootstrap`, uses the owner/shop-scoped repository and never calls legacy login/snapshot sync. The old expected-failure annotation is removed; entry genuinely passes. Bootstrap failure/retry and staff rejection pass. **B1 remains partial** for retained functionality below. |
| B2: overlapping digest claims | Actual SQL rejects overlapping/forced claims during the lease; expiry recovery and lease release pass. |
| B3: failed digest never retried next hour | Actual SQL accepts the next-hour retry; delivered/muted shops and attempts beyond three are excluded. |
| B4: tied timestamps lost sales | Actual SQL returns all five rows exactly once over three pages. Frontend passes both cursor fields; browser history retains all 51 tied rows. |
| B5: token URL leaked through transport errors | Real handler with invented token/fake transport passes redaction; no credential URL is returned or persisted. |

Frontend fixes cover authoritative Home/reports, unknown-cost status, evidenced Guardian fixes, explicit record-change confirmations, cost/backfill/restock, server-dated daily review, digest settings and whitelisted deep links. Onboarding collects optional cost/opening stock. Reopened receipts use stored totals, discounts and costs; confirmed voids refresh profit. Pending writes suppress confident profit/review; existing checkout and expense recovery remain operational. Financial formulas remain in Claude's SQL/shared helpers.

The normal-entry browser journey passes: **sell at 2,500៛ against 3,000៛ cost → see the loss/cause → explicitly approve 3,500៛ price → next sale uses it while history stays unchanged → reconcile daily profit → confirm review → save digest preferences without sending**. Actual SQL independently passes the same financial journey and formats its owner insight in Khmer/English. Unknown-cost backfill and the 3,500៛ weighted-average restock preview also pass.

## B1 backend results — 2026-12-13

Migration **0014** persists receipt appearance in `shops.invoice_template` and bounded product metadata/photo/category columns in `items`. Owner-only settings/metadata RPCs reject foreign owners and staff; RLS blocks cross-shop photo reads. Fresh reads preserve saved values. This proves backend persistence, not application-close/reopen acceptance, which remains frontend work.

The Node PDF gateway now forwards the current user JWT and public anon key to `owner_document`; Supabase verifies the JWT and SQL asserts ownership of the requested shop. PDFs use stored totals, allocated line discounts, historical cost snapshots and existing SQL profit summaries. Unknown costs suppress gross/estimated profit; known contribution stays separate. Currency amounts use their stored units, including saved cash tender/change currencies. Existing PDF layout/fonts/renderer are reused. No legacy session or dual write is created for Postgres owners.

| Targeted command | Result |
|---|---|
| `node e2e/pilot-document-auth-acceptance.mjs` | **Pass, exit 0:** 43 actual SQL checks; invoice/daily PDF **200/200**; seven missing/forged/expired/role/foreign-owner/shop/snapshot-injection requests rejected; no legacy records created |
| `node --test server/postgres-documents.test.mjs server/documents.test.mjs server/miniapp.test.mjs src/lib/db.test.ts` | **32/32**: new document/config/security models, existing PDF/session regressions, customization wrappers and sale/expense queue regressions; also uses the 43 SQL checks |
| `npm run build`; `git diff --check` | Pass; existing bundle warning remains |

SQL runs actual migrations in a disposable local cluster with no external database URL. The HTTP acceptance uses those actual SQL document payloads, the real Node route and PDF renderer, with isolated PostgREST transport/signature simulation. It does **not** establish real hosted Supabase verification; B6 is unchanged. Only B1 tests and essential affected regressions ran. No live notifications, production data changes, commits, pushes or deployments.

Contracts, request/response structures, constraints, paths and frontend acceptance criteria: [IMPLEMENTATION_PLAN §4.8](IMPLEMENTATION_PLAN.md#48-b1-documents-and-retained-customization-v14-frontend-handoff). No unresolved B1 backend defect is known from these checks. Backend completion does not close the frontend gates below.

## Previous frontend/backend validation — 2026-12-12

| Affected check | Actual result |
|---|---|
| Disposable Postgres: original acceptance probe | **13/13**, plus actual payload formatting; exit 0 |
| Disposable Postgres: migration 0013 tests only | **19/19**; exit 0 |
| Digest transport security probe | **1/1** |
| Flag-on browser acceptance/regressions | **30 distinct scenarios passed** across focused runs: onboarding, checkout/expense queue, entry and connected journey. Later copy/layout reruns also passed. |
| Flag-off cash/KHQR regression | **2/2** |
| Targeted repository/history/routing/onboarding/localization unit tests | **29/29** |
| Production build / whitespace check | Passed; existing main-bundle warning (~598 kB minified) remains |
| Previous PDF boundary | Failed 2/2 on 2026-12-12; superseded by the successful B1 backend checks above |

Browser tests run actual frontend/client logic with isolated contract transport; they do **not** establish hosted Supabase/Telegram integration. SQL checks run actual migrations in disposable local Postgres. No full audit suites were repeated. A settled 360×740 Khmer Home screenshot was inspected; no horizontal overflow was found. Physical-device and native-copy acceptance are still open.

Reproduce with `python3 e2e/pilot-backend-acceptance.py`, `node --test e2e/pilot-digest-security-acceptance.ts`, and the affected Playwright files `connected-journey`, `frontend-phase1`, `onboarding`, `pilot-acceptance` (plus `e2e/legacy.config.ts`). The PDF command now uses the v1.4 owner route and passes as described above.

## Exact unresolved pilot gates

| Gate / responsible agent | Minimum action required |
|---|---|
| **B1-PDF frontend — Codex (X6); backend ready** | Wire `services/documents.ts` and connected receipt/report controls to §4.8 using the current in-memory token and IDs/date only. Handle PDF Blob/native download, loading/auth/error and pending-write states. Verify downloads and authoritative values through the actual merchant UI; remove unavailable text only after passing. No client financial snapshot calculations. |
| **B1-customization frontend — Codex; backend ready** | Load/map saved settings and product metadata on bootstrap; connect existing shop/receipt/product editors to `getShopCustomization`, `updateShopCustomization`, `setItemMetadata`/creation fields. Verify confirmed saves, failures, close/reopen, nullable photo clearing, false flags and cross-owner rejection. Preserve existing cost/stock APIs. |
| **B6-hosted — ✅ backend verified on staging 2026-12-13 (33/33, see STAGING.md); real Telegram client/UI pending founder** | Provide an approved staging environment and fresh test owners; verify real Telegram auth, cross-shop rejection, save/reopen, price/cost/profit parity, queue replay, document access and deep links. Keep live sends disabled; validate scheduling/mute through isolated transport. |
| **B6-restore — ✅ rehearsed 2026-12-13: 36/36 reconciliation lines identical (STAGING.md)** | Rehearse backup/restore on a staging copy and reconcile counts, currency totals and profit summaries. Record the result. |
| **B6-device/copy — Codex + founder/native Khmer reviewer** | Record physical Android Telegram checks for viewport/safe areas, keyboard, back navigation, dark appearance and offline/reconnect; obtain native approval of financial warnings, confirmations and digest copy. |

## Deployment requirements and limits

After these gates pass and founder approval: apply migrations **through 0014**, deploy `telegram-auth`/`nightly-report`, configure HTTPS app URL, public Supabase settings, server-only JWT/bot/service credentials and Vault values; verify **hourly `0 * * * *`** cron and one bot-update consumer. B1 PDF Node configuration additionally needs server `SUPABASE_URL` + public `SUPABASE_ANON_KEY`; never use the service key for user document requests. Deployment was not performed.

Pilot scope remains fresh shops, owner-only, single device, KHR-first; USD cents stay separate. Cold launch needs a connection; sales/expenses can queue after the shop loads. Full voids are supported; partial returns, credit, restock reversal, staff privacy, multi-shop, simulations, Stars and themes remain deferred. Bundle reduction is a non-blocking follow-up pending device measurements. No temporary production mocks were introduced.

**Stop for founder approval. Do not invite retailers or deploy this candidate yet.**
