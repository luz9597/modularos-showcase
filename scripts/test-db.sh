#!/usr/bin/env bash
# Runs every pgTAP file against the local stack through psql and fails on any failure.
# (supabase test db assumes the default Docker network name; this works with any.)
set -uo pipefail
cd "$(dirname "$0")/.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:24522/postgres}"
REPORT_DIR="${REPORT_DIR:-}"
psql "$DB_URL" -qAt -c 'set client_min_messages = warning; create extension if not exists pgtap with schema extensions' >/dev/null || exit 1

files=("$@")
[ ${#files[@]} -eq 0 ] && files=(supabase/tests/database/*.sql)

status=0; total=0; failed=0
for f in "${files[@]}"; do
  out=$(psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 -f "$f" 2>&1); rc=$?
  [ -n "$REPORT_DIR" ] && { mkdir -p "$REPORT_DIR"; printf '%s\n' "$out" > "$REPORT_DIR/$(basename "$f" .sql).tap"; }
  n=$(grep -cE '^ok [0-9]+' <<<"$out"); bad=$(grep -cE '^not ok [0-9]+' <<<"$out")
  total=$((total + n + bad)); failed=$((failed + bad))
  if [ $rc -ne 0 ] || [ "$bad" -gt 0 ] || grep -qE '^# Looks like|ERROR' <<<"$out"; then
    status=1; echo "FAIL $f ($n passed, $bad failed, psql exit $rc)"
    grep -E '^not ok|^#|ERROR|LINE|DETAIL|CONTEXT' <<<"$out" | head -40
  else
    echo "ok   $f ($n passed)"
  fi
done
echo "pgTAP: $((total - failed)) passed, $failed failed"
exit $status
