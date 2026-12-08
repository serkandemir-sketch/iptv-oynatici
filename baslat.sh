#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Node.js bulunamadı. https://nodejs.org adresinden kurun."; exit 1; }
( sleep 1; (command -v xdg-open >/dev/null && xdg-open http://localhost:8080) || (command -v open >/dev/null && open http://localhost:8080) ) >/dev/null 2>&1 &
exec node server.js
