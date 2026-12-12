# Kamrai P0 Task Tracker

Updated **2026-12-13**, contract **v1.4**. Scope/ownership: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Latest decision: **NO-GO**, [PILOT_READINESS.md](PILOT_READINESS.md). This update supersedes the earlier failing acceptance handoff; those failures are not current results.

## Current status

| Task / owner | Status and remaining work |
|---|---|
| C1–C5 / Claude | Backend writes, financial helpers, reads, bootstrap/session, sales history and digest contracts implemented. Latest B2–B5 fixes independently verified below. |
| X1 / Codex | Normal flag-on Telegram entry now uses the verified in-memory session, server bootstrap/rate/date and owner/shop-scoped Postgres repository. No second legacy account or business snapshot sync. Read failure/retry and owner-only entry pass locally; hosted evidence pending. |
| X2–X3 / Codex | Existing POS/checkout and expense flows preserved. Loss/unknown-cost confirmation, queued/failed drafts, replay, stock correction, withdrawals and expense void regressions pass. |
| X4 / Codex | RPC-backed Home, up to three actions, evidence, explicit approvals and server-dated daily review integrated and locally accepted. No frontend profit formulas. |
| X5 / Codex | Optional setup cost/stock, product create/edit/archive, logged cost/stock correction, weighted-average restock and explicit past-cost backfill integrated. Future cost changes preserve historical snapshots. Local checks pass. |
| X6 / Codex + Claude | RPC-backed reports, paginated history, authoritative receipts and confirmed voids pass locally. **Backend ready (B1):** owner-JWT document route and authoritative models pass. Codex must connect actual download controls and pass merchant UI acceptance; see §4.8. |
| X7 / Codex | Approved deep links, invalid-target fallback, digest hour/mute and explicit confirmation integrated. Settings send no test notifications. Hosted validation pending. |
| Retained customization / Claude + Codex | **Backend ready (B1):** migration 0014 and typed owner APIs persist identity/receipt/photo/category/metadata. Codex must map saved fields, reuse editors and verify application reopen/isolation. Connected language choice is session-only; initial shop identity is persisted by onboarding. |
| X8 / Codex; C6 / Claude; ops/founder | Backend hosted/restore evidence accepted. **Open:** release/verify frontend fixes, real Telegram/physical Android and native Khmer approval; B1 UI dependencies remain. No production deployment authorized. |

## B1 customization/PDF UI — 2026-12-13 (Claude covering for Codex)

- Connected app now has shop name and language (saved to the server), Settings → Receipt appearance (existing editor, saved to the server), Product → Category and photo (existing presets, icons and photo upload), invoice and daily PDF downloads, and saved product metadata mapped on load.
- Tests: TS 146/146, server 32/32, Playwright 34/34, legacy 2/2, build OK. `staging-ui-verify` against real staging APIs: 14/0/0.
- **Pending:** staging redeploy (needs approval), founder P9/P10 on the phone, native Khmer review of the new strings.

## B6 current verification — 2026-12-13

- **Hosted APIs:** independently reran staging acceptance **33/33**, isolated synthetic owners only; no live messages. HMAC-signed test launch data is not a real Telegram client session. Restore reconciliation independently checked: **36/36 lines byte-identical** (no new restore run).
- **Hosted UI:** actual deployed frontend + staging APIs, simulated Telegram shell: **3 pass / 1 blocked / 1 fail**, then stopped at offline “Saving…” delay. Receipt download control absent. Full hosted UI acceptance remains open.
- **Fixed locally:** repository failed-draft inspection no longer blocks successful offline writes on a catalogue read; digest controls wait for the initial saved preferences so edits are not silently overwritten. No backend changes.
- **Candidate with real staging APIs:** **12 pass / 2 B1 UI blockers / 0 fail**. Queue/reconnect exactly once, reopened records, mute/hour confirmation/persistence, deep-link routing and 360px layout pass. This was a local candidate, **not a staging deploy**. Affected checks: repository **13/13**, focused Playwright **4/4**, build/whitespace pass.
- **Founder chose self-testing in Telegram.** Physical Android/real client and native Khmer approvals remain **not performed/pending**. No standalone Android app is needed. [FOUNDER_TESTING.md](FOUNDER_TESTING.md) and [KHMER_REVIEW.md](KHMER_REVIEW.md) contain the exact handoff and approval records.
- **Remaining:** staging release owner/Codex must release and verify these fixes; Codex must finish the already documented B1 PDF/customization UI dependencies separately; founder/native reviewer supplies actual phone/copy results. No commit, push, deployment, production mutation or live notification this turn. Overall **NO-GO**, see [PILOT_READINESS.md](PILOT_READINESS.md).

## Prior B6 staging and restore — Claude, 2026-12-13

- Founder staging is live: Railway env `staging`, Supabase "Kamrai Staging", bot @KamraiiBot. It runs `97bd0ac` with migrations 0001–0014; the digest job is unscheduled and no Vault secrets exist.
- **B6-hosted:** `e2e/staging-hosted-verify.mjs` passes **33/33** against real staging: Telegram-signed auth, forged-auth rejection, cross-shop isolation (RPC, RLS, PDF 403, anon), checkout and replay idempotency, profit (incomplete -> 5,000៛/4,000៛), Guardian evidence and approvals, inventory (weighted cost), keyset history, Home, customization, owner PDFs, persistence across logins, deep links.
- **B6-restore:** `scripts/staging-restore-rehearsal.sh` backs up staging (pg_dump 17) and restores it into an isolated local Postgres 17; the `scripts/reconcile.sql` reports match on **36/36 lines**: counts, currency totals, inventory, ledger, profit per shop.
- Procedures are in [STAGING.md](STAGING.md) "Backup, restore and rollback".
- **Remaining:** B1-PDF and customization UI wiring (Codex); founder phone test; B6-device/copy (Codex and a native reviewer).

## B1 backend completion — 2026-12-13

- Added migration `20260101000014_pilot_documents_customization.sql`, owner-only customization/document RPCs, bounded metadata fields and typed wrappers/types. Name/rate/language/type and complete receipt settings persist; metadata edits cannot bypass cost/stock logging or change currency/ownership.
- `server/postgres-documents.mjs` + `server/index.mjs` accept the existing Postgres owner token, forwarded with an anon key for Supabase validation. SQL supplies stored totals/discount allocations/historical costs and profit summaries; unknown costs never become zero profit. Existing renderer/layout retained, optional native download supported. No SQLite business/session creation for Postgres documents.
- **Tests:** required `node e2e/pilot-document-auth-acceptance.mjs` passes: **43 SQL**, invoice/daily **200/200**, seven authorization/input rejection checks, zero legacy records. Affected server/model/client regressions **32/32**; build and whitespace pass. `python3 e2e/pilot-b1-backend-acceptance.py` reproduces only the new SQL checks.
- Actual SQL runs locally in disposable Postgres; HTTP uses real route/renderer and SQL payloads with simulated PostgREST/signature transport. No hosted claim, live notification or production data changes. B2–B5 not rerun/changed; B6 not addressed. No frontend screen integration, commit, push or deployment.
- **Handoff:** [IMPLEMENTATION_PLAN §4.8](IMPLEMENTATION_PLAN.md#48-b1-documents-and-retained-customization-v14-frontend-handoff) contains endpoint structures, bounds, paths, mappings and acceptance criteria. No known unresolved B1 backend defect from these checks. Overall **NO-GO** until remaining frontend/release gates pass.

## Previous backend fixes verified — 2026-12-12

- **B2:** exclusive digest lease prevents overlapping/forced sends; expiry recovery/release pass.
- **B3:** failed digest becomes due next hour, bounded by attempts, delivery state and mute.
- **B4:** `(created_at, id)` cursor retains tied sales; frontend supplies `before` and `beforeId`.
- **B5:** transport failures expose fixed safe codes, without bot-token URLs.
- The 2026-12-12 frontend increment changed no `supabase/**`, `server/**`, `src/lib/db.ts`, generated schema types, shared financial helpers or onboarding API internals.

## Previous acceptance results — 2026-12-12

- Real disposable Postgres original probe **13/13**, plus Khmer/English payload formatting without a send; migration 0013 tests **19/19**. Digest security probe **1/1**. The old 10-pass/3-fail and token-redaction failures are resolved.
- Flag-on browser **30 distinct scenarios passed** across focused runs, including the normal-entry sale → loss → evidence → approved price → next sale → daily review → digest settings journey. No expected-failure annotation remains. Flag-off cash/KHQR **2/2**.
- Targeted repository/history/routing/onboarding/localization unit tests **29/29**; build and whitespace check pass. Small-screen Khmer Home screenshot inspected. Main bundle remains ~598 kB minified.
- The old PDF 401 failures are superseded by the successful B1 backend checks above. Live hosted integration is still unverified.
- Browser checks use actual UI/client logic with mocked contract transport, not hosted Supabase. Full historical SQL/TS/server audit suites were not repeated. See readiness report for exact commands, evidence limits and release gates.

## Handoff / minimum next actions

1. **Codex:** integrate the completed v1.4 B1 contracts into document controls and existing customization editors; load saved fields on reopen. No legacy dual writes, anonymous hosted document access or client financial calculations.
2. **Codex:** verify actual merchant save/reopen/download flows, owner isolation and affected POS/profit regressions. Keep unavailable functionality explicit until accepted.
3. **Staging release owner + Codex:** review/release the frontend candidate and verify the hosted UI. **Founder/native reviewer:** return the phone checklist and keyed copy approval. Restore evidence already passes; do not repeat it without a new reason.
4. Reassess GO only after every remaining gate in PILOT_READINESS clears. No invitations, commit, push or deployment in this increment.

Scope defaults remain fresh shops/no import, unknown legacy zero costs, owner-only digest, KHR-first single device. Partial returns, credit, staff privacy, multi-shop, restock reversal, simulations, themes and charging remain deferred. Device measurements and later bundle reduction are non-blocking improvements; investor work stays deferred.
