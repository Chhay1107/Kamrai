# Kamrai backend (Supabase)

Postgres schema + RLS, SQL functions, two Edge Functions, and tests.

```
supabase/migrations/   schema, RLS, sales/reporting/account functions, nightly cron
supabase/functions/    telegram-auth, nightly-report (+ _shared)
supabase/tests/        plain-SQL tests + run.sh   (functions have *.test.ts next to them)
src/lib/db.ts          typed client + Dexie offline queue;  src/lib/database.types.ts is generated
```

## Rules the schema enforces

| Rule | How |
|---|---|
| Money is an integer in minor units | `bigint` columns: USD **cents**, KHR **riel**; `currency` on every sale |
| Exchange rate saved per sale | `sales.exchange_rate` = riel per 1 USD (integer) |
| Sales are never deleted | `DELETE` trigger blocks it (even for admins); status goes `completed` → `voided` / `refunded`; money columns are immutable |
| Shop isolation | RLS on every table, keyed on `shop_members`; users get **no** direct write on sales, stock or closings |
| "Today" = Asia/Phnom_Penh | `sales.business_date` is a generated column in that zone |
| Retries don't duplicate | client-generated `sales.id`; `create_sale()` is idempotent on it |

## Setup

Prerequisites: Node 24+, a Supabase project (or the Supabase CLI + Docker for a local one).

```bash
npm install
supabase login && supabase link --project-ref <ref>
supabase db push                       # applies supabase/migrations/*
```

Secrets and deploy:

```bash
supabase secrets set TELEGRAM_BOT_TOKEN=<bot token> JWT_SECRET=<project JWT secret>
supabase functions deploy telegram-auth --no-verify-jwt     # called before the user has a session
supabase functions deploy nightly-report --no-verify-jwt    # checks the service key itself
```

Daily digest schedule: **hourly** (`0 * * * *`); each shop is sent at its own Phnom Penh `report_hour`, owners only,
at most once a day (lease in `digest_claim`), failed sends retried on later hours up to 3 attempts. Migration 0012 schedules it **if**
`pg_cron` and `pg_net` can be enabled; it also needs two Vault secrets. Run once in the SQL editor:

```sql
select vault.create_secret('https://<ref>.supabase.co', 'project_url');
select vault.create_secret('<service role key>',        'service_role_key');
select * from cron.job where jobname = 'kamrai-nightly-report';   -- should show 0 * * * *
```

If the migration printed `digest NOT scheduled`, enable the two extensions
(Dashboard → Database → Extensions) and re-run the cron `do $$ … $$` block of migration 0012.
Re-send a past day by hand: `POST /functions/v1/nightly-report` with `Authorization: Bearer <service key>`
and body `{"date":"2026-12-10"}` (ignores the hour and the sent marker; never sends to a muted shop).

### Environment variables

| Name | Where | Purpose |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Edge secret | verify `initData`, send reports |
| `JWT_SECRET` | Edge secret | sign the session JWT (falls back to `SUPABASE_JWT_SECRET`) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | injected into Edge Functions | |
| `INIT_DATA_MAX_AGE_SECONDS` | optional Edge secret | default 86400 |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Mini App build | browser-safe |
| `DATABASE_URL` | local only | `npm run types:gen`, optional tests |

Never commit real values; `.env` is git-ignored, `.env.example` lists names only.

## Using it from the Mini App

1. `POST <url>/functions/v1/telegram-auth` with `{ "initData": Telegram.WebApp.initData }` → `{ access_token, expires_in: 3600, user, shop_ids }`.
2. `createClient<Database>(url, anonKey, { global: { headers: { Authorization: 'Bearer ' + access_token } } })`, then `configureDb(client)` and `startQueueSync()` from `src/lib/db.ts`. Tokens last 1 hour: call telegram-auth again (it needs fresh `initData`, reopening the Mini App provides it).
3. `create_shop`, `join_shop`, `telegram_login` are **service-role only** SQL functions. There is no Edge Function exposing shop creation/joining yet (out of scope); add a thin one, or call them from your existing server.

## Tests

```bash
npm run test:sql     # applies every migration to a throwaway Postgres, runs supabase/tests/*.test.sql
npm run test:ts      # Edge Function + offline-queue tests (node:test, no Deno or browser needed)
npm run test:all     # both, plus the pre-existing server tests
```

`test:sql` starts its own temporary Postgres cluster (needs `initdb`/`pg_ctl` from a local PostgreSQL 15+
install, e.g. `brew install postgresql@15`) and deletes it afterwards. To use an existing server instead
(for example `docker run -p 5432:5432 -e POSTGRES_PASSWORD=pw postgres:16`):

```bash
TEST_DATABASE_URL=postgresql://postgres:pw@localhost:5432/postgres npm run test:sql
```

On plain Postgres the runner first applies `tests/support/00_supabase_stub.sql` (roles `anon`/`authenticated`/
`service_role`, `auth.users`, `auth.uid()`, and Supabase's default grants). Against a real Supabase database
(`supabase start`, `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres`) it detects
`auth.uid()` and skips the stub. Tests are plain SQL (`tap.ok/is/throws` helpers), not pgTAP, so nothing needs installing.

Regenerate types after a schema change: `DATABASE_URL=… npm run types:gen` (needs the Supabase CLI).

## Money cheat-sheet

* USD `1250` = $12.50; KHR `40000` = 40,000៛. `exchange_rate 4100` = 4,100៛ per $1.
* Conversion: cents→riel = `cents × rate / 100`; riel→cents = `riel × 100 / rate`, rounded to the nearest unit.
* Reports are **per currency**. USD and KHR totals are never silently added together.
