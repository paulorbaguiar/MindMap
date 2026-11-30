#!/bin/bash
# Start MindMap: installs dependencies on first run, builds, starts the
# local server and opens the app in your browser. Ctrl+C to stop.
set -e
cd "$(dirname "$0")"
# Use the Node install in ~/.local/node if node isn't already on PATH.
command -v node >/dev/null 2>&1 || export PATH="$HOME/.local/node/bin:$PATH"
command -v node >/dev/null 2>&1 || { echo "Node.js not found. Install it from nodejs.org"; exit 1; }
[ -d node_modules ] || npm install
npm run build --silent
PORT="${PORT:-5180}"
(sleep 1 && open "http://localhost:$PORT") &
exec node server/server.mjs
