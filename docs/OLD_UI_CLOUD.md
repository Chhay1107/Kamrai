# Old 4-tab UI on cloud data (founder decision, 2026-12-15)

The founder chose the old 4-tab app (Home · Sell · Products · Reports, settings behind the gear)
over the P0–P2 redesign, with the Kamrai brand, while keeping the cloud features:
Supabase data, Profit Guardian with approvals, stock and restock, and daily + weekly PDF reports in Telegram.
The redesign merges (PRs 1–3) are reverted on this branch; `docs/UX_REDESIGN.md` is superseded.

## Brand
- Colors: Kamrai blue `#3B7CB9` (primary), yellow `#FFB937` (badges, highlights; ink text on it), ink `#17314B` (text).
  Green stays only for "profit ≥ 0" figures, red for losses, amber for warnings.
- Logos in `public/assets/brand/`: `kamrai-logo.png` (sign-in/loading), `kamrai-icon.png` (favicon, Home header,
  onboarding, bot avatar), `kamrai-logo-white.png` and `kamrai-mark.png` (spare). Source: the brand guidelines deck.

## How the old screens use cloud data
- Routing (`src/App.tsx`): a cloud shop renders the old screens. Only Guardian actions (`actions`),
  daily review (`daily-review`) and the receipt template keep their server-backed cloud screens.
- Figures (`src/hooks/useServerFigures.ts`): Home, Reports, the trend chart, product ranking and the Telegram
  preview read `profit_summary`, `product_profit` and `list_sales`. Ranges follow the server business date.
  If a read fails, the screen shows an error with Retry (never zeros as real figures).
- Changes (`src/data/cloudWrites.ts`, `src/hooks/useApproval.tsx`): product add/edit (price, future-only cost,
  audited stock), archive, restock (weighted average), sale void, shop name/type, language, daily-report on/off
  and hour all go to the existing PostgreSQL functions, after an explicit confirmation that lists the change.
  Currency switch, sample products and demo reset are hidden for cloud shops.
- Guardian: alert card on Home (`profit_actions`); tapping it opens the existing actions screen.

## Daily and weekly PDF reports
- SQL `20260101000015_weekly_report_documents.sql`: `owner_document` accepts `weekly` (7 days ending the date)
  and returns the signed-in owner's own Telegram chat id; `digest_owner_ids` (service role only).
- Railway gateway: `POST /api/documents/(daily|weekly)/telegram` with the owner's session renders the PDF and
  sends it to that owner's chat. Used by "Send now", the weekly button and the Reports PDF panel.
- `nightly-report`: after the text digest, signs a 5-minute owner session and calls the gateway for the daily PDF,
  plus the weekly PDF when the business date is a Sunday. A PDF failure never undoes the text digest.
  The service key never leaves Supabase.

## Before deploying to staging (needs founder approval)
1. Back up staging, then apply migration `20260101000015` (Supabase staging, `--project-ref`).
2. Set the Supabase function secret `PUBLIC_APP_URL` (staging Railway URL) and redeploy `nightly-report`.
   `JWT_SECRET` and `TELEGRAM_BOT_TOKEN` already exist; Railway staging already has `TELEGRAM_BOT_TOKEN`.
3. Deploy Railway `kamrai-staging` from this branch; run the hosted and UI verify scripts.

## Known limit
- The old sales history lists the most recent 200 sales loaded at start (the cloud screen paged further).
