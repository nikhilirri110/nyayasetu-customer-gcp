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
if sys.argv[1] in ("--aws", "--aws-manual"):
    # Manual approval does not use SMTP or require provisioning a mail relay.
    if env.get("NS_MAIL_ROOT"):
        if not re.fullmatch(r"[0-9a-f]{64}",env.get("NS_MAIL_ROOT") or ""): bad.append("NS_MAIL_ROOT")
        if not re.fullmatch(r"[a-z0-9.-]+[.][a-z]{2,63}",env.get("NS_MAIL_DOMAIN") or ""): bad.append("CONSOLE_DOMAIN")
    mode=env.get("TYPE3_AWS_AI_MODE") or ("managed" if any(env.get(k) for k in ["TYPE3_AWS_AI_EMAIL","TYPE3_AWS_AI_POOL","TYPE3_AWS_AI_ENV"]) else "customer")
    if mode not in ("customer","managed_google","managed"): bad.append("TYPE3_AWS_AI_MODE")
    if mode in ("managed_google","managed"):
        for key in ["TYPE3_AWS_AI_EMAIL","TYPE3_AWS_AI_POOL"]:
            if not env.get(key) or "REPLACE" in env[key]: bad.append(key)
        if mode == "managed" and not (env.get("TYPE3_AWS_AI_ENV") or env.get("TYPE3_SOURCE_BASE_ENV_SECRET")):
            bad.append("TYPE3_SOURCE_BASE_ENV_SECRET")
if bad: sys.exit("Invalid or missing fields: "+", ".join(sorted(set(bad))))
print("Worker Compose inputs validated. Confirm the running identity and customer access separately.")
' "${2:-}"

# Optional managed AWS check uses the same env-file precedence as ns console-up.
if [[ "${2:-}" == "--aws" || "${2:-}" == "--aws-manual" ]]; then
  base="${3:-$(dirname "$(dirname "$file")")/base.env}"
  docker compose --env-file "$base" --env-file "$file" -f ../console.compose.yml config --format json | python3 -c '
import json, sys, re
env=json.load(sys.stdin)["services"]["app"]["environment"]
bad=[]
mode=env.get("TYPE3_AWS_AI_MODE") or ("managed" if any(env.get(k) for k in ["TYPE3_AWS_AI_EMAIL","TYPE3_AWS_AI_POOL","TYPE3_AWS_AI_ENV"]) else "customer")
if mode not in ("customer","managed_google","managed"): bad.append("TYPE3_AWS_AI_MODE")
if mode in ("managed_google","managed"):
    for key in ["TYPE3_AWS_AI_POOL","TYPE3_AWS_AI_EMAIL"]:
        if not (env.get(key) or "").strip() or "REPLACE" in env[key]: bad.append(key)
if sys.argv[1] == "--aws":
    bad.extend(key for key in ["SMTP_HOST","SMTP_SENDER_ADDRESS"] if not (env.get(key) or "").strip() or "REPLACE" in env[key])
    if bool(env.get("SMTP_USERNAME")) != bool(env.get("SMTP_PASSWORD")): bad.append("SMTP_USERNAME/PASSWORD")
    if not (env.get("SMTP_PORT") or "").isdigit() or not 1 <= int(env["SMTP_PORT"]) <= 65535: bad.append("SMTP_PORT")
if env.get("TYPE3_AWS_GOOGLE_SUBJECT") and not re.fullmatch(r"[0-9]{15,25}",env["TYPE3_AWS_GOOGLE_SUBJECT"]): bad.append("TYPE3_AWS_GOOGLE_SUBJECT")
if not re.fullmatch(r"https://[a-zA-Z0-9.-]+",env.get("APP_URL") or ""): bad.append("APP_URL")
if bad: sys.exit("Invalid or missing AWS onboarding settings: "+", ".join(bad))
print("AWS manual authorization inputs present. Verify the running GCE identity, customer access and any optional runtime federation separately." if sys.argv[1] == "--aws-manual" else "AWS invitation inputs present. Verify delivery and runtime federation separately.")
' "${2:-}"
fi
