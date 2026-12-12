# Kamrai P0 Task Tracker

Updated **2026-12-12**, contract **v1.3**. Scope/ownership: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Latest decision: **NO-GO**, [PILOT_READINESS.md](PILOT_READINESS.md). This update supersedes the earlier failing acceptance handoff; those failures are not current results.

## Current status

| Task / owner | Status and remaining work |
|---|---|
| C1–C5 / Claude | Backend writes, financial helpers, reads, bootstrap/session, sales history and digest contracts implemented. Latest B2–B5 fixes independently verified below. |
| X1 / Codex | Normal flag-on Telegram entry now uses the verified in-memory session, server bootstrap/rate/date and owner/shop-scoped Postgres repository. No second legacy account or business snapshot sync. Read failure/retry and owner-only entry pass locally; hosted evidence pending. |
| X2–X3 / Codex | Existing POS/checkout and expense flows preserved. Loss/unknown-cost confirmation, queued/failed drafts, replay, stock correction, withdrawals and expense void regressions pass. |
| X4 / Codex | RPC-backed Home, up to three actions, evidence, explicit approvals and server-dated daily review integrated and locally accepted. No frontend profit formulas. |
| X5 / Codex | Optional setup cost/stock, product create/edit/archive, logged cost/stock correction, weighted-average restock and explicit past-cost backfill integrated. Future cost changes preserve historical snapshots. Local checks pass. |
| X6 / Codex + Claude | RPC-backed reports, paginated history, authoritative receipts and confirmed voids pass locally. **PDF downloads blocked:** hosted service does not accept the Postgres session and still uses legacy financial models. Claude must agree/implement the document contract; Codex then integrates/tests. |
| X7 / Codex | Approved deep links, invalid-target fallback, digest hour/mute and explicit confirmation integrated. Settings send no test notifications. Hosted validation pending. |
| Retained customization / Claude + Codex | **Open:** current Postgres contracts do not persist receipt appearance or retained product photos/categories. Agree owner-scoped writes, reuse existing editors and verify reopen/isolation. Connected language choice is session-only; initial shop identity is persisted by onboarding. |
| X8 / Codex; C6 / Claude; ops/founder | **Open:** real staging auth/integration, restore rehearsal, physical Android Telegram/dark/keyboard/offline checks and native Khmer approval. No deployment authorized. |

## Backend fixes verified by Codex

- **B2:** exclusive digest lease prevents overlapping/forced sends; expiry recovery/release pass.
- **B3:** failed digest becomes due next hour, bounded by attempts, delivery state and mute.
- **B4:** `(created_at, id)` cursor retains tied sales; frontend supplies `before` and `beforeId`.
- **B5:** transport failures expose fixed safe codes, without bot-token URLs.
- Backend implementation remains Claude-owned. This increment changed no `supabase/**`, `server/**`, `src/lib/db.ts`, generated schema types, shared financial helpers or onboarding API internals.

## Latest affected acceptance results

- Real disposable Postgres original probe **13/13**, plus Khmer/English payload formatting without a send; migration 0013 tests **19/19**. Digest security probe **1/1**. The old 10-pass/3-fail and token-redaction failures are resolved.
- Flag-on browser **30 distinct scenarios passed** across focused runs, including the normal-entry sale → loss → evidence → approved price → next sale → daily review → digest settings journey. No expected-failure annotation remains. Flag-off cash/KHQR **2/2**.
- Targeted repository/history/routing/onboarding/localization unit tests **29/29**; build and whitespace check pass. Small-screen Khmer Home screenshot inspected. Main bundle remains ~598 kB minified.
- **PDF boundary fails 2/2**: invoice/daily return HTTP 401 with an invented Postgres-shaped JWT against the actual hosted-mode server and isolated store. Reproduce: `node e2e/pilot-document-auth-acceptance.mjs` (intentional exit 1). No live credentials used.
- Browser checks use actual UI/client logic with mocked contract transport, not hosted Supabase. Full historical SQL/TS/server audit suites were not repeated. See readiness report for exact commands, evidence limits and release gates.

## Handoff / minimum next actions

1. **Claude:** agree document authentication/authoritative report contract and retained customization persistence with Codex; implement backend support. Do not reintroduce legacy dual writes or anonymous hosted document access.
2. **Codex:** integrate those agreed contracts and rerun only their acceptance/security regressions. Keep unavailable functionality explicit until accepted.
3. **Founder/ops:** authorize/provide staging and device/native reviewer access. **Claude:** restore rehearsal and deployed types/config validation. **Codex:** hosted/mobile acceptance.
4. Reassess GO only after every remaining gate in PILOT_READINESS clears. No invitations, commit, push or deployment in this increment.

Scope defaults remain fresh shops/no import, unknown legacy zero costs, owner-only digest, KHR-first single device. Partial returns, credit, staff privacy, multi-shop, restock reversal, simulations, themes and charging remain deferred. Device measurements and later bundle reduction are non-blocking improvements; investor work stays deferred.
