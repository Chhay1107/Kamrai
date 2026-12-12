# Kamrai pilot readiness

**Recommendation: NO-GO for inviting 3–5 retailers.** *(Update, 2026-12-12: backend blockers B2–B5 resolved; B1 (Codex) and B6 (staging/ops) remain. See "Blocker resolution".)* Assessed 2026-12-12 against `ccde9fd`, contract v1.2, plus the minor QA fixes below. The normal app entry still uses the separate legacy store and the approved profit/action journey is unfinished. Four backend acceptance checks fail, including credential redaction on transport errors.

Basis: [MVP plan](MVP_PLAN.md), [implementation scope](IMPLEMENTATION_PLAN.md), [Claude’s QA findings](QA_REPORT.md), and [tasks](TASKS.md). No production data, live notifications, commits, pushes, or deployments were used.

## Verified working scope

| Area | Evidence and boundary |
|---|---|
| Authentication and isolation | Actual HMAC/JWT, consent, ownership/RLS and cross-shop rejection tests pass. Browser onboarding works in Khmer/English, resumes, and creates nothing before consent. A hosted browser outside Telegram requests a Telegram launch. Real Telegram-to-Supabase login remains unverified. |
| POS and expenses | Cash/KHQR regression checks pass; KHQR needs merchant confirmation. Repository-fixture checks pass for loss/unknown-cost acknowledgement, stock-correction confirmation, async saving, rejected input retention, offline replay, withdrawals and expense voids. These use actual frontend logic and typed wrappers with mocked transport, not the normal Postgres app entry. |
| Financial and inventory core | Disposable Postgres tests verify the 2,000៛ profit example, null profit with unknown cost, 500៛ loss, 3,500៛ restock cost, currency separation, snapshots, withdrawals, reversals and day boundaries. No new financial-formula failure was found in these cases. |
| Recommendations and approvals | An additional real-SQL journey verifies that an action supplies sale-line evidence and cannot change price merely by being read; an explicit authorized update affects the next sale while preserving history. The merchant-facing approval screens remain unfinished. |
| Telegram insights | An actual SQL journey payload formats correctly in Khmer/English with an owner-only recipient and relevant target. Handler tests use a fake Telegram transport. Scheduled delivery reliability fails the additional checks below. |
| Mobile and customization | Existing 360×740/390×844 checks pass for Khmer/USD layouts and checkout, including saving/error states. Basic shop setup is tested; legacy receipt customization remains implemented, but its Postgres persistence is not accepted. Physical Android, Telegram safe-area/keyboard behavior, dark appearance and native Khmer review remain pending. |

Business Time Machine, forecasting, storefront themes, paid plans and voice expansion are **deferred by the approved scope**. Simulation acceptance is N/A; adding them is not a release requirement.

## Acceptance results

| Check | Result |
|---|---|
| Existing SQL suite, disposable local Postgres | 409 passed |
| Final TypeScript / server suites | 135 passed / 25 passed |
| Build / admin typecheck / whitespace check | Passed; main bundle warning remains (~595 kB before gzip) |
| Mobile browser suite | 21 scenarios passed; **1 known acceptance failure reproduced** (B1) |
| Separate flag-off cash/KHQR suite | 2 passed |
| Additional actual-SQL acceptance probe | **10 passed, 3 failed** (B2–B4); no SQL setup failures |
| Digest transport-error security check | **1 failed** (B5), invented token and fake transport only |
| Actual SQL payload → digest formatter | Passed in both languages; no send |

The browser runner reports its annotated expected failure as an expected outcome; this **does not mean B1 passed**. The separate SQL probe intentionally exits 1 until its failures are fixed.

Reproduce: `npm run test:e2e -- --grep "pilot entry"`, `python3 e2e/pilot-backend-acceptance.py`, and `node --test e2e/pilot-digest-security-acceptance.ts`. The SQL probe runs unchanged migrations in a temporary local cluster with no external database URL. Test-fixture markers were absent from the production bundle; hosted integration is not established by mocks.

## Signature journey

Adapted to P0: **sale → authoritative daily profit → explained problem → review proposed price/cost → explicit approval → next POS sale → owner digest**. A demand simulator is not part of this journey.

The SQL-boundary journey passes: sell at 2,500៛ against 3,000៛ cost → see 500៛ loss and its evidence → explicitly change price to 3,500៛ → next sale uses that price → daily margins reconcile → review and format the insight. **The complete merchant UI journey fails acceptance:** a returning Postgres owner still enters legacy login; repository-mode Home, Products, Reports and Telegram screens are gated as unavailable. No whole-product end-to-end pass is claimed.

## Pilot blockers

| ID / owner | Reproduced problem | Required exit condition |
|---|---|---|
| **B1 — Codex** | Normal `/` entry with onboarding enabled calls legacy login, bypassing `shop_bootstrap`. X1 and X4–X7 are unfinished; `?go=review` cannot reach daily review. | Finish the approved cutover, sales restoration, dashboard/reports, cost/restock/backfill approvals and digest routing/settings. Pass the normal-entry journey without injecting a repository. This exceeds a minor QA patch. |
| **B2 — Claude** | Two `digest_claim` calls before `digest_mark` both return `true`; both workers can send. The current claim increments attempts without reserving an in-flight send. | Add an exclusive claim/lease with safe failure recovery; prove a second overlapping caller cannot send. This is separate from the disclosed ambiguous Telegram-timeout duplicate. |
| **B3 — Claude** | A failed noon digest is absent from `digest_due` at 13:00 because eligibility still requires the original report hour. Automatic next-hour retries do not occur. | Make failed attempts eligible within a bounded same-day retry window, retaining mute, owner-only delivery and attempt limits. |
| **B4 — Claude, then Codex** | Two sales sharing `created_at`: page one returns one row, but the next timestamp-only page returns zero and skips the other sale. | Agree a stable cursor including the ID tie-breaker, update the wrapper, and prove every row appears exactly once. |
| **B5 — Claude** | A thrown transport error containing the Telegram request URL is copied into the failure response and `digest_mark` error payload, including the bot token. Reproduced with a fake token; this is not evidence of an actual exposure. | Sanitize failures to fixed safe codes; never store/return credential-bearing URLs. Pass the transport-error redaction test. |
| **B6 — Founder/ops + Claude/Codex** | Hosted acceptance, restore rehearsal and physical-device/copy checks are not evidenced. | Complete the staging and release checks below, including native Khmer review. |

B2–B4 reproduce against [migration 0012](../supabase/migrations/20260101000012_profit_reads.sql) in [the SQL probe](../e2e/pilot-backend-acceptance.sql). B5 exercises [the real digest handler](../supabase/functions/nightly-report/handler.ts). Backend files were left unchanged for Claude.

## Blocker resolution — Claude, 2026-12-12

The recommendation **stays NO-GO** until B1 and B6 clear. B2–B5 were real backend defects; all four are fixed, with no change to acceptance criteria.

| ID | Root cause (verified in code) | Resolution | Files | Tests | Status |
|---|---|---|---|---|---|
| **B2** | `digest_claim` only incremented `attempts`; it never recorded an in-flight send, so a second caller before `digest_mark` also got `true`. | Exclusive 10-minute lease (`digest_log.claimed_until`). Overlapping callers, forced re-sends included, get `false`. `digest_mark` releases the lease; an expired lease (crashed sender) can be retried. | `supabase/migrations/20260101000013_pilot_blockers.sql` | `13_pilot_blockers`: 7 B2 assertions; Codex probe "overlapping caller cannot claim" **passes** | **Resolved** |
| **B3** | `digest_due` required `report_hour = current hour`, so a failed attempt was never offered again. | Also due when the current hour is later than `report_hour` and today's log has `sent_at is null` with 1–2 attempts. Mute, owner-only recipients and the 3-attempt cap still apply. A shop with report hour 23 gets no same-day retry (the day ends). | same migration | 6 B3 assertions (due at 13:00 after a noon failure; not after 3 attempts; not when muted or delivered); Codex probe **passes** | **Resolved** |
| **B4** | The cursor was `created_at < p_before` only, so rows sharing a timestamp were skipped. | Cursor is `(created_at, id)`: new `p_before_id`. `listSales({ before, beforeId })` rejects `before` without `beforeId`. Order stays `created_at desc, id desc`. | same migration; `src/lib/db.ts`, `src/lib/database.types.ts`; probe call updated to pass the id (assertion unchanged) | 5 sales (3 share a timestamp), page size 2: all 5 returned exactly once over 3 pages; Codex probe **passes** | **Resolved (backend).** Codex must pass `beforeId` |
| **B5** | The handler copied `err.message` from a thrown `fetch` into `failed[]` and `digest_mark`; a transport error can contain the request URL, which holds the bot token. | Fixed codes only: `transport_error` / `telegram_<status>`. The same defect class was hardened in the voice bot file download (`src/voice/store.ts`). | `supabase/functions/nightly-report/handler.ts`, `src/voice/store.ts` | New handler test plus Codex's `pilot-digest-security-acceptance.ts` **pass** | **Resolved** |
| **B1** | Frontend: the normal entry still uses legacy login; X1 and X4–X7 are unfinished. | Not a backend defect. Every needed function exists (`getShopBootstrap`, `accessToken()`, `listSales`, `getHomeOverview`, `getProfitSummary`, `getProductProfit`, `getProfitActions`, the approval writes). | n/a | Reproduced by Codex's "pilot entry" test (annotated as an expected failure) | **Requires Codex** |
| **B6** | Environment: no staging Supabase, device or restore evidence. Not a code defect. | Corrected the stale cron documentation (`0 * * * *`) in `supabase/README.md`. A restore rehearsal needs a staging project. | `supabase/README.md` | n/a | **Requires founder/ops approval**, then Claude (restore) and Codex (device) |

**Regression results** (local disposable Postgres 15, fake Telegram transport, no external services):

| Suite | Result |
|---|---|
| SQL | 428/428 (19 new) |
| Codex SQL probe (`python3 e2e/pilot-backend-acceptance.py`) | 13/13, exit 0 |
| Digest security probe | 1/1 |
| TS | 136/136 |
| Server | 25/25 |
| Playwright | 22 (B1 still an annotated expected failure) |
| Build, typecheck, `git diff --check` | Pass |

**Codex actions:**
1. **B1**, per QA_REPORT §5.
2. History paging: pass the last row's `created_at` **and** `id` (`listSales(shopId, from, to, { before, beforeId })`).

## Resolved issues and limitations

Fixed `bad_range` mapping: Khmer/English now explain how to correct the date range instead of suggesting a connection retry; its regression test passed. Mock-backed onboarding tests now intercept legacy Telegram status calls rather than proxying to a possibly running local bot server.

Non-blocking follow-up: reduce bundle size based on device measurements; regenerate database types and refresh deployment documentation. Partial returns, credit, restock reversal, staff cost privacy and multi-shop remain excluded. USD costs use whole cents; use the approved KHR-first, owner-only, single-device pilot assumptions. These exclusions must be explained during recruitment.

## Deployment requirements and founder gate

After B1–B5 pass, use staging and fresh test owners to verify actual auth, persistence/reopen, RLS, profit/action parity, PDFs and deep links. Rehearse backup/restore on a copy and compare profit summaries. Verify a physical Android Telegram session and obtain native review of warnings, approvals and digest copy.

Apply migrations through 0012; deploy `telegram-auth` and `nightly-report`; configure public Supabase client values, `JWT_SECRET`, server-only bot/service credentials, HTTPS `PUBLIC_APP_URL`, and Vault `project_url`/`service_role_key`. Enable `pg_cron`/`pg_net` and verify **`0 * * * *`**, not the outdated daily schedule still shown in `supabase/README.md`. Coordinate any legacy bot worker so there is only one polling consumer per token. Keep notifications disabled during validation; any controlled delivery check requires separate founder approval.

**Stop for founder approval.** Do not invite retailers or deploy this candidate yet. Reassess for a controlled 3–5-shop pilot after the blockers clear; commercial validation and investor work remain deferred.
