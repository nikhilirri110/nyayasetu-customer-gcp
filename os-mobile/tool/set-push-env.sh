#!/usr/bin/env bash
# Put the phone-app settings into a live site's ~/councilgpt/.env.prod.
# Run from a machine that can SSH to the site as ubuntu.
#
#   os-mobile/tool/set-push-env.sh in  ~/councilgpt-os-push-sa.json
#   os-mobile/tool/set-push-env.sh us  ~/councilgpt-os-push-sa.json
#
# Sets FCM_PROJECT_ID, FCM_SERVICE_ACCOUNT_JSON (single-quoted, one line),
# IOS_TEAM_ID and ANDROID_CERT_SHA256, keeps a dated backup of .env.prod,
# then runs deploy/check-env.sh (names only, never values). The settings take
# effect on the next deploy of that site.
set -euo pipefail

site="${1:-}"; key="${2:-}"
[[ "$site" == "in" || "$site" == "us" ]] || { echo "usage: $0 in|us <service-account.json>"; exit 2; }
[[ -f "$key" ]] || { echo "service account file not found: $key"; exit 2; }

# Upload certificate of the Play upload key (os-mobile/RELEASE.md). Add the Play
# app-signing fingerprint here, comma separated, after the first Play upload.
ANDROID_CERT_SHA256="${ANDROID_CERT_SHA256:-AB:01:CB:F0:51:20:0E:0D:4A:4E:03:D6:53:FC:06:C9:EB:53:B2:49:A6:1F:AB:61:3A:31:9F:2E:46:F3:3E:44}"
IOS_TEAM_ID="${IOS_TEAM_ID:-NX95VBS9WK}"
FCM_PROJECT_ID="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["project_id"])' "$key")"
SA_ONE_LINE="$(python3 -c 'import json,sys;print(json.dumps(json.load(open(sys.argv[1])),separators=(",",":")))' "$key")"
case "$SA_ONE_LINE" in *"'"*) echo "service account JSON contains a single quote; refusing"; exit 1;; esac

host="app.${site}.councilgpt.com"
echo "Updating ${host} (values are not printed)"
{
  printf 'FCM_PROJECT_ID=%s\n' "$FCM_PROJECT_ID"
  printf "FCM_SERVICE_ACCOUNT_JSON='%s'\n" "$SA_ONE_LINE"
  printf 'IOS_TEAM_ID=%s\n' "$IOS_TEAM_ID"
  printf 'ANDROID_CERT_SHA256=%s\n' "$ANDROID_CERT_SHA256"
} | ssh "ubuntu@${host}" 'set -euo pipefail
  cd ~/councilgpt
  cp -p .env.prod ".env.prod.bak.$(date +%Y%m%d%H%M%S)"
  new=$(cat)
  grep -vE "^(FCM_PROJECT_ID|FCM_SERVICE_ACCOUNT_JSON|IOS_TEAM_ID|ANDROID_CERT_SHA256)=" .env.prod > .env.prod.tmp || true
  printf "%s\n" "$new" >> .env.prod.tmp
  chmod 600 .env.prod.tmp && mv .env.prod.tmp .env.prod
  bash deploy/check-env.sh '"$site"''
echo "Done. Redeploy ${site} (Actions, Deploy site, Run workflow) for push to start."
