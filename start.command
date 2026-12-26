#!/bin/bash
# Mac: double-click this file to start the app. Linux: run ./start.command
cd "$(dirname "$0")" || exit 1
[ -f app/scripts/start.js ] && cd app
# The app that people download has its own Node.js inside. A copy of the code uses the one of the computer.
node=node
[ -x node/node ] && node=node/node
if ! command -v "$node" >/dev/null; then
  printf '\n  The app needs Node.js, a free program. Its download page opens now.\n  Install it with the standard choices. Then open this file again.\n\n'
  [ -n "$1" ] || open https://nodejs.org/en/download 2>/dev/null || xdg-open https://nodejs.org/en/download 2>/dev/null
  exit 1
fi
exec "$node" scripts/start.js "$@"
