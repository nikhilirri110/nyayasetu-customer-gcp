#!/usr/bin/env bash
# Manual fallback. The normal path is merging into matter-os-in / matter-os-us
# (GitHub Actions, with env checks and rollback; see docs/v5/DEPLOY.md).
#
# Deploy the pushed v5-matter-os branch to the live sites.
#
#   bash scripts/deploy-sites.sh            # both: India and US
#   bash scripts/deploy-sites.sh in         # India only (app.in.councilgpt.com)
#   bash scripts/deploy-sites.sh us         # US only    (app.us.councilgpt.com)
#   SERVICES="pocketbase" bash scripts/deploy-sites.sh   # rebuild only some services
#
# Each server pulls the branch and rebuilds in the background (detached, so a
# dropped SSH connection cannot stop it), logging to ~/deploy.log, which ends
# with DEPLOY_EXIT=<code>. This script waits for that line on every server,
# then checks the sign-in page and PocketBase over HTTPS.
set -euo pipefail

KEY="${DEPLOY_KEY:-$HOME/.ssh/councilgpt_pilot}"
BRANCH=v5-matter-os
SERVICES="${SERVICES:-}"
case "${1:-both}" in
  in) SITES=(in) ;;
  us) SITES=(us) ;;
  both) SITES=(in us) ;;
  *) echo "usage: $0 [in|us|both]" >&2; exit 2 ;;
esac

ssh_to() { ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=30 "ubuntu@app.$1.councilgpt.com" "$2"; }

# Only pushed commits reach the servers.
git fetch -q origin "$BRANCH"
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse "origin/$BRANCH")
if [ "$LOCAL" != "$REMOTE" ]; then
  echo "Local HEAD ($(git rev-parse --short HEAD)) is not origin/$BRANCH ($(git rev-parse --short "origin/$BRANCH")). Push first." >&2
  exit 1
fi
echo "Deploying $(git log -1 --format='%h %s') to: ${SITES[*]}"

for s in "${SITES[@]}"; do
  ssh_to "$s" "cd ~/councilgpt && git checkout -q $BRANCH && setsid nohup bash -c 'git pull --ff-only && docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build $SERVICES; echo DEPLOY_EXIT=\$?' > ~/deploy.log 2>&1 < /dev/null &"
  echo "  $s: started"
done

# Wait for every server (a full rebuild takes 5 to 15 minutes).
declare -A done_at=()
ndone=0
deadline=$((SECONDS + 45 * 60))
while [ $ndone -lt ${#SITES[@]} ]; do
  [ $SECONDS -gt $deadline ] && { echo "Timed out waiting. Check ~/deploy.log on the servers." >&2; exit 1; }
  sleep 20
  for s in "${SITES[@]}"; do
    [ -n "${done_at[$s]:-}" ] && continue
    last=$(ssh_to "$s" "tail -1 ~/deploy.log" 2>/dev/null || true)
    case "$last" in DEPLOY_EXIT=*) done_at[$s]="${last#DEPLOY_EXIT=}"; ndone=$((ndone + 1)); echo "  $s: build finished (exit ${done_at[$s]})" ;; esac
  done
done

fail=0
for s in "${SITES[@]}"; do
  host="app.$s.councilgpt.com"
  rev=$(ssh_to "$s" "cd ~/councilgpt && git rev-parse --short HEAD")
  sleep 5
  login=$(curl -s -o /dev/null -w '%{http_code}' "https://$host/login")
  pb=$(curl -s -o /dev/null -w '%{http_code}' "https://$host/pb/api/health")
  echo "  $s: exit=${done_at[$s]} commit=$rev login=$login pb=$pb"
  if [ "${done_at[$s]}" != 0 ] || [ "$login" != 200 ] || [ "$pb" != 200 ]; then
    fail=1
    echo "  $s: last lines of ~/deploy.log:"; ssh_to "$s" "tail -20 ~/deploy.log" | sed 's/^/    /'
  fi
done
exit $fail
