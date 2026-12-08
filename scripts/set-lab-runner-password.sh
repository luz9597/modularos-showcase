#!/usr/bin/env bash
# Sets the lab_runner password from LAB_RUNNER_PASSWORD (read from supabase/functions/.env
# when not exported). The password never appears in a migration, in argv or in output.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:24522/postgres}"
if [[ -z "${LAB_RUNNER_PASSWORD:-}" && -f "$ROOT/supabase/functions/.env" ]]; then
  LAB_RUNNER_PASSWORD="$(grep -E '^LAB_RUNNER_PASSWORD=' "$ROOT/supabase/functions/.env" | cut -d= -f2-)"
fi
: "${LAB_RUNNER_PASSWORD:?set LAB_RUNNER_PASSWORD or add it to supabase/functions/.env}"
export PGPW="$LAB_RUNNER_PASSWORD"
psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v pw="$PGPW" <<'SQL'
alter role lab_runner password :'pw';
SQL
echo "lab_runner password set"
