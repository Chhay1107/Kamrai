#!/usr/bin/env bash
# B6-restore: back up the STAGING database, restore it into a throwaway local Postgres 17 cluster,
# and reconcile counts, inventory, currency totals and profit summaries. Never point this at production.
# Needs: PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE for staging (session pooler), PG17 client tools.
# Usage: BACKUP_DIR=<dir> scripts/staging-restore-rehearsal.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN=${PGBIN:-/opt/homebrew/opt/postgresql@17/bin}
BACKUP_DIR=${BACKUP_DIR:?set BACKUP_DIR}; mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"
case "${PGUSER:-}${PGHOST:-}" in *zdgejwnrcurnuvtusnzh*) echo "refusing: production project"; exit 1;; esac
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DUMP="$BACKUP_DIR/kamrai-staging-public-$STAMP.dump"; USERS="$BACKUP_DIR/kamrai-staging-auth-users-$STAMP.csv"

# 1. Backup: public data (schema lives in supabase/migrations) + the auth user ids it references.
"$PGBIN/pg_dump" -Fc --data-only -n public -f "$DUMP"
"$PGBIN/psql" -X -qAt -c "\copy (select id, email, created_at from auth.users order by id) to '$USERS' csv"
"$PGBIN/psql" -X -v ON_ERROR_STOP=1 -f scripts/reconcile.sql > "$BACKUP_DIR/source-$STAMP.txt"
echo "backup: $(basename "$DUMP") ($(du -h "$DUMP" | cut -f1)), $(wc -l < "$USERS" | tr -d ' ') auth users, last migration $(ls supabase/migrations | tail -1)"

# 2. Restore into an isolated local cluster: stub Supabase roles/auth, apply migrations, load data.
WORK=$(mktemp -d); PORT=54339; export LC_ALL=C
trap '"$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
"$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust --locale=C -E UTF8 >/dev/null
"$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/pg.log" -w start >/dev/null
L="$PGBIN/psql -X -v ON_ERROR_STOP=1 -qAt -h $WORK -p $PORT -U postgres -d postgres"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE
$L -f supabase/tests/support/00_supabase_stub.sql >/dev/null
for f in supabase/migrations/*.sql; do $L -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; exit 1; }; done
$L -c "truncate $($L -c "select string_agg(format('public.%I', tablename), ',') from pg_tables where schemaname = 'public'") cascade"
$L -c "\copy auth.users (id, email, created_at) from '$USERS' csv"
"$PGBIN/pg_restore" --data-only --disable-triggers --no-owner -h "$WORK" -p "$PORT" -U postgres -d postgres "$DUMP"

# 3. Reconcile.
$L -f scripts/reconcile.sql > "$BACKUP_DIR/restored-$STAMP.txt"
if diff -u "$BACKUP_DIR/source-$STAMP.txt" "$BACKUP_DIR/restored-$STAMP.txt"; then
  echo "RESTORE OK: $(grep -c '' "$BACKUP_DIR/source-$STAMP.txt") reconciliation lines identical"
  grep -E "^(sales|expenses|ledger_mismatch|auth_users)" "$BACKUP_DIR/restored-$STAMP.txt"
else echo "RESTORE MISMATCH"; exit 1; fi
