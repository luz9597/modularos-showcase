#!/usr/bin/env bash
# Uploads the demo images to the private demo-assets bucket (local stack by default).
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${API_URL:-}" ] || [ -z "${SECRET_KEY:-}" ]; then
  eval "$(npx --yes supabase@3.5.0 status -o env 2>/dev/null | grep -E '^(API_URL|SECRET_KEY)=')"
fi
for f in assets/demo-photos/*.webp; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API_URL/storage/v1/object/demo-assets/demo/$(basename "$f")" \
    -H "apikey: $SECRET_KEY" -H "Authorization: Bearer $SECRET_KEY" -H "x-upsert: true" -H "Content-Type: image/webp" \
    --data-binary @"$f")
  [ "$code" = "200" ] || { echo "upload failed for $f ($code)"; exit 1; }
done
echo "uploaded $(ls assets/demo-photos/*.webp | wc -l) images"
