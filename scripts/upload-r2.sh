#!/usr/bin/env bash
# Uploads the fetched photos to R2. Wrangler has no bulk upload, so this walks
# the directory one file at a time. Already-uploaded files are overwritten,
# which is harmless and makes the script safe to re-run.
#
# Usage: bash scripts/upload-r2.sh [bucket]

set -euo pipefail

BUCKET="${1:-yaarupa-images}"
DIR="$(dirname "$0")/../public/images"
export WRANGLER_HIDE_BANNER=true

if [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  echo "set CLOUDFLARE_ACCOUNT_ID to the account holding the bucket" >&2
  exit 1
fi

total=$(find "$DIR" -type f ! -name 'index.json' | wc -l | tr -d ' ')
n=0

find "$DIR" -type f ! -name 'index.json' -print0 | while IFS= read -r -d '' f; do
  name="$(basename "$f")"
  case "$name" in
    *.jpg|*.jpeg) ct="image/jpeg" ;;
    *.png) ct="image/png" ;;
    *.webp) ct="image/webp" ;;
    *) ct="application/octet-stream" ;;
  esac
  n=$((n + 1))
  printf '\r%d/%s  %-50s' "$n" "$total" "$name"
  npx wrangler r2 object put "$BUCKET/$name" \
    --file "$f" --content-type "$ct" --remote >/dev/null 2>&1 \
    || echo -e "\nFAILED: $name"
done

echo -e "\ndone"
