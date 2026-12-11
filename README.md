# Kamrai (កម្រៃ)

Mobile-first sales, expenses, and profit tracking for small shops. React 19, TypeScript, Vite, Tailwind CSS, and a local Node.js Telegram report server.

## Run locally

Requires **Node.js 24 or later**. The server uses Node's built-in SQLite and TypeScript support, plus PDFKit for PDF generation. `npm install` installs the required packages.

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5173. This command starts both Vite and the report server on `127.0.0.1:3001`. Vite proxies `/api` to the server. Keep `PORT=3001` for this development proxy.

```sh
npm run build  # Type-check and build the frontend
npm test       # Financial, account-linking, scheduler, and HTTP integration tests; no real Telegram calls
npm start      # Serve the built app and report server together at http://127.0.0.1:3001
```

## Create and connect your Telegram bot

1. Open [@BotFather](https://t.me/BotFather) in Telegram. Send `/newbot`, choose a display name such as **Kamrai Profit**, and an available username ending in `bot`.
2. Put the token BotFather returns into the local `.env` file:

   ```dotenv
   TELEGRAM_BOT_TOKEN=your_botfather_token
   REPORT_TIME_ZONE=Asia/Phnom_Penh
   PORT=3001
   HOST=127.0.0.1
   DATA_DIR=./data
   ```

   If `.env` does not exist, copy `.env.example`. Treat the token as a password. Never commit it, put it in a `VITE_` variable, or paste it into a public URL or screenshot. `.env` and `data/` are ignored by Git.
3. Restart `npm run dev` after changing `.env`. Environment changes need a full restart.
4. Open a shop in Kamrai, then **Reports → Telegram → Connect Telegram**. Choose **Open Telegram**, then press **Start** in your bot. The private connection link expires after 10 minutes and can be used once.
5. Return to Kamrai. Its status changes to **Connected to Telegram**. Choose the time and language, leave daily reports enabled, and click **Send today’s report now** to verify real delivery.

Do not run another bot process with the same token. This integration uses Telegram long polling. An existing webhook or a second poller prevents it from receiving updates; it never silently removes an existing webhook.

### Bot commands

- `/profit`: Today's sales, costs, gross profit, expenses, estimated net profit, transactions, and Cash/KHQR totals.
- `/stop`: Disconnect all shops linked to this Telegram chat and stop daily delivery.
- `/help`: Connection instructions and commands.

Only private Telegram chats can link shops or request reports. The server assigns each browser an unguessable shop credential and hashes it in the database. A successful `/start` binds the one-time connection code to the Telegram chat; a username typed into the app cannot establish a connection.

## How daily delivery works

The app syncs the shop's sales, expenses, currency, exchange rate, and report preferences after changes, with a heartbeat every 30 seconds while the app is open. Product photos and expense notes are not retained by the reporting server. Reports calculate profit with the same `computeFinancialSummary` function used in the frontend, including proportional discounts, void exclusion, and warnings for missing costs.

The server checks schedules every 15 seconds using `REPORT_TIME_ZONE`, defaulting to **Asia/Phnom_Penh (UTC+7)**. The default delivery time is **20:00**. After a successful daily send, a durable shop/date record suppresses further scheduled sends for that date, including after a restart. Failed sends retry with increasing delays. Manual `/profit` and **Send now** do not replace the scheduled daily report.

**For local development, the computer must be awake, online, and running the server at delivery time.** The browser may be closed after its latest data has synced. Reports use that saved snapshot and include the last sync time; a report with no sync that day carries a stale-data warning. Sales entered offline must sync before they can appear in Telegram.

If the server restarts after the chosen time, it sends today's report when ready. It does not backfill previous missed days. A rare duplicate is possible if Telegram accepts a message but its response is lost, or the server stops before recording success; Telegram does not provide an idempotency key for `sendMessage`.

## Data and scope

- `localStorage` holds the full POS data (`kamrai_prototype_v1`) and this browser's report credential (`kamrai_telegram_session_v1`). The app has no user accounts or cross-device POS sync.
- `data/kamrai.sqlite` holds report snapshots, chat bindings, pending connection codes, the bot polling offset, and scheduled-delivery records. Keep the entire data directory when backing up or moving the server.
- Clearing browser storage loses the browser's connection credential. Use `/stop` in Telegram to revoke the previous link before connecting again. If the server database is removed, the UI offers **Reconnect this browser**.
- Changing to a different bot token invalidates old account links and polling offsets; connect again through the app.
- The report server binds to loopback by default. This local prototype does not include production account recovery, multi-device authorization, or multi-instance workers. Configure those before public deployment. An always-on host with persistent storage is needed for delivery while the computer is off.

## Code map

- `src/context/AppContext.tsx`: POS state, browser persistence, and the reporting hook.
- `src/hooks/useTelegram.ts`: Sync, connection status, account-link flow, and manual sends.
- `src/screens/TelegramScreens.tsx`: Telegram connection/preferences and report preview.
- `server/index.mjs`: Authenticated local API and production static-file server.
- `server/telegram.mjs`: Telegram API, commands, polling, and daily scheduler.
- `server/store.mjs`: SQLite persistence and connection/delivery records.
- `server/report.mjs`: Input validation and localized daily report formatting.

Telegram references: [Create a bot](https://core.telegram.org/bots/tutorial#obtain-your-bot-token), [deep links](https://core.telegram.org/bots/features#deep-linking), [Bot API](https://core.telegram.org/bots/api#getupdates).

## Invoice templates and PDF reports

Open **Settings → Invoice template** to edit the business name, phone number, footer message, document language, template color, and optional signature spaces. The current shop name is used when the business name is blank. Templates default to Khmer and use embedded, openly licensed Noto Sans Khmer fonts, including Latin letters, digits, and currency symbols. PDFs are A4 and support multi-page sales tables with repeated column headings and page numbers.

- Open any **Sale details** screen to preview its invoice, download its PDF, or send it to the linked Telegram chat. The sale-success receipt uses the same template. Customer invoices contain items, quantities, prices, discounts, payment, and totals; internal costs and profit remain in merchant reports.
- In **Reports → Sales & profit PDFs**, choose today's sales or this week's income/profit. Preview, download, or send the PDF to Telegram. Weekly reports run from **Monday through the current day in Phnom Penh time**, excluding voided sales. The app's “This week” filter now also means Monday through today.
- **Telegram reports → Send daily report as PDF** is enabled by default. The daily scheduler sends the PDF with income/profit in its caption; disable the option to receive a text report instead. Weekly PDFs are on demand, not a separate automatic weekly schedule.
- `/daily` sends today's PDF, `/weekly` sends this week's income and profit PDF, and `/invoice KM-1001` sends the named order's invoice. `/profit` follows the daily PDF/text preference. The bot's command menu and connection/help messages use Khmer. Report language remains selectable; browsers that have not explicitly chosen a report language now default to Khmer.

PDF downloads work with the local server even when no Telegram bot is configured. Sending a PDF requires the shop's linked Telegram chat and syncs current data first. Invoice requests from Telegram can access only orders belonging to a shop linked to that chat.

`node scripts/preview-documents.mjs` regenerates sample documents under `output/pdf/` and a long-table pagination check under `tmp/pdfs/`. `server/documents.test.mjs` covers invoice privacy, weekly date boundaries and totals, PDF generation, validation, and authenticated Telegram file delivery. The PDF server uses PDFKit at runtime; no Python or external font service is required.

## Contributing

For GitHub authentication and the Git workflow, see [the contributor setup guide](docs/git-workflow.md).

## Telegram Mini App pilot

The hosted pilot gives **each Telegram shop owner a separate account**. Products, photos, sales, expenses, invoice customization, and report preferences are stored on the server and restored when that owner reopens the Mini App or uses another device. New accounts start with an empty shop in Khmer. Existing local browser/demo data is not automatically imported into new hosted accounts.

### Access and identity

- Telegram launch data is verified on the server with the bot token, a constant-time HMAC comparison, and a 10-minute freshness check. `initDataUnsafe` is never used for server authentication.
- A private `PILOT_INVITE_CODE` of at least 12 characters admits new testers. Existing owners can return without entering the code again. Keep the code out of source control; share it only with invited merchants/team members.
- Each Telegram ID is mapped to one shop. New login sessions use random tokens stored as hashes with a seven-day expiry; client credentials are kept in memory and renewed when the Mini App opens.
- With `MINI_APP_ONLY=true`, anonymous registration and financial document requests are blocked. Invoice lookup, reports, settings, and feedback are scoped to the authenticated owner's shop.

### Hosted configuration

Use the included Dockerfile with Node 24. On Railway, attach a persistent volume at `/data`, keep one replica, and keep sleeping disabled so the daily report scheduler remains active. Set these service variables:

```dotenv
HOST=0.0.0.0
PORT=3001
DATA_DIR=/data
MINI_APP_ONLY=true
REPORT_TIME_ZONE=Asia/Phnom_Penh
PUBLIC_APP_URL=https://your-service.up.railway.app
TELEGRAM_BOT_TOKEN=your-private-bot-token
PILOT_INVITE_CODE=your-private-invitation-code
```

Store the two secrets in Railway variables, never in Git. `.dockerignore` and `.railwayignore` exclude local secrets, runtime databases, build outputs, and dependencies. Their data-folder rules are anchored to the project root so `src/data/seedData.ts` remains in the build.

The bot configures a **បើក កម្រៃ** menu button and `/app` command pointing to `PUBLIC_APP_URL`. Merchants open the bot in Telegram, press Start, then tap **បើក កម្រៃ** and enter the invitation code. The menu-button launch supplies Telegram's signed identity; opening the HTTPS URL in an ordinary browser displays instructions to open Telegram instead.

Only run one polling worker for a bot token. Stop the local bot worker before activating the hosted one. Local development remains available with `MINI_APP_ONLY=false`; the full local browser app is kept separate from hosted merchant accounts.

### Sync and testing

Changes autosave after a short debounce. The header displays Saved/Saving/Offline status. Unsynced drafts are cached per Telegram owner and retried when connectivity returns. Reopening restores a pending draft only when its base revision still matches the cloud. Conflicting changes from another device stop writes and offer a local JSON copy plus a choice to load the current saved state. Unsynced changes and an active cart enable Telegram's close confirmation.

Native Telegram back navigation follows the app's screen history. PDF downloads use Telegram's native download prompt when supported and an unguessable five-minute download URL; older clients open the same short-lived link in their browser. **Connect Telegram** requests bot write access and connects reports only to the verified owner's private Telegram ID.

In **Settings → Send pilot feedback**, testers can save feedback to the pilot database. Feedback is associated with their own shop; it is not sent to other merchants.

Before inviting testers, verify this flow with two Telegram accounts:

1. Join with the private code, create a shop, and customize its invoice name/phone.
2. Add a product, record cash and KHQR-confirmed test sales, and add an expense.
3. Close and reopen the Mini App; verify products, orders, customization, and profit remain.
4. Preview/download an order invoice, connect reports, and receive `/daily` and `/weekly` PDFs.
5. Open the second account and confirm it has its own empty shop and cannot access the first owner's invoices.
6. Submit feedback and test a brief connection interruption; confirm the sync indicator recovers before closing.

This is a private pilot: use one device at a time per shop, and retain the current bookkeeping process while validating totals. Back up the persistent volume before changing or deleting hosting resources.

## Supabase backend (database, Telegram login, nightly report)

The Postgres schema, Edge Functions, typed client and tests live in [`supabase/`](supabase/README.md) and `src/lib/`. See [`supabase/README.md`](supabase/README.md) for setup, environment variables and `npm run test:all`; [`CHANGES.md`](CHANGES.md) lists design decisions.

### Voice entry

> **Edit button:** opens the Mini App at `/?voice=<entryId>`, which pre-fills the sell flow from the draft. Requires `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`, and product names in the app must match the shop's Supabase item names. See CHANGES.md. (experimental)

An owner sends a Telegram voice message ("two iced coffee, one croissant, cash"); the bot replies with a **draft** card (items, total, payment, anything it did not understand) and saves the sale **only after Confirm**. Off by default per shop.

**How it works.** voice → speech-to-text (`src/voice/stt.ts`) → the audio is wiped → rules parser (`src/voice/parse.ts`) matches words **only** against that shop's own items → total from the `items` prices (never from speech) → draft row in `voice_entries` → Confirm calls the same `create_sale` function as the tap flow, with a UUID minted at draft time, so a double tap cannot make two sales. Words it is unsure about are listed as "not understood" and are never sold. Only the transcript text is stored.

**Setup**

1. `supabase db push` (migration `…_voice_entries.sql` adds `shops.voice_enabled`, `items.aliases`, `voice_entries`, the `voice_accuracy` view).
2. Turn it on for one shop: `update shops set voice_enabled = true where id = '<shop uuid>';` (owners can also toggle it with an `update` from the app). Optionally add spoken names: `update items set aliases = array['កាហ្វេ','kafe'] where id = '…';`.
3. Set env vars from `.env.example` (section "Voice entry"): `STT_PROVIDER` = `elevenlabs` (needs `ELEVENLABS_API_KEY`) or `whisper` (needs `WHISPER_BASE_URL` + `WHISPER_MODEL`, optional `WHISPER_API_KEY`; any OpenAI-compatible Whisper server, e.g. one hosting a Khmer fine-tune), plus the Supabase keys and `JWT_SECRET` for the bot process.
4. Run the bot: `npm run voice:bot`. Telegram allows one polling consumer per token: use a separate `VOICE_BOT_TOKEN`, or move both bots to webhooks.
5. Accuracy in production: `select * from voice_accuracy;` = share of entries that ended in a sale and were saved without correction.

**Benchmark (decides whether it ships).** Put recordings of real shop owners in a folder with `catalog.json`, `expected.csv` (`file,item,qty[,payment]`) and optional `<file>.txt` reference transcripts (see `samples/voice/`), then:

```bash
npm run benchmark:voice -- --dir path/to/recordings --providers elevenlabs,whisper
npm run benchmark:voice -- --text-only      # parser only, on the 5 sample sentences, no audio or keys
```

It prints a table and writes `benchmark-results.md`: word/char accuracy, % exact, % fixable with one tap, % failing, average latency, cost per 100 sales (from `STT_PRICE_PER_MIN_<PROVIDER>`) and **PASS/FAIL** against "at least 90% exact or one-tap". Exit code 1 on FAIL. A `--text-only` PASS says nothing about speech recognition.

**Tests:** `npm run test:ts` (parser, STT adapters, bot flow, benchmark scoring) and `npm run test:sql` (RLS and view math in `supabase/tests/08_voice.test.sql`).



## Admin dashboard

Separate app in `admin/` for operating the backend (shops, voice on/off, voice accuracy and transcripts, audit log). Run `npm run admin:dev` (http://127.0.0.1:5174) or build with `npm run admin:build` and host `admin/dist`. Needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Sign in with a Supabase Auth user that has been added to `admin_users`:

```sql
insert into admin_users (user_id) values ('<auth.users id>');
```

See CHANGES.md for scope and security notes.


## Onboarding

First-run flow for a new shop owner, inside the Telegram Mini App: Welcome, Consent, Shop basics, Starter items, Practice sale, Report preview, Done (7 steps; staff who join by invite see 3). It is **off by default**; set `VITE_ONBOARDING=on` (plus `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`) and rebuild. Outside Telegram, or without those variables, the existing Mini App flow runs unchanged.

- **Rules.** Login is Telegram only (`telegram-auth` verifies `initData` on the server). No account, shop or member row exists until the owner taps **Agree** (`consent_at` saved); **Not now** keeps nothing. Shops and memberships are created only by security-definer SQL functions. Money is integer minor units (USD cents, KHR riel). The trial is `plan='plus'`, `plan_expires_at = now + 30 days`.
- **Code.** `src/onboarding/` (`steps.ts` state machine, `OnboardingApp.tsx` controller, `screens.tsx`, `translations.ts` Khmer+English in one file, `templates.json`, `api.ts`, `events.ts`, `handoff.ts`); SQL in `supabase/migrations/20260101000010_onboarding.sql`; Edge Function change in `supabase/functions/telegram-auth`.
- **Resume.** Progress is saved server-side (`save_onboarding_progress`) and drafts locally; closing at step 4 and reopening returns to step 4 with the typed items, on any phone.
- **Staff invite.** Owner taps "Invite staff" on the last step and shares a one-time link (`startapp=staff_<token>`, 7 days, single use, role cashier). Staff must consent first and never create a shop.
- **Events** go to the `events` table (allow-listed names and prop keys only; never customer names, phones or message text).

### Test it locally (mocked Telegram)

```bash
npm run test:sql        # database rules (scratch Postgres, no cloud needed)
npm run test:ts         # state machine, translations, api, handoff, telegram-auth
npm run test:e2e        # Playwright, phone viewport, English + Khmer, mocked Telegram + backend
```

`test:e2e` starts Vite itself, uses the Google Chrome installed on the machine, injects a fake `window.Telegram.WebApp` (visible `#tg-main-button` / `#tg-back-button`) and mocks the Supabase calls (`e2e/mock.ts`). To click through by hand, run it with `--headed` and `PWDEBUG=1`.

### Add a shop template

Edit `src/onboarding/templates.json`: add a type key (also add it to `ShopType` in `src/onboarding/handoff.ts`, the SQL check in `create_shop`, and `typeXxx` labels in `translations.ts`), with about 8 items each having `key`, `en`, `km`, `price` (`USD` in cents, `KHR` in riel) and `visual`. Khmer names marked in `_todo` need native review. `npm run test:ts` checks that both languages have the same keys.
