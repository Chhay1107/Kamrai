# Kamrai pilot readiness

**NO-GO — 2026-12-13.** Staging backend acceptance and restore evidence pass. Two frontend integration fixes pass locally with real staging APIs but are not deployed. Retained PDF/customization UI, real Telegram/Android testing and native Khmer approval remain open. No unperformed test is counted as passed.

## B1 customization and PDF UI — Claude (covering for Codex), 2026-12-13

**Root cause of "customization not found":** Telegram was serving the latest staging build (`bb67ec3`, page served with `no-cache`). That build simply had no customization UI. The connected (Postgres) app rendered only language and digest settings, the product screen had no photo or category, the receipt and reports showed "PDF not available", and saved metadata was dropped when loading (`productFromRow` hard-coded the category and icon). The backend (migration 0014) was complete.

**Fix (reuses Codex's existing editors; no backend change):**
- Settings → shop name save (confirmed) and language saved to the server; Settings → **Receipt appearance** opens the existing `InvoiceTemplateScreen`, now loaded from and saved to the server.
- The product detail screen gains **Category and photo**: the existing category presets, icon grid and `readProductPhoto`, saved through `set_item_metadata`. The products list shows the photo or icon and the category.
- `productFromRow` maps category, icon, photo and flags. Startup loads the saved receipt template.
- The receipt shows **Download invoice PDF** and Reports shows **Download daily report PDF**, through the hosted owner-document gateway (Telegram native download).

**Files:**
- `src/screens/ConnectedScreens.tsx`, `src/screens/InvoiceTemplateScreen.tsx` (optional `initial`/`onSave`), `src/screens/ProductScreens.tsx` (exports)
- `src/data/repository.ts`, `src/data/connectRepository.ts`, `src/services/documents.ts`, `src/i18n/connected.ts` (new en/km strings, Khmer unreviewed)
- Tests: `e2e/mock.ts`, `e2e/connected-journey.spec.ts`, `src/data/repository.test.ts`, `e2e/staging-ui-verify.mjs` (the customization check now saves and re-reads)

**Results:**

| Check | Result |
|---|---|
| TS | 146/146 |
| Server | 32/32 |
| Playwright | 34/34 (new customization round-trip, including reload) |
| Legacy suite | 2/2 |
| Build | OK |
| Local candidate against real staging APIs (`staging-ui-verify.mjs`) | **14 pass, 0 blocked, 0 fail** (was 12/2/0). PDF control present; receipt appearance saves and persists after reopening. |

**Not yet deployed to staging.** P9/P10 need a staging redeploy, then the founder's phone test.

## B6 evidence from this verification

| Layer | Actual result and boundary |
|---|---|
| Hosted staging APIs | **33/33 passed again** with `e2e/staging-hosted-verify.mjs`, fresh synthetic `B6 TEST` owners, real staging Supabase and Railway. Valid Telegram HMAC auth and forged rejection; owner/shop RLS and PDF isolation; cash/KHQR, inventory, authoritative profit/Guardian, history, customization rereads, PDFs and fresh-session persistence. Telegram launch data was test-generated with the staging token: **not a real Telegram client login**. Deep-link checks in this suite prove HTTP serving only. |
| Deployed merchant UI | Headless 360px browser, actual hosted JS/APIs, simulated Telegram shell: **3 passed, 1 blocked, 1 failed**, then stopped. Entry/shop restoration, loss-making sale and explicitly approved next-sale price passed. Receipt PDF control was absent. Offline checkout remained on “Saving…” for the five-second assertion window. Subsequent checks were not reached in that run. |
| Local candidate → real staging APIs | `B6_APP_URL=http://127.0.0.1:5177 node e2e/staging-ui-verify.mjs`: **12 passed, 2 blocked, 0 failed**, intentional exit 1 for the two B1 UI blockers. Provisional offline save, exactly-once reconnect/reopen, confirmed mute/hour persistence, actual review/actions/item/invalid routing and no horizontal overflow pass. Only Telegram shell is simulated; no API response mocks. **This is not deployed-build or physical-device acceptance.** |
| Affected regressions | Repository unit tests **13/13**; four focused Playwright checks pass (offline/rejected drafts, slow preference loading, signature journey). Build/whitespace pass; existing bundle-size warning remains. No comprehensive suites repeated. |
| Restore evidence | Reviewed Claude's completed staging → isolated Postgres restore rehearsal in [STAGING.md](STAGING.md). Independently compared source/restored reconciliation files `20261212T173314Z`: **36/36 lines, byte-identical**, SHA256 `d02ad67f19b0e0d64df3910d848509886475093386736b18b3b8b48cf35c0d7c`. Counts, currency totals, inventory/ledger and per-shop profit match. Did not repeat the restoration. |
| Real Telegram / physical Android | **Not performed here.** Founder chose to test the Telegram Mini App personally. No phone results supplied. A standalone Android app is not required. |
| Native Khmer | **Pending; no approval received.** Exact source strings and locally generated complete/incomplete/empty digest samples are in [KHMER_REVIEW.md](KHMER_REVIEW.md). No live test digest was sent. |

Staging: [@KamraiiBot](https://t.me/KamraiiBot), `https://kamrai-staging-staging.up.railway.app`. [STAGING.md](STAGING.md) records snapshot `bb67ec3` and backend verification against `97bd0ac`; this turn did not redeploy or independently establish a new deployed commit. Current checkout is `32baf5e` plus the uncommitted fixes below. The Supabase CLI's linked project is production: this verification used only explicit staging endpoints.

## Resolved locally, awaiting staging verification

- **B6-offline — Codex:** successful queued checkout awaited `failedDrafts()`, which always fetched the online product catalogue. Queue inspection now checks local records first and avoids that fetch when no rejected sales exist; failed catalogue enrichment cannot hide rejected drafts. Provisional offline checkout and exactly-once replay pass against real staging APIs with the local candidate. No record-loss claim is made about the deployed delay.
- **B6-preferences — Codex:** real API latency exposed edits being overwritten by the initial settings read; a requested mute could remain enabled. Inputs now stay disabled until saved preferences load (and while the read fails). Delayed-read regression and confirmed mute/hour/reopen pass locally. The failing preference run used a local frontend with the real staging backend; deployed preference behavior is not independently signed off.

No backend schema/function changes, production data, live messages, commit, push or deployment in this verification. Isolated staging test records were added and left labelled for traceability. B2–B5 were not revisited. Existing backend B1 acceptance remains valid; no new backend defect was identified.

## Exact remaining pilot blockers

| Gate / owner | Minimum exit condition |
|---|---|
| **B6 frontend candidate — Codex + staging release owner** | Review/release the two fixes to staging, then rerun `e2e/staging-ui-verify.mjs` against the actual hosted origin. Local candidate results cannot close this gate. Keep production unchanged. |
| **B1 retained UI dependencies — Codex** | Connect existing receipt/daily PDF controls and persisted shop/receipt/photo/category editors to the completed v1.4 APIs. Verify merchant save → close/reopen and downloads through the UI, including owner denial. These controls remain unavailable; backend PDF 200s do not close the UI gate. No B1 feature work was added during this B6-only turn. |
| **B6 real Telegram + Android — Founder, supported by Codex** | Complete P1–P12 in [FOUNDER_TESTING.md](FOUNDER_TESTING.md) on physical Android Telegram after the candidate/dependencies are available. Supply actual results for authentication, safe areas/layout, keyboard/Back, light/dark, offline replay and full merchant workflow. Report blocked/unperformed steps explicitly. |
| **B6 native Khmer — Founder/native reviewer + Codex** | Review the keyed financial strings, warnings, confirmations and exact digest samples; provide reviewer/date, approved keys and precise corrections. Retest any changed copy in Telegram. No generated translation or developer inspection substitutes for approval. |

## Founder handoff

Start at [FOUNDER_TESTING.md](FOUNDER_TESTING.md): staging bot, isolated data, expected financial figures, phone-only checklist and a short results form. Review [KHMER_REVIEW.md](KHMER_REVIEW.md) with a native Khmer retailer. Known unavailable PDF/customization controls are marked blocked; do not retry them as a phone-setup problem. Digest cron remains unscheduled per staging evidence; saving preferences sent no notifications.

## Non-blocking limitations and release boundary

Fresh owner-only, single-device, KHR-first pilot; USD stays in separate minor units. Cold launch requires a connection; queues work after loading the shop. KHQR is merchant-confirmed, not bank-verified. Partial returns, credit, multi-shop, simulations, themes and charging remain deferred. Main bundle is ~598 kB minified; performance and dark/keyboard behavior still need the phone checks, so no device performance pass is claimed.

Restore is accepted for the rehearsed backup, not proof of ongoing backup operations. Follow [STAGING.md](STAGING.md) before an approved pilot release. **Do not invite retailers or deploy to production yet.** Reassess GO after every blocker above has actual acceptance evidence.
