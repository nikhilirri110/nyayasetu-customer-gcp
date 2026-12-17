#!/usr/bin/env bash
# Runs in GitHub Actions: start deploy/server-deploy.sh on one site's server,
# detached (a dropped SSH connection cannot stop it), then follow its log
# until DEPLOY_EXIT. Needs DEPLOY_SSH_KEY and DEPLOY_KNOWN_HOSTS for the site.
#
#   bash deploy/ci-deploy.sh <in|us> <commit-sha>
set -euo pipefail
SITE="$1"; SHA="$2"
HOST="app.$SITE.councilgpt.com"

mkdir -p ~/.ssh && chmod 700 ~/.ssh
printf '%s\n' "$DEPLOY_SSH_KEY" > ~/.ssh/deploy_key && chmod 600 ~/.ssh/deploy_key
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > ~/.ssh/known_hosts
ssh_to() { ssh -i ~/.ssh/deploy_key -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=20 -o ServerAliveInterval=30 "ubuntu@$HOST" "$@"; }

# The server runs the deploy script from the commit being deployed.
ssh_to "cd ~/councilgpt && git fetch -q origin && git show $SHA:deploy/server-deploy.sh > ~/server-deploy.sh && : > ~/deploy.log && setsid nohup bash -c 'bash ~/server-deploy.sh $SITE $SHA; echo DEPLOY_EXIT=\$?' >> ~/deploy.log 2>&1 < /dev/null &"
echo "Started on $HOST: $SHA"

shown=0
deadline=$((SECONDS + 50 * 60))
while [ $SECONDS -lt $deadline ]; do
  sleep 15
  out=$(ssh_to "cat ~/deploy.log" 2>/dev/null || true)
  total=$(printf '%s\n' "$out" | wc -l)
  if [ "$total" -gt "$shown" ]; then printf '%s\n' "$out" | tail -n +$((shown + 1)) | grep -vE '^ *#[0-9]+ ' || true; shown=$total; fi
  code=$(printf '%s\n' "$out" | sed -n 's/^DEPLOY_EXIT=//p' | tail -1)
  [ -n "$code" ] && exit "$code"
done
echo "Timed out after 50 minutes; see ~/deploy.log on $HOST" >&2
exit 1
