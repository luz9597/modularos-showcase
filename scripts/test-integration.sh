#!/usr/bin/env bash
# Runs the Vitest integration suite against the local stack (DB, PostgREST, Edge Functions).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a
eval "$(npx --yes supabase@3.5.0 status -o env 2>/dev/null | grep -E '^(API_URL|DB_URL|PUBLISHABLE_KEY|FUNCTIONS_URL)=')"
. supabase/functions/.env
set +a
# The lab_runner password lives only in functions/.env; make sure the role has it.
scripts/set-lab-runner-password.sh >/dev/null
exec npx vitest run tests/integration "$@"
