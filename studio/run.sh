#!/bin/sh
# Start the studio: Python API on :8770, Next.js front on :3000.
#   ./run.sh          production build of the front
#   ./run.sh dev      front in development mode (hot reload)
set -e
cd "$(dirname "$0")"
.venv/bin/python -m app.server --port 8770 &
API=$!
trap 'kill $API 2>/dev/null' EXIT INT TERM
cd frontend
export NEXT_TELEMETRY_DISABLED=1
if [ "$1" = "dev" ]; then
  npx next dev -p 3000 -H 127.0.0.1
else
  npx next build && npx next start -p 3000 -H 127.0.0.1
fi
