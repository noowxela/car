#!/bin/sh
# Read-only check: is the verification server the one this run started, and does it serve this app?
# Usage: doctor.sh        (reads $VERIFY_RUN/url, $VERIFY_RUN/server.pid and $VERIFY_RUN/marker)
set -eu
RUN=${VERIFY_RUN:?set VERIFY_RUN}
url=$(cat "$RUN/url")
marker=$(cat "$RUN/marker")
port=$(printf '%s\n' "$url" | sed -n 's#.*:\([0-9][0-9]*\).*#\1#p')
[ -n "$port" ] || { echo "doctor: no port in $url"; exit 1; }
pid=$(cat "$RUN/server.pid")
kill -0 "$pid" 2>/dev/null || { echo "doctor: server pid $pid is not running"; exit 1; }
code=$(curl -s -o "$RUN/doctor.html" -w '%{http_code}' --max-time 10 "$url/") || { echo "doctor: $url did not answer"; exit 1; }
[ "$code" = 200 ] || { echo "doctor: $url returned HTTP $code"; exit 1; }
grep -qF "$marker" "$RUN/doctor.html" || { echo "doctor: $url did not serve a page containing '$marker'"; exit 1; }
listen=$(ss -ltnpH "sport = :$port" 2>/dev/null | sed -n 's/.*pid=\([0-9][0-9]*\).*/\1/p' | head -1)
[ -n "$listen" ] || { echo "doctor: nothing is listening on $port"; exit 1; }
p=$listen; ok=0
while [ -n "$p" ] && [ "$p" != 0 ] && [ "$p" != 1 ]; do
  if [ "$p" = "$pid" ]; then ok=1; break; fi
  p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
done
[ "$ok" = 1 ] || { echo "doctor: port $port is owned by pid $listen, not by this run's pid $pid"; exit 1; }
echo "doctor: ok $url pid $pid listener $listen marker '$marker'"
