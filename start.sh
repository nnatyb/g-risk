#!/bin/sh
# CYPHER-Risk launcher for macOS and Linux. Run ./start.sh (or double-click start.command on a Mac).
cd "$(dirname "$0")" || exit 1

# The downloads for one system contain Node.js; otherwise it must be installed.
NODE=node
[ -x ./runtime/node ] && NODE=./runtime/node

if ! command -v "$NODE" >/dev/null 2>&1; then
  echo ""
  echo "  CYPHER-Risk needs Node.js 22.13 or newer, which is not installed."
  echo "  Install the LTS version from https://nodejs.org (or your package manager), then run ./start.sh again."
  echo ""
  exit 1
fi

if ! REASON=$("$NODE" -p 1 2>&1 >/dev/null); then
  echo ""
  echo "  This system cannot run CYPHER-Risk: $REASON"
  echo "  If a library is missing, install it (on most Linux systems: libatomic), then run ./start.sh again."
  echo ""
  exit 1
fi

URL=$("$NODE" --env-file-if-exists=cypher-risk.env scripts/address.mjs)
( sleep 2
  if command -v open >/dev/null 2>&1; then open "$URL"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1
  fi ) &

exec "$NODE" --env-file-if-exists=cypher-risk.env server.js
