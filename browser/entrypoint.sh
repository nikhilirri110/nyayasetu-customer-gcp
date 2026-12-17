#!/bin/sh
# Lisa's browser: start as root only to hand the profiles volume to pwuser
# (profiles written by older images belong to root), then drop to pwuser for
# Xvfb, Node and Chrome. Chrome runs with its own sandbox on top.
set -e
PROFILES="${BROWSER_PROFILES:-/profiles}"
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$PROFILES"
  # Only when needed: a full chown of many profiles takes a while.
  if [ "$(stat -c %U "$PROFILES")" != pwuser ] || find "$PROFILES" -maxdepth 2 ! -user pwuser | grep -q .; then
    chown -R pwuser:pwuser "$PROFILES"
  fi
  chmod 700 "$PROFILES"
  # Same environment, minus root: HOME moves to pwuser's.
  exec setpriv --reuid=pwuser --regid=pwuser --init-groups --inh-caps=-all --bounding-set=-all env HOME=/home/pwuser sh "$0"
fi
# A virtual display for the headed Chrome. (xvfb-run hung in this image, so start Xvfb directly.)
Xvfb "${DISPLAY:-:99}" -screen 0 1366x900x24 -nolisten tcp >/dev/null 2>&1 &
exec node node_modules/.bin/tsx src/index.ts
