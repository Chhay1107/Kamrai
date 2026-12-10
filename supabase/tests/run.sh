#!/usr/bin/env bash
# Applies supabase/migrations to a throwaway database and runs every supabase/tests/*.test.sql.
#   TEST_DATABASE_URL=postgres://... ./supabase/tests/run.sh   -> use that server (needs CREATEDB; makes a temp db)
#   ./supabase/tests/run.sh                                   -> start a temporary local Postgres cluster
# Exit code is non-zero if any migration fails or any test prints "not ok".
set -uo pipefail
cd "$(dirname "$0")/../.."
ROOT=$PWD
WORK=$(mktemp -d)
CLUSTER_PID=""
cleanup() {
  [ -n "$CLUSTER_PID" ] && "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1
  rm -rf "$WORK"
}
trap cleanup EXIT

if [ -n "${TEST_DATABASE_URL:-}" ]; then
  ADMIN_URL=$TEST_DATABASE_URL
else
  PGBIN=${PGBIN:-$(dirname "$(command -v initdb || ls /opt/homebrew/opt/postgresql@*/bin/initdb /usr/lib/postgresql/*/bin/initdb 2>/dev/null | tail -1)")}
  PORT=${PGPORT:-54329}; export LC_ALL=C
  "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust --locale=C -E UTF8 >/dev/null || exit 1
  "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/pg.log" -w start >/dev/null || { cat "$WORK/pg.log"; exit 1; }
  CLUSTER_PID=1
  ADMIN_URL="postgresql://postgres@/postgres?host=$WORK&port=$PORT"
fi

DB=kamrai_test_$$
psql "$ADMIN_URL" -qAt -c "create database $DB" || exit 1
# Build the URL for the new database.
URL=$(sed -E "s#/[^/?]*(\\?|\$)#/$DB\\1#" <<<"$ADMIN_URL")
P="psql $URL -X -v ON_ERROR_STOP=1 -qAt"
trap 'psql "$ADMIN_URL" -qAt -c "drop database if exists '$DB' with (force)" >/dev/null 2>&1; cleanup' EXIT

if [ "$($P -c "select to_regprocedure('auth.uid()') is not null")" != "t" ]; then
  echo "# plain Postgres detected: applying Supabase stub"
  $P -f supabase/tests/support/00_supabase_stub.sql || exit 1
fi
for f in supabase/migrations/*.sql; do
  echo "# migration $(basename "$f")"
  $P -f "$f" 2>&1 | grep -v '^$' || true
  [ "${PIPESTATUS[0]}" -eq 0 ] || { echo "MIGRATION FAILED: $f"; exit 1; }
done
$P -f supabase/tests/support/tap.sql || exit 1

pass=0; fail=0; failed_files=0
for t in supabase/tests/*.test.sql; do
  echo "# --- $(basename "$t")"
  out=$($P -f "$t" 2>&1); rc=$?
  echo "$out"
  p=$(grep -c '^ok - ' <<<"$out"); f=$(grep -c '^not ok - ' <<<"$out")
  pass=$((pass+p)); fail=$((fail+f))
  [ $rc -ne 0 ] && { echo "not ok - $(basename "$t") aborted with an SQL error"; failed_files=$((failed_files+1)); }
done
echo "# ========================================"
echo "# SQL tests: $pass passed, $fail failed, $failed_files file(s) aborted"
[ "$fail" -eq 0 ] && [ "$failed_files" -eq 0 ]
