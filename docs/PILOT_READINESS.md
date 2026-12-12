# Kamrai pilot readiness

**NO-GO — 2026-12-12.** Reviewed `eea0986` plus the uncommitted frontend fixes against contract v1.3. The original backend failures are resolved and the normal-entry core merchant journey now passes locally. Required PDF/customization integration and release evidence remain incomplete. Acceptance standards are unchanged.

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

## Results from this recheck

| Affected check | Actual result |
|---|---|
| Disposable Postgres: original acceptance probe | **13/13**, plus actual payload formatting; exit 0 |
| Disposable Postgres: migration 0013 tests only | **19/19**; exit 0 |
| Digest transport security probe | **1/1** |
| Flag-on browser acceptance/regressions | **30 distinct scenarios passed** across focused runs: onboarding, checkout/expense queue, entry and connected journey. Later copy/layout reruns also passed. |
| Flag-off cash/KHQR regression | **2/2** |
| Targeted repository/history/routing/onboarding/localization unit tests | **29/29** |
| Production build / whitespace check | Passed; existing main-bundle warning (~598 kB minified) remains |
| Hosted-mode invoice and daily PDF boundary | **0/2 accepted: both HTTP 401**, expected PDF 200; diagnostic exits 1 |

Browser tests run actual frontend/client logic with isolated contract transport; they do **not** establish hosted Supabase/Telegram integration. SQL checks run actual migrations in disposable local Postgres. No full audit suites were repeated. A settled 360×740 Khmer Home screenshot was inspected; no horizontal overflow was found. Physical-device and native-copy acceptance are still open.

Reproduce with `python3 e2e/pilot-backend-acceptance.py`, `node --test e2e/pilot-digest-security-acceptance.ts`, and the affected Playwright files `connected-journey`, `frontend-phase1`, `onboarding`, `pilot-acceptance` (plus `e2e/legacy.config.ts`). PDF blocker: `node e2e/pilot-document-auth-acceptance.mjs`. Its invented JWT demonstrates the unsupported session boundary, not successful live authentication.

## Exact unresolved pilot gates

| Gate / responsible agent | Minimum action required |
|---|---|
| **B1-PDF — Claude, then Codex (X6)** | Agree and implement authenticated Postgres document access, then wire receipt/report downloads and verify stored totals, allocated discounts, unknown-cost wording and cross-owner isolation. The current hosted server accepts legacy sessions only (`server/index.mjs:84–85`); both isolated Postgres-shaped requests return 401 before snapshot validation. It also builds financial PDFs with legacy calculations. The plan's “snapshot route needs no server change” assumption is false. Connected screens show this limitation explicitly. Do not bypass auth, dual-write or substitute client profit calculations. |
| **B1-customization — Claude, then Codex** | Supply an agreed owner-scoped persistence contract for the retained shop/receipt appearance and product metadata, then reuse the existing editors and verify reopen persistence/isolation. Shop identity is captured during onboarding, but connected settings do not retain the existing receipt editor/photos/categories. Current typed contracts lack these fields/writes. This retained MVP scope has not passed acceptance. |
| **B6-hosted — Founder/ops + Claude/Codex** | Provide an approved staging environment and fresh test owners; verify real Telegram auth, cross-shop rejection, save/reopen, price/cost/profit parity, queue replay, document access and deep links. Keep live sends disabled; validate scheduling/mute through isolated transport. |
| **B6-restore — Claude + founder/ops** | Rehearse backup/restore on a staging copy and reconcile counts, currency totals and profit summaries. Record the result. |
| **B6-device/copy — Codex + founder/native Khmer reviewer** | Record physical Android Telegram checks for viewport/safe areas, keyboard, back navigation, dark appearance and offline/reconnect; obtain native approval of financial warnings, confirmations and digest copy. |

## Deployment requirements and limits

After these gates pass and founder approval: apply migrations **through 0013**, deploy `telegram-auth`/`nightly-report`, configure HTTPS app URL, public Supabase settings, server-only JWT/bot/service credentials and Vault values; verify **hourly `0 * * * *`** cron and one bot-update consumer. Deployment was not performed.

Pilot scope remains fresh shops, owner-only, single device, KHR-first; USD cents stay separate. Cold launch needs a connection; sales/expenses can queue after the shop loads. Full voids are supported; partial returns, credit, restock reversal, staff privacy, multi-shop, simulations, Stars and themes remain deferred. Bundle reduction is a non-blocking follow-up pending device measurements. No temporary production mocks were introduced.

**Stop for founder approval. Do not invite retailers or deploy this candidate yet.**
