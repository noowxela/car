#!/bin/sh
# Stop only what this verification run started: its browser and its server.
# The server is identified by the pid recorded at launch, or by the listener pid that launch.sh
# recorded once it owned the port (vite preview can outlive the npx process that spawned it).
# Never deletes $VERIFY_EVIDENCE.
set -u
RUN=${VERIFY_RUN:?set VERIFY_RUN}
EVID=${VERIFY_EVIDENCE:?set VERIFY_EVIDENCE}
HERE=$(dirname "$0")
VERIFY_RUN="$RUN" VERIFY_EVIDENCE="$EVID" node "$HERE/verify-browser.mjs" stop || true
port=''
if [ -f "$RUN/server.pid" ]; then
  pid=$(cat "$RUN/server.pid")
  lpid=$(cat "$RUN/listener.pid" 2>/dev/null || echo '')
  url=$(cat "$RUN/url" 2>/dev/null || echo '')
  port=$(printf '%s\n' "$url" | sed -n 's#.*:\([0-9][0-9]*\).*#\1#p')
  listen=$(ss -ltnpH "sport = :$port" 2>/dev/null | sed -n 's/.*pid=\([0-9][0-9]*\).*/\1/p' | head -1)
  if [ -n "$listen" ]; then
    if [ "$listen" = "$pid" ] || { [ -n "$lpid" ] && [ "$listen" = "$lpid" ]; }; then
      kill "$listen" 2>/dev/null || true
      echo "cleanup: stopped listener pid $listen"
    else
      echo "cleanup: port $port is owned by pid $listen, not this run's server; leaving it alone"
    fi
  fi
  for c in $(ps -o pid= --ppid "$pid" 2>/dev/null); do kill "$c" 2>/dev/null || true; done
  kill "$pid" 2>/dev/null || true
  rm -f "$RUN/server.pid" "$RUN/listener.pid"
fi
for i in 1 2 3 4 5 6; do
  if [ -z "$port" ] || ! ss -ltnH "sport = :$port" | grep -q .; then break; fi
  sleep 0.5
done
if [ -n "$port" ] && ss -ltnH "sport = :$port" | grep -q .; then echo "cleanup: port $port is still listening"; exit 1; fi
echo "cleanup: done; evidence kept in $EVID"
ls -1 "$EVID" 2>/dev/null || true
