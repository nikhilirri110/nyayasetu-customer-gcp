#!/usr/bin/env bash
# Runs ON a live server (started by deploy/ci-deploy.sh from GitHub Actions).
# Deploys one exact commit, checks it, and rolls back if it is not healthy.
#
#   bash server-deploy.sh <in|us> <commit-sha>
#
# 1. Fetch, then check .env.prod against the NEW commit's deploy/env.schema.
#    A missing or malformed variable stops here, before anything changes.
# 2. Pick services from what changed since the running commit: the app always;
#    PocketBase, the engine and voice only when their code changed (PocketBase
#    on the US site takes ~5 minutes to start, so it is left alone otherwise).
# 3. When PocketBase is about to be restarted (its migrations run at start),
#    take a PocketBase backup first (deploy/pb-api.py) and stop if it fails.
# 4. Keep the running images under a rollback tag, check out the commit
#    (detached), build while the old containers keep serving, start, and wait
#    until /login, PocketBase and /api/version (must report this commit)
#    answer over HTTPS.
# 5. If that fails, check out the previous commit and start the kept images
#    without rebuilding (it rebuilds only when an image was not kept), exit 1.
# 6. After a healthy deploy, prune dangling images and old build cache so the
#    disk does not fill (the rollback images are tagged, so they stay).
# The last line of the log is DEPLOY_EXIT=<code>.
#
# SKIP_PB_BACKUP=1 in the shell (a manual run only) skips step 3.
set -uo pipefail

SITE="$1"; SHA="$2"
REPO="$HOME/councilgpt"
COMPOSE=(docker compose -f docker-compose.prod.yml --env-file .env.prod)
cd "$REPO" || exit 1
# Where Lisa's browser is on (US), its profile is part of every deploy, so a
# full rebuild includes it and a rollback restores it.
grep -qE '^BROWSER_ENABLED=1' .env.prod && COMPOSE+=(--profile browser)

log() { echo "[$(date -u +%H:%M:%S)] $*"; }

git fetch -q origin || { log "git fetch failed"; exit 1; }
git cat-file -e "$SHA^{commit}" 2>/dev/null || { log "commit $SHA not found after fetch"; exit 1; }
PREV=$(git rev-parse HEAD)
DOMAIN=$(grep -E '^DOMAIN=' .env.prod | head -1 | cut -d= -f2- | tr -d '"'"'"' \r')
log "site=$SITE domain=$DOMAIN running=${PREV:0:7} deploying=${SHA:0:7}"

# 1. Environment, judged by the schema the new code expects.
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
git show "$SHA:deploy/env.schema" > "$tmp/env.schema" && git show "$SHA:deploy/check-env.sh" > "$tmp/check-env.sh" \
  || { log "commit has no deploy/env.schema"; exit 1; }
git show "$SHA:deploy/pb-api.py" > "$tmp/pb-api.py" 2>/dev/null || rm -f "$tmp/pb-api.py"
bash "$tmp/check-env.sh" "$SITE" .env.prod "$tmp/env.schema" || exit 3

# Refuse to deploy over local edits on the server (they would be lost).
if ! git diff --quiet || ! git diff --cached --quiet; then log "server checkout has local changes; refusing"; git status --short; exit 1; fi

# 2. Services.
services_for() {
  local changed; changed=$(git diff --name-only "$1" "$2")
  if [ "$1" = "$2" ] || grep -qE '^(docker-compose\.prod\.yml|Dockerfile\.os)$' <<<"$changed"; then echo ""; return; fi # everything
  local s="app"
  grep -qE '^infra/v5/pocketbase/' <<<"$changed" && s="$s pocketbase"
  grep -qE '^(engine/|demo/real/caselaw/|agent-worker/skills/clause-library/)' <<<"$changed" && s="$s engine"
  grep -qE '^(voice/|lib/os/(voice|phone)-tools\.ts$)' <<<"$changed" && s="$s voice"
  # Lisa's browser is only rebuilt where it is on (US).
  grep -qE '^browser/' <<<"$changed" && grep -qE '^BROWSER_ENABLED=1' .env.prod && s="$s browser"
  echo "$s"
}
SERVICES=$(services_for "$PREV" "$SHA")
log "rebuilding: ${SERVICES:-all services}"

# 3. A PocketBase backup before its migrations can run.
if [ -z "$SERVICES" ] || grep -qw pocketbase <<<"$SERVICES"; then
  if [ "${SKIP_PB_BACKUP:-}" = 1 ]; then
    log "pre-deploy backup skipped (SKIP_PB_BACKUP=1)"
  elif [ ! -f "$tmp/pb-api.py" ] || ! command -v python3 >/dev/null; then
    log "pre-deploy backup not possible (no deploy/pb-api.py or python3); continuing without one"
  elif ! python3 "$tmp/pb-api.py" health; then
    log "PocketBase is not answering on 127.0.0.1:8090; no pre-deploy backup (nothing to lose from a database that is not running)"
  else
    log "PocketBase restarts in this deploy: taking a backup first"
    python3 "$tmp/pb-api.py" --env .env.prod backup "predeploy_$(date -u +%Y%m%d_%H%M%S)_${SHA:0:7}.zip" \
      || { log "pre-deploy backup FAILED; nothing was deployed"; exit 1; }
  fi
fi

# Buildable services this deploy touches (all of them when SERVICES is empty).
built_services() {
  if [ -n "$SERVICES" ]; then echo "$SERVICES"; return; fi
  "${COMPOSE[@]}" config --services 2>/dev/null | grep -vE '^(traefik|gotenberg)$' | tr '\n' ' '
}

# 4a. Keep what is running now, so a rollback does not have to rebuild it.
KEPT=""
keep_images() {
  local svc cid img
  for svc in $(built_services); do
    cid=$("${COMPOSE[@]}" ps -q "$svc" 2>/dev/null | head -1)
    [ -n "$cid" ] || continue
    img=$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null) || continue
    docker tag "$img" "councilgpt-rollback/$svc:prev" 2>/dev/null && KEPT="$KEPT $svc"
  done
  log "kept for rollback:${KEPT:- nothing}"
}

up() { # $1 = commit. Build first (old containers keep serving), then swap.
  git checkout -q --detach "$1" \
    && GIT_COMMIT="$1" "${COMPOSE[@]}" build $SERVICES \
    && GIT_COMMIT="$1" "${COMPOSE[@]}" up -d --no-build $SERVICES
}

# 5. Back to the previous commit with the kept images; rebuild only if one is missing.
restore() {
  local svc name missing=0
  git checkout -q --detach "$PREV" || return 1
  for svc in $(built_services); do
    if grep -qw "$svc" <<<"$KEPT"; then
      # The name compose gives the image it builds for this service.
      name=$("${COMPOSE[@]}" config --format json 2>/dev/null | python3 -c "import json,sys; s=json.load(sys.stdin)['services'].get('$svc',{}); print(s.get('image') or '')" 2>/dev/null)
      [ -n "$name" ] || name="councilgpt-$svc"
      docker tag "councilgpt-rollback/$svc:prev" "$name" || missing=1
    else
      missing=1
    fi
  done
  if [ $missing = 0 ]; then
    log "rolling back with the kept images (no rebuild)"
    GIT_COMMIT="$PREV" "${COMPOSE[@]}" up -d --no-build $SERVICES
  else
    log "an image was not kept; rebuilding the previous commit"
    GIT_COMMIT="$PREV" "${COMPOSE[@]}" up -d --build $SERVICES
  fi
}

healthy() {
  local want="$1" deadline=$((SECONDS + 15 * 60)) login pb ver pattern="\"commit\":\"$1\""
  # Commits from before /api/version existed can only be checked by /login and PocketBase.
  git cat-file -e "$want:app/api/version/route.ts" 2>/dev/null || pattern=""
  while [ $SECONDS -lt $deadline ]; do
    login=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/login" || true)
    pb=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/pb/api/health" || true)
    ver=$(curl -s "https://$DOMAIN/api/version" || true)
    if [ "$login" = 200 ] && [ "$pb" = 200 ] && { [ -z "$pattern" ] || grep -q "$pattern" <<<"$ver"; }; then log "healthy: login=$login pb=$pb version=${want:0:7}"; return 0; fi
    sleep 10
  done
  log "not healthy after 15 minutes: login=$login pb=$pb version=$ver"; return 1
}

# 4b. Deploy.
keep_images
if up "$SHA" && healthy "$SHA"; then
  echo "$SHA" > "$HOME/.deployed-commit"
  log "deployed ${SHA:0:7}"
  # 6. Disk: dangling images (old builds) and build cache older than a week.
  docker image prune -f >/dev/null 2>&1 && log "pruned dangling images" || log "image prune failed (not fatal)"
  docker builder prune -f --filter until=168h >/dev/null 2>&1 || true
  exit 0
fi

# 5. Roll back.
log "deploy failed; rolling back to ${PREV:0:7}"
"${COMPOSE[@]}" ps --format '{{.Service}} {{.State}} {{.Status}}' || true
"${COMPOSE[@]}" logs --tail 40 app || true
if restore && healthy "$PREV"; then log "rolled back to ${PREV:0:7}"; else log "ROLLBACK ALSO FAILED: check the server now"; fi
exit 1
