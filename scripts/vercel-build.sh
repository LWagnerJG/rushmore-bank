#!/usr/bin/env bash
# Vercel preview build with retries for intermittent next/font Turbopack flakes.
set -euo pipefail

ok=0
for attempt in 1 2 3; do
  echo "next build attempt ${attempt}…"
  rm -rf .next
  if npx next build; then
    ok=1
    break
  fi
  echo "next build attempt ${attempt} failed."
  sleep 8
done

if [ "$ok" != "1" ]; then
  echo "next build failed after 3 attempts."
  exit 1
fi
