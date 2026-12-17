#!/usr/bin/env bash
# Local CouncilGPT OS (v5) backend for phone app development, without Docker.
# Runs PocketBase (pinned release binary), the Lisa engine and the Next app on
# this machine, and seeds the demo firm (Ashford Keane LLP) the first time.
#
#   os-mobile/tool/dev-backend.sh start     start everything (seeds on first run)
#   os-mobile/tool/dev-backend.sh stop      stop everything
#   os-mobile/tool/dev-backend.sh status    what is running, and health
#   os-mobile/tool/dev-backend.sh seed      re-run the demo seed (idempotent)
#   os-mobile/tool/dev-backend.sh restart   stop, then start
#
# Everything it writes lives in os-mobile/.dev/ (git-ignored): the PocketBase
# binary, pb_data, logs/, pids/ and backend.env (ports and local passwords;
# edit it to change them). Local only: PocketBase listens on 127.0.0.1.
set -euo pipefail

TOOL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$TOOL_DIR/../.." && pwd)"
DEV="$ROOT/os-mobile/.dev"
LOGS="$DEV/logs"
PIDS="$DEV/pids"
ENV_FILE="$DEV/backend.env"
PB_INFRA="$ROOT/infra/v5/pocketbase"

mkdir -p "$LOGS" "$PIDS"

if [ ! -f "$ENV_FILE" ]; then
  cat >"$ENV_FILE" <<'EOF'
# Local settings for os-mobile/tool/dev-backend.sh (git-ignored).
PB_PORT=8091
APP_PORT=3100
ENGINE_PORT=8787
# 127.0.0.1 serves the iOS Simulator and the Android emulator (10.0.2.2).
# 0.0.0.0 also lets a phone on this network reach the app (and only the app).
APP_HOST=127.0.0.1
PB_ADMIN_EMAIL=admin@councilgpt.local
PB_ADMIN_PASSWORD=councilgpt-local-admin
DEMO_PASSWORD=councilgpt-demo
COUNTRY_CODE=US
EOF
fi
# shellcheck disable=SC1090
set -a; . "$ENV_FILE"; set +a

PB_VERSION="$(sed -n 's/^ARG PB_VERSION=//p' "$PB_INFRA/Dockerfile" | head -n1)"
PB_DIR="$DEV/pocketbase-$PB_VERSION"
PB_BIN="$PB_DIR/pocketbase"
PB_URL="http://127.0.0.1:$PB_PORT"
APP_URL_LOCAL="http://localhost:$APP_PORT"
ENGINE_URL_LOCAL="http://127.0.0.1:$ENGINE_PORT"

say() { printf '%s\n' "$*"; }
die() { printf 'dev-backend: %s\n' "$*" >&2; exit 1; }

# ── PocketBase binary: the release pinned in infra/v5/pocketbase/Dockerfile ──
ensure_pocketbase() {
  [ -x "$PB_BIN" ] && return 0
  [ -n "$PB_VERSION" ] || die "could not read PB_VERSION from $PB_INFRA/Dockerfile"
  local arch
  case "$(uname -m)" in
    arm64|aarch64) arch=arm64 ;;
    x86_64) arch=amd64 ;;
    *) die "unsupported CPU $(uname -m)" ;;
  esac
  local os; os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  local zip="pocketbase_${PB_VERSION}_${os}_${arch}.zip"
  local base="https://github.com/pocketbase/pocketbase/releases/download/v$PB_VERSION"
  local dl="$DEV/dl-$PB_VERSION"
  rm -rf "$dl"; mkdir -p "$dl"
  say "Downloading PocketBase $PB_VERSION ($os $arch)"
  curl -fsSL -o "$dl/$zip" "$base/$zip"
  curl -fsSL -o "$dl/checksums.txt" "$base/checksums.txt"
  local want got
  want="$(awk -v f="$zip" '$2 == f { print $1 }' "$dl/checksums.txt")"
  got="$(shasum -a 256 "$dl/$zip" | awk '{ print $1 }')"
  [ -n "$want" ] || die "$zip is not listed in the release checksums"
  [ "$want" = "$got" ] || die "checksum mismatch for $zip (want $want, got $got)"
  say "Checksum verified ($got)"
  rm -rf "$PB_DIR"; mkdir -p "$PB_DIR"
  unzip -q "$dl/$zip" -d "$PB_DIR"
  chmod +x "$PB_BIN"
  rm -rf "$dl"
}

# ── Process bookkeeping ──────────────────────────────────────────────────────
pid_of() { [ -f "$PIDS/$1.pid" ] && cat "$PIDS/$1.pid" || true; }
# Running, and still ours: after a reboot the pid may belong to something else.
alive() { local p; p="$(pid_of "$1")"; [ -n "$p" ] && ps -o command= -p "$p" 2>/dev/null | grep -qF "$ROOT/"; }
port_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

# Start a command in its own process group (set -m), so stop can end its children too.
launch() {
  local name="$1"; shift
  if alive "$name"; then say "$name already running (pid $(pid_of "$name"))"; return 0; fi
  printf '\n== %s started %s ==\n' "$name" "$(date '+%Y-%m-%d %H:%M:%S')" >>"$LOGS/$name.log"
  set -m
  nohup "$@" >>"$LOGS/$name.log" 2>&1 </dev/null &
  local pid=$!
  set +m
  echo "$pid" >"$PIDS/$name.pid"
  say "$name started (pid $pid, log os-mobile/.dev/logs/$name.log)"
}

wait_for() { # name url seconds
  local name="$1" url="$2" secs="$3" i=0 code
  while [ "$i" -lt "$secs" ]; do
    # Any answer below 500 means it is serving (the app's probe answers 401 without a session).
    code="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$url" || true)"
    if [ "$code" -ge 100 ] 2>/dev/null && [ "$code" -lt 500 ]; then return 0; fi
    alive "$name" || die "$name exited; see os-mobile/.dev/logs/$name.log"
    sleep 1; i=$((i + 1))
  done
  die "$name did not answer at $url within ${secs}s; see os-mobile/.dev/logs/$name.log"
}

stop_one() {
  local name="$1" p
  p="$(pid_of "$name")"
  if alive "$name"; then
    kill -TERM -- "-$p" 2>/dev/null || kill -TERM "$p" 2>/dev/null || true
    local i=0
    while kill -0 "$p" 2>/dev/null && [ "$i" -lt 15 ]; do sleep 1; i=$((i + 1)); done
    kill -KILL -- "-$p" 2>/dev/null || true
    say "$name stopped"
  else
    say "$name not running"
  fi
  rm -f "$PIDS/$name.pid"
}

# ── Services ─────────────────────────────────────────────────────────────────
start_pocketbase() {
  ensure_pocketbase
  if alive pocketbase; then say "pocketbase already running (pid $(pid_of pocketbase))"; return 0; fi
  port_busy "$PB_PORT" && die "port $PB_PORT is in use by another process"
  # Same steps as infra/v5/pocketbase/entrypoint.sh. No S3_* here: files stay in pb_data/storage.
  "$PB_BIN" migrate up --dir="$DEV/pb_data" --migrationsDir="$PB_INFRA/pb_migrations" >>"$LOGS/pocketbase.log" 2>&1 \
    || die "migrations failed; see os-mobile/.dev/logs/pocketbase.log"
  "$PB_BIN" superuser upsert "$PB_ADMIN_EMAIL" "$PB_ADMIN_PASSWORD" --dir="$DEV/pb_data" >>"$LOGS/pocketbase.log" 2>&1 \
    || die "could not create the PocketBase superuser; see os-mobile/.dev/logs/pocketbase.log"
  # --automigrate=false: an admin UI schema edit must not write migration files into the repo.
  # --hooksWatch=false: macOS file events restarted it mid-seed with no file changed.
  (cd "$DEV" && launch pocketbase env -u S3_BUCKET -u S3_ENDPOINT -u S3_ACCESS_KEY -u S3_SECRET \
    "$PB_BIN" serve --http="127.0.0.1:$PB_PORT" --dir="$DEV/pb_data" --automigrate=false --hooksWatch=false \
    --migrationsDir="$PB_INFRA/pb_migrations" --hooksDir="$PB_INFRA/pb_hooks")
  wait_for pocketbase "$PB_URL/api/health" 30
}

start_engine() {
  port_busy "$ENGINE_PORT" && ! alive engine && die "port $ENGINE_PORT is in use by another process"
  (cd "$ROOT/engine" && launch engine env OS_PB_URL="$PB_URL" OS_PB_ADMIN_EMAIL="$PB_ADMIN_EMAIL" \
    OS_PB_ADMIN_PASSWORD="$PB_ADMIN_PASSWORD" ENGINE_PORT="$ENGINE_PORT" COUNTRY_CODE="$COUNTRY_CODE" \
    "$ROOT/engine/node_modules/.bin/tsx" src/index.ts)
  wait_for engine "$ENGINE_URL_LOCAL/healthz" 60
}

start_app() {
  port_busy "$APP_PORT" && ! alive app && die "port $APP_PORT is in use by another process"
  # The settings docker-compose.v5.yml gives the app container, pointed at this machine.
  # next dev also reads the repo's .env, which points the legacy routes at hosted
  # PocketBase with an admin token. Set here, these win over .env (an empty value
  # counts as set), so this process never reaches hosted data or services.
  (cd "$ROOT" && launch app env OS_PB_URL="$PB_URL" OS_PB_ADMIN_EMAIL="$PB_ADMIN_EMAIL" \
    OS_PB_ADMIN_PASSWORD="$PB_ADMIN_PASSWORD" NEXT_PUBLIC_OS_PB_URL=/pb ENGINE_URL="$ENGINE_URL_LOCAL" \
    COUNTRY_CODE="$COUNTRY_CODE" APP_URL="$APP_URL_LOCAL" VOICE_WS_URL=/voice/ws VOICE_SECRET=local-dev-voice-secret \
    NEXT_PUBLIC_POCKETBASE_URL="$PB_URL" POCKETBASE_ADMIN_TOKEN= NEXT_PUBLIC_APP_URL="$APP_URL_LOCAL" \
    WORKFLOW_HOST= AGENT_WORKER_URL= NEXT_PUBLIC_COLLAB_URL= GOOGLE_CLOUD_PROJECT= OPENAI_API_KEY= GEMINI_API_KEY= \
    "$ROOT/node_modules/.bin/next" dev --turbopack -p "$APP_PORT" -H "$APP_HOST")
  # The first request compiles the route; give it time.
  wait_for app "$APP_URL_LOCAL/api/os/deployment" 180
}

seed() {
  say "Seeding the demo firm (engine/scripts/seed.ts)"
  (cd "$ROOT/engine" && OS_PB_URL="$PB_URL" OS_PB_ADMIN_EMAIL="$PB_ADMIN_EMAIL" OS_PB_ADMIN_PASSWORD="$PB_ADMIN_PASSWORD" \
    DEMO_PASSWORD="$DEMO_PASSWORD" "$ROOT/engine/node_modules/.bin/tsx" scripts/seed.ts) >>"$LOGS/seed.log" 2>&1 \
    || die "seed failed; see os-mobile/.dev/logs/seed.log"
  PB_URL="$PB_URL" node "$ROOT/scripts/demo-features.mjs" >>"$LOGS/seed.log" 2>&1 || die "demo-features failed; see os-mobile/.dev/logs/seed.log"
  PB_URL="$PB_URL" node "$TOOL_DIR/seed-extras.mjs" >>"$LOGS/seed.log" 2>&1 || die "seed-extras failed; see os-mobile/.dev/logs/seed.log"
  date >"$DEV/seeded"
  say "Seeded. Sign in as j.smith@ashfordkeane.com / $DEMO_PASSWORD"
}

health() { # label url
  local code
  code="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$2" || true)"
  [ "$code" = "000" ] && code="down"
  printf '  %-11s %-8s %s\n' "$1" "$code" "$2"
}

status() {
  for n in pocketbase engine app; do
    if alive "$n"; then say "$n: running (pid $(pid_of "$n"))"; else say "$n: stopped"; fi
  done
  say "Health (HTTP status):"
  health pocketbase "$PB_URL/api/health"
  health engine "$ENGINE_URL_LOCAL/healthz"
  health app "$APP_URL_LOCAL/api/os/deployment"
}

start() {
  start_pocketbase
  [ -f "$DEV/seeded" ] || seed
  start_engine
  start_app
  say ""
  say "Backend is up."
  say "  App (iOS Simulator):     $APP_URL_LOCAL"
  say "  App (Android emulator):  http://10.0.2.2:$APP_PORT"
  say "  PocketBase admin:        $PB_URL/_/  ($PB_ADMIN_EMAIL)"
  say "  Engine:                  $ENGINE_URL_LOCAL/healthz"
  say "  Demo sign-in:            j.smith@ashfordkeane.com / $DEMO_PASSWORD"
  say "  Stop with:               os-mobile/tool/dev-backend.sh stop"
}

stop() {
  stop_one app
  stop_one engine
  stop_one pocketbase
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) status ;;
  seed) alive pocketbase || die "PocketBase is not running; run start first"; seed ;;
  *) say "usage: $0 start|stop|restart|status|seed"; exit 2 ;;
esac
