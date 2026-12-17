#!/usr/bin/env bash
# Check a site's .env.prod against deploy/env.schema. Prints variable NAMES
# only, never values, so it is safe in CI logs and deploy logs.
#
#   bash deploy/check-env.sh <in|us> [env-file] [schema-file]
#
# Exit 0 when every required variable is present and well formed (warnings
# for unknown names are allowed), 1 otherwise. Run on each server before a
# deploy touches anything (deploy/server-deploy.sh does this).
set -uo pipefail

SITE="${1:-}"
ENV_FILE="${2:-.env.prod}"
SCHEMA="${3:-$(dirname "$0")/env.schema}"
case "$SITE" in in|us) ;; *) echo "usage: $0 <in|us> [env-file] [schema-file]" >&2; exit 2 ;; esac
[ -f "$ENV_FILE" ] || { echo "env: $ENV_FILE not found" >&2; exit 1; }
[ -f "$SCHEMA" ] || { echo "env: schema $SCHEMA not found" >&2; exit 1; }

# Read the env file without sourcing it (values may hold $, quotes, spaces).
declare -A val=()
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
  [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
  k="${BASH_REMATCH[2]}"; v="${BASH_REMATCH[3]}"
  if [[ "$v" =~ ^\"(.*)\"[[:space:]]*$ ]] || [[ "$v" =~ ^\'(.*)\'[[:space:]]*$ ]]; then v="${BASH_REMATCH[1]}"; fi
  val[$k]="$v"
done < "$ENV_FILE"

errors=0; warnings=0
declare -A known=()
while read -r name sites need rule; do
  [[ -z "${name:-}" || "$name" == \#* ]] && continue
  known[$name]=1
  [[ ",$sites," == *",$SITE,"* ]] || continue
  [ "$need" = auto ] && continue
  v="${val[$name]:-}"
  if [ -z "$v" ]; then
    if [ "$need" = required ]; then echo "  missing:  $name"; errors=$((errors + 1)); fi
    continue
  fi
  if [ "$rule" != - ] && ! [[ "$v" =~ $rule ]]; then
    if [ "$need" = required ]; then
      echo "  invalid:  $name (expected $rule)"; errors=$((errors + 1))
    else
      echo "  invalid:  $name (optional, expected $rule)"; errors=$((errors + 1))
    fi
  fi
done < "$SCHEMA"

for k in "${!val[@]}"; do
  [ -n "${known[$k]:-}" ] || { echo "  unknown:  $k (not in deploy/env.schema; typo or stale?)"; warnings=$((warnings + 1)); }
done

# The Google service account key the app, engine and voice mount.
key_file="${val[GCP_KEY_FILE]:-./.secrets/gcp.json}"
key_path="$key_file"; [[ "$key_path" = /* ]] || key_path="$(dirname "$ENV_FILE")/$key_file"
if [ ! -s "$key_path" ]; then echo "  missing:  GCP key file $key_file"; errors=$((errors + 1));
elif ! grep -q '"type": *"service_account"' "$key_path"; then echo "  invalid:  GCP key file $key_file (not a service account key)"; errors=$((errors + 1)); fi

if [ $errors -gt 0 ]; then
  echo "env ($SITE): $errors problem(s), $warnings warning(s). Fix .env.prod on the server; nothing was deployed."
  exit 1
fi
if [ $warnings -gt 0 ]; then echo "env ($SITE): ok, $warnings warning(s)"; else echo "env ($SITE): ok"; fi
