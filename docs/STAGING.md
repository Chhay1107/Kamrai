# Kamrai founder staging (internal only)

Isolated Telegram Mini App staging for the founder. **Not a merchant pilot.** No production service, bot, database or Supabase project is changed.

## Current staging (2026-12-16 14:36 +07, branch `feat/bot-menu` `42c2a1f`, founder-approved)

Bot main menu on top of notebook capture. See [BOT_MENU.md](BOT_MENU.md); phone checks M-1..M-14 in FOUNDER_TESTING.md.
- **Backup before migration:** `kamrai-staging-public-20261216T073543Z.dump` (PostgreSQL 17 `pg_dump`, 22 tables with data) and
  row counts `source-20261216T073543Z.txt` in `~/kamrai-staging-backups`. No restore rehearsal: the migration only adds
  functions and changes no data.
- **Migration** `20260101000017_bot_menu.sql` applied with `psql -1` through the session pooler; PostgREST reloaded.
  `bot_menu`, `bot_owner_shop`, `bot_set_language` executable by `service_role` only; through the API the service role
  gets `{"shop":null,"account":false}` for an unknown Telegram id and anon gets 401. 34 shops unchanged.
- **Railway** `kamrai-staging` deployment `94ef0bb9…` SUCCESS from a clean worktree of `42c2a1f`, run from the repo folder.
  Log: "Notebook capture is on.", "Bot main menu is on.", "@KamraiiBot is ready". Bot commands `menu`, `app`, `help`.
  No variable changed. Production unchanged (`31544f2f…`); its variable names hold no service role or Anthropic key.
- **Checks:** health 200; notify 401 without a session; bundle has no `zdge`, `service_role` or `sk-ant` and has the `sell`
  launch target; `staging-hosted-verify.mjs` **33/33** (run twice: test shops `B6 TEST A/B mxptjbwm` and a second pair).
- **Fix (14:55 +07, founder report "only says already saved"):** backup `kamrai-staging-public-20261216T075440Z.dump`
  (22 tables); migration `20260101000018_capture_saved_duplicate.sql` applied (capture_begin still `service_role` only);
  deployment `af491aa9…` SUCCESS from `637ed08`. Re-sending the saved sample page now returns its stored result
  (3 sales, $16.00), checked in a rolled-back call; no import created. Health 200; production unchanged (`31544f2f…`).

## Earlier staging (redeployed 2026-12-16 from branch `feat/capture-to-entries` `95df6c9`, founder-approved)

Notebook capture (photo -> reviewed sales/expenses) on top of the audit repairs. See [CAPTURE_TO_ENTRIES.md](CAPTURE_TO_ENTRIES.md).
- **Backup before migration:** `kamrai-staging-public-20261216T035031Z.dump` in `~/kamrai-staging-backups`; restore OK,
  110 reconciliation lines identical (30 auth users; the only extra line in the restore is the new empty `capture_imports`).
- **Migration** `20260101000016_capture_imports.sql` applied with `psql -1` through the session pooler. RLS on every public
  table; bucket `capture-photos` private (10 MB); bot-only functions executable by `service_role` only; 30 shops unchanged;
  PostgREST schema reloaded.
- **Railway variable** `SUPABASE_SERVICE_ROLE_KEY` set from `.env.staging` (staging `service_role`, bot-side capture only).
  `ANTHROPIC_API_KEY` **not set yet** (founder: API credits + key), so photos get "not available right now".
- **Railway** `kamrai-staging` deployment `6b969c60…` SUCCESS, from a clean worktree of `95df6c9`; log "Notebook capture is on.";
  production deployment unchanged (`8358eb4f…`, 2026-12-11).
- **Checks:** health 200, page `no-cache`, bundle has the staging ref and no `zdge`, `service_role` or `sk-ant`;
  `POST /api/capture/<id>/notify` answers 401 without a session and with a forged one. `staging-hosted-verify.mjs` **33/33**.
- **Deploy note:** run `railway up <worktree> --path-as-root …` **from the repo folder**. Run inside an unlinked folder,
  the CLI created a new empty project (`merry-enchantment`) and deployed there; that deployment was taken down at once
  (no variables, no domain). The empty project is still listed in Railway.
- **Update (same day):** `ANTHROPIC_API_KEY` set from `.env.staging` (`STAGING_ANTHROPIC_API_KEY`). The first real call
  returned 400 (schema over the API's 16-union limit); fixed in `2311121` and redeployed as `dde36ac9…` SUCCESS.
  First real accuracy run on the sample page: 3/3 rows correct, ≈ $0.047.
- **Incident (11:21 +07):** `railway variable set ANTHROPIC_API_KEY --stdin --environment staging --service kamrai-staging`
  also wrote the variable to **production** (`kamrai`), which redeployed production (`31544f2f…`, reason "redeploy", same
  build as `8358eb4f`, health 200). Production code does not read it. Removed from production on the founder's OK
  (`railway variable delete … --environment production --service kamrai`); staging kept it; the delete did not redeploy, so
  the running production container still has it in memory until production next restarts. Health 200 after. After any
  Railway variable change, list variable **names** in both environments.
- **Phone finding (14:00 +07):** the real Telegram MainButton stayed blue while switched off, so Save looked broken on a
  page whose rows all needed checking. Fixed in `aeb87f0` (button reads "Check N entries first" and opens the next row);
  deployed `8bdc1610…` SUCCESS, health 200; production unchanged (`31544f2f…`).
- **Next:** phone checks C-1 to C-14 in [FOUNDER_TESTING.md](FOUNDER_TESTING.md).

## Previous staging (redeployed 2026-12-16 from branch `fix/mvp-audit-repairs` `8ef6f38`, founder-approved)

The 2026-12-16 audit repairs on top of `main` (old 4-tab UI on cloud data): bot commands for cloud owners open the app,
`/stop` no longer claims to stop reports, Void only for today's sales, no staff invite, Telegram Web PDF download header,
invoice PDF waits for an offline sale to sync, business date refreshes while the app is open, saved report hour shown.
- **App-only:** no migration, no Edge Function or secret change. No backup taken (nothing in the database changes).
- **Railway** `kamrai-staging` deployment `65bb9528…` SUCCESS, from a clean worktree of `8ef6f38`; production deployment unchanged (`8358eb4f…`, 2026-12-11).
- **Checks:** health 200, page `no-cache`, bundle has the staging ref and no `zdge` or `service_role`, new copy present;
  bot `getMyCommands` is now only `/app` and `/help` (server started in cloud mode), menu button points to staging, no webhook.
  Production health 200 before and after.
- **Verify scripts (2026-12-16, after deploy):** `staging-hosted-verify.mjs` **33/33** (test shops `B6 TEST A/B mxpiv4zu`);
  `staging-ui-verify.mjs` **14 pass, 0 blocked, 0 fail** (test shop `B6 UI TEST mxpivl38`). Synthetic Telegram-signed
  owners with fake ids and a simulated Telegram shell: **not a real Telegram client**. Test records left labelled in staging.
- **Next:** phone checks R-1 to R-10 in [FOUNDER_TESTING.md](FOUNDER_TESTING.md).

## Previous staging (redeployed 2026-12-15 from branch `old-ui-cloud` `f3c1bac`, founder-approved)

Old 4-tab UI on cloud data with the Kamrai brand, plus daily and weekly Telegram PDFs (see `docs/OLD_UI_CLOUD.md`).
The P0–P2 redesign below is no longer live on staging.
- **Backup before deploy:** `kamrai-staging-public-20261215T031843Z.dump`, RESTORE OK, 78 reconciliation lines identical (18 auth users).
- **Migration** `20260101000015_weekly_report_documents.sql` applied with `psql`. `owner_document` accepts `weekly`;
  `digest_owner_ids` runs for `service_role` only; the hourly `kamrai-nightly-report` cron is still active.
- **Edge Function:** secret `PUBLIC_APP_URL` set (staging Railway URL); `nightly-report` redeployed (`--no-verify-jwt`; without the key it answers 401).
  After each text digest it sends the daily PDF, plus the weekly PDF on Sundays (Phnom Penh business date).
- **Railway** `kamrai-staging` deployment `da504f6e…` SUCCESS, from a clean worktree of `f3c1bac`.
- **Checks:** health 200, page `no-cache`, bundle has the staging ref and no `zdge` or `service_role`, brand logo served;
  `staging-hosted-verify.mjs` 33/33; `staging-ui-verify.mjs` 14 pass, 0 blocked, 0 fail (rewritten for the old screens;
  includes the receipt PDF from the sale detail). Daily and weekly PDFs download (200) and the send route hands them to Telegram
  (502 for a fake test chat); no session 401, other shop 403. Production health 200 before and after.

## Previous staging (redeployed 2026-12-15 from `main` `8676d7b`)

**Daily Telegram report turned on (2026-12-15, founder-approved).**
- Vault secrets `project_url` and `service_role_key` hold the staging legacy `service_role` JWT, read from `.env.staging` as `STAGING_SERVICE_ROLE_KEY`.
- `cron.job` `kamrai-nightly-report` runs hourly (`0 * * * *`), using the same SQL as migration 0012.
- Each shop gets its report at its chosen Phnom Penh hour unless it is muted. It goes straight to the owner's Telegram account.
- Test shops with fake Telegram ids just fail to deliver.
- **Turn off:** `select cron.unschedule('kamrai-nightly-report');`
- The connected app has no weekly Telegram report. The weekly report is the in-app PDF.

UX redesign P0–P2 (PRs #1–#3): forest-green tokens, 5-tab shell, approval sheet, Today, checkout, products and stock, reports, Shop tab, Khmer dates, onboarding tokens, Telegram dark theme and haptics. App-only: no change to `server/`, `supabase/` or the Dockerfile, and no migration (still 0014).
- **Backup before deploy:** `scripts/staging-restore-rehearsal.sh` with `BACKUP_DIR=~/kamrai-staging-backups`. RESTORE OK, all 67 reconciliation lines identical (14 auth users, last migration 0014).
- **Deploy:** `railway up <clean worktree> --path-as-root --environment staging --service kamrai-staging`. The repo's Railway link is to production, so always name the environment and service.
- **Checks on the deployed build:**
  - `/api/health` returns 200, and the page is served with `no-cache`.
  - The bundle contains the staging ref and no `zdge` or `service_role`.
  - `staging-hosted-verify.mjs` passes 33/33. It needs `STG_URL`, `STG_SUPABASE_URL`, `STG_ANON` and `STG_BOT_TOKEN`, mapped from `.env.staging`.
  - `staging-ui-verify.mjs` passes 14, with 0 blocked and 0 fail. It was updated because the redesign keeps the sync status quiet once everything is saved: it now waits for no pending or failed notice instead of the "All queued entries synced" banner.
  - Production health is 200 before and after.

## Previous staging (redeployed 2026-12-13 from `760ff72`)

Customization and PDF UI are now connected in the Telegram app. Results on the deployed build:
- `staging-ui-verify.mjs`: **14 pass, 0 blocked, 0 fail**.
- `staging-hosted-verify.mjs`: 33/33.
- Bundle contains no production ref and no service key; the page is served with `no-cache`. Production health is 200.
- No migration change (still 0014).

## Earlier staging deploy (2026-12-13 with Codex B1)

- **Live build:** snapshot `bb67ec3`, which is `7a45709` plus Codex's uncommitted B1 working tree (not on any branch; rebuild it from the commit id). Migration 0014 was applied to staging. `SUPABASE_URL` and `SUPABASE_ANON_KEY` are set for the PDF gateway (owner JWT only, never the service key).
- **Checks:**
  - SQL 471/471; pilot probes 13/13 and B1 43/43; document auth probe passes.
  - TS 143/143; server 32/32.
  - Playwright 32 (the pilot-entry test now passes normally) plus legacy 2/2; build OK.
  - On staging: RLS on every table; the new functions are not executable by anon; no cron jobs. The PDF route returns 401 without a token or with a forged one. The bundle has no production ref and no service key. Production health is 200.

## First staging deploy (2026-12-12 from `eea0986` + Dockerfile build-arg fix)

- Mini App: **https://t.me/KamraiiBot**, opened from the menu button. Web origin: `https://kamrai-staging-staging.up.railway.app`.
- Supabase project `Kamrai Staging` (`pakbxr…`, Tokyo `ap-northeast-1`), migrations 0001–0013 applied. Reach the database through the session pooler `aws-1-ap-northeast-1.pooler.supabase.com:5432` with user `postgres.<ref>`; the direct host is IPv6-only.
- Checks run:
  - 21 public tables, all with RLS on. Internal and digest functions are not executable by anon or authenticated users.
  - `cron.job` is empty: the digest job was unscheduled after migrating, and no Vault secrets exist.
  - The JWT secret verifies the anon key.
  - `telegram-auth` rejects a missing request (400) and forged `initData` (401). `nightly-report` without the service key returns 401.
  - `/api/health` returns 200 over HTTPS.
  - The bundle contains the staging ref and no production ref, and no service key.
  - The bot menu button points to staging. Production health is unchanged (200).
- The Supabase CLI link in this repo still points to **production**. Always pass `--project-ref` for staging.

## Isolation

| | Production (untouched) | Staging |
|---|---|---|
| Hosting | Railway `Kamrai` / env `production` | Same Railway project, new **empty** env `staging` (never "duplicate": that would copy production secrets) |
| URL | `kamrai-production.up.railway.app` | Railway-generated `https://…staging….up.railway.app` |
| Bot | `@kamrAibot` | New test bot (own token; a token allows only one polling server) |
| Supabase | project `zdge…` | New project (Singapore) |
| SQLite (legacy) | volume `kamrai-volume` | New staging volume at `/data` |
| Scheduled digest | — | **On since 2026-12-15** (founder-approved): hourly `kamrai-nightly-report` job with Vault secrets; see Current staging. Previously off |

## Required from the founder

1. **Supabase staging project** (free tier). Put these values in a local `.env.staging` file. It is git-, Docker- and Railway-ignored; do not paste the values into chat.
   - `STAGING_SUPABASE_URL`
   - `STAGING_SUPABASE_ANON_KEY`
   - `STAGING_JWT_SECRET` (Settings → JWT Keys → *Legacy JWT secret*; `telegram-auth` signs HS256)
   - `STAGING_DATABASE_URL` (Connect → direct connection string, including the password)
2. **Test bot** from @BotFather (`/newbot`): `STAGING_TELEGRAM_BOT_TOKEN`, `STAGING_TELEGRAM_BOT_USERNAME`.
3. `STAGING_PILOT_INVITE_CODE`: a code you choose, at least 12 characters. The legacy login asks for it once.
4. **Supabase CLI** to deploy Edge Functions: approve `brew install supabase/tap/supabase`, then run `supabase login` yourself (browser sign-in).
5. Approval for the Railway staging environment. It adds a small usage-based cost (one service plus a 500 MB volume).

## Deployment steps (after approval)

1. Migrations: `psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f` for each `supabase/migrations/*.sql` file, in order. Then verify that RLS is on for every public table and that no `kamrai-nightly-report` cron job exists.
2. Edge Functions: `supabase secrets set` (staging bot token, JWT secret), then deploy `telegram-auth` and `nightly-report` with `--no-verify-jwt`. Nothing schedules `nightly-report`.
3. Railway: `railway environment new staging`, then a service with a `/data` volume and a generated domain. Variables:
   - `MINI_APP_ONLY=true`, `PILOT_INVITE_CODE`, `TELEGRAM_BOT_TOKEN` (staging), `PUBLIC_APP_URL` (staging domain), `REPORT_TIME_ZONE=Asia/Phnom_Penh`, `DATA_DIR=/data`
   - Build-time: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ONBOARDING=on`, `VITE_TELEGRAM_BOT_USERNAME`
4. Deploy a **committed** revision from a clean `git worktree` (`railway up --environment staging`). Never deploy from the shared working tree, which may contain Codex's uncommitted work.
5. Verify:
   - `/api/health` returns 200 over HTTPS.
   - The served bundle contains the staging Supabase ref and **not** `zdge`.
   - Bot `getMe` responds, and the server sets the bot's menu button to the staging URL.
   - `telegram-auth` rejects a request without `initData`.

**Build fix included:** the Dockerfile now declares the four `VITE_*` build args. Without them, Railway built the app with no Supabase config, and production currently serves a legacy-only bundle. ⚠️ Production has `VITE_ONBOARDING=on` and the Supabase variables set, so the **next production deploy would switch production onboarding to Supabase project `zdge…`**. Decide this before any production deploy; it is not part of staging.

## What the founder can test

Depends on the revision deployed. Codex's B1 cutover is in progress and not yet committed.

| Area | `eea0986` (first deploy) | B1 snapshot `bb67ec3` (live) |
|---|---|---|
| Telegram login, consent, shop setup, items with cost, practice sale (Supabase) | ✅ | ✅ |
| POS cash/KHQR, loss and unknown-cost warnings, expenses | ✅ legacy store, which is **separate** from the Supabase shop | ✅ Supabase |
| Inventory, restock, cost edits | ✅ legacy | Depends on Codex's X5 |
| Home daily profit, Profit Guardian actions, corrective approvals | ❌ not reachable in the UI (backend verified by tests) | Depends on Codex's X4/X5 |
| Reports | ✅ legacy reports and PDFs | Depends on Codex's X6 |
| Receipt and shop customization | ✅ legacy | Legacy |
| Telegram daily report | Legacy bot `/profit`, `/daily`, `/weekly` on demand. A scheduled report goes only to a chat you link yourself with the daily report turned on; leave it off to keep notifications disabled | Supabase digest scheduled hourly since 2026-12-15, at each shop's chosen hour |

**Recommendation:** deploy after Codex commits B1. Testing `eea0986` now covers authentication, onboarding and the legacy POS, but not the profit journey.

## Known limitations (founder build)

- Two data stores until B1 lands; onboarding data does not appear in the legacy app.
- Partial refunds, restock reversal, staff cost privacy and multi-shop are excluded. USD costs are whole cents only.
- The Khmer copy is not natively reviewed. Physical Android testing is the purpose of this build.
- A Telegram timeout can duplicate a manual digest (no idempotency key on Telegram's side).

## Founder test script (about 15 minutes)

1. Open the staging bot and tap **Open Kamrai**. Accept consent, create a shop and add 3 items, one without a cost.
2. Sell an item below its cost: a loss warning appears and needs confirmation. Sell the item with no cost: a "cost unknown" warning appears.
3. Add an expense, then check the profit and report figures against your own arithmetic.
4. Close and reopen the Mini App: your data persists, and nothing from the production bot appears.
5. Report anything wrong, along with a screenshot and the time it happened.

## B6 verification (2026-12-13, live staging `97bd0ac`)

**B6-hosted** (`node e2e/staging-hosted-verify.mjs`): **33/33 pass.** It runs against real staging Supabase and Railway, signing Telegram `initData` with the staging bot token for two fresh test owners. The test shops are named `B6 TEST A/B …`.

| Area | Verified |
|---|---|
| Authentication | `telegram-auth` signs in a valid user and rejects forged `initData` (401); bootstrap returns the owner's shop. |
| Checkout and replay | A cash or KHQR sale totals correctly; a re-sent sale id is recorded once. |
| Profit | An unknown cost makes profit incomplete with no figure. After the cost is approved: gross 5,000៛, estimated 4,000៛. |
| Guardian | A missing-cost action carries evidence and is fixed through the backfill. The below-cost item is flagged. A price change applies to the next sale and leaves history unchanged. |
| Inventory | Restock gives a weighted cost of 2,294៛ and stock 17. A stock correction saves. |
| History and Home | Keyset paging returns every sale exactly once. Home matches the profit summary. |
| Customization | Receipt settings and item metadata save and re-read. |
| PDFs | The owner can download the daily and invoice PDFs from the hosted gateway. |
| Isolation | Owner B is rejected on profit, sales, checkout, item edits and A's PDF (403), and RLS hides A's rows. Price changes on A's items affect nothing. Anonymous and no-token requests are rejected (401); owners cannot call digest functions. |
| Persistence | A new login sees the same shop, sales and settings. |
| Deep links | `?go=home|review|actions|item:<id>` serves the app. |

Not covered by this script:
- The real Telegram client and the merchant UI on a phone (founder test).
- Replaying the client's offline queue; this is unit- and e2e-tested, and the server's idempotency is verified above.
- Live digest delivery; the schedule is disabled and covered by unit tests with a fake Telegram.

**B6-restore** (`scripts/staging-restore-rehearsal.sh`): **pass.** A backup of staging (`pg_dump` 17, public data plus auth user ids) was restored into an isolated local Postgres 17 database, migrations 0001–0014 were applied, and the two were reconciled with `scripts/reconcile.sql`. All **36 lines are identical**: row counts per table, 3 auth users, sales (KHR 4 / 19,000៛; USD 1 / $2.00), sale lines and costs, expenses, inventory per shop, stock ledger (0 mismatches), and profit per shop and currency.

## Backup, restore and rollback

- **Backup** (before every migration or deploy, and daily during a pilot): run `scripts/staging-restore-rehearsal.sh` with the staging `PG*` variables (session pooler) and `BACKUP_DIR` set to a private folder. It writes a public data dump, the auth user ids and a reconciliation report, and proves the backup restores. The schema is the repository's migrations; record the last migration with each backup. Supabase's own daily backups depend on the plan, so do not rely on them.
- **Restore into a new project:**
  1. Create the project and apply the migrations up to the backup's last migration.
  2. Unschedule cron jobs.
  3. Truncate the public tables.
  4. Load the auth user ids, then the dump with `pg_restore --data-only --disable-triggers`. A managed project needs a role allowed to disable triggers; otherwise restore with `session_replication_role = replica`.
  5. Run `reconcile.sql` on both databases and diff the output.
  6. Point `VITE_SUPABASE_*` and `SUPABASE_*` at the new project and redeploy.
- **Rollback:**
  - **App:** Railway → service → Deployments → Redeploy the previous deployment.
  - **Edge Functions:** deploy the previous commit's functions with `--project-ref`.
  - **Database:** migrations are forward-only, so roll back by restoring the pre-migration backup.
  - **Never** run a staging command without `--project-ref` or an explicit host; this repository's CLI link points to production.

Teardown: delete the Railway `staging` environment, the Supabase staging project and the test bot. Production is unaffected.
