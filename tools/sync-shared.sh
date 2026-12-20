#!/bin/sh
# Copy the shared contract from backend to front-end (source of truth = backend/src/game)
cd "$(dirname "$0")/.."
for f in schema.ts protocol.ts; do
  { echo "// AUTO-COPIED from backend/src/game/$f by tools/sync-shared.sh — do not edit here"; cat backend/src/game/$f; } > front-end/lib/game/$f
done
