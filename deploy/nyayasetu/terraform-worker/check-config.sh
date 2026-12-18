#!/usr/bin/env bash
# Run on the central VM. Never source .env as shell code or print resolved secrets.
set -euo pipefail
cd "$(dirname "$0")"
file="${1:-/opt/nyayasetu/console/.env}"
[[ -r "$file" ]] || { echo 'Missing worker configuration. Supply the actual Compose --env-file path.' >&2; exit 1; }
docker compose --env-file "$file" -f compose.yml config --quiet
docker compose --env-file "$file" -f compose.yml config --format json | python3 -c '
import json,sys,re
env=json.load(sys.stdin)["services"]["terraform-worker"]["environment"]
required=["TYPE3_WORKER_KEY","TYPE3_PB_ADMIN_EMAIL","TYPE3_PB_ADMIN_PASSWORD","TYPE3_TF_STATE_BUCKET","TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL","TYPE3_LETSENCRYPT_EMAIL","TYPE3_GIT_REF"]
bad=[k for k in required if not env.get(k) or "REPLACE" in env[k] or env[k].startswith("<")]
if len(env.get("TYPE3_WORKER_KEY","")) < 32: bad.append("TYPE3_WORKER_KEY")
if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+",env.get("TYPE3_LETSENCRYPT_EMAIL","")): bad.append("TYPE3_LETSENCRYPT_EMAIL")
if not re.fullmatch(r"(?:[1-9]|10)",str(env.get("TYPE3_MAX_ATTEMPTS","3"))): bad.append("TYPE3_MAX_ATTEMPTS")
if bad: sys.exit("Invalid or missing fields: "+", ".join(sorted(set(bad))))
print("Worker Compose inputs validated. Confirm the running identity and customer access separately.")
'
