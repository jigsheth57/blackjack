#!/usr/bin/env bash
# Start the Blackjack game: installs dependencies on first run, builds, and serves on port 8080.
# Usage: ./start.sh [port]      (or PORT=9000 ./start.sh)
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20.19+ is required. Install it from https://nodejs.org" >&2; exit 1
fi
read -r major minor < <(node -p "process.versions.node.split('.').slice(0,2).join(' ')")
if [ "$major" -lt 20 ] || { [ "$major" -eq 20 ] && [ "$minor" -lt 19 ]; }; then
  echo "Node.js 20.19+ is required (found $(node --version))." >&2; exit 1
fi

export PORT="${1:-${PORT:-8080}}"
[ -d node_modules ] || npm install
exec npm start
