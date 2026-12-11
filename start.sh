#!/bin/sh
# G-Risk launcher for macOS and Linux. Run ./start.sh (or double-click start.command on a Mac).
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  G-Risk needs Node.js 22.13 or newer, which is not installed."
  echo "  Install the LTS version from https://nodejs.org (or your package manager), then run ./start.sh again."
  echo ""
  exit 1
fi

PORT="${GRISK_PORT:-4380}"
URL="http://localhost:$PORT"
( sleep 2
  if command -v open >/dev/null 2>&1; then open "$URL"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1
  fi ) &

exec node --env-file-if-exists=g-risk.env server.js
