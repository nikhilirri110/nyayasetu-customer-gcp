#!/usr/bin/env bash
# India site only (CERT-In Directions, direction (iv)): keep the logs of every
# service for a rolling 180 days, inside India.
#
# Docker keeps only 100 MB of logs per container (docker-compose.prod.yml
# rotates them), so this runs every hour from cron and copies the new lines
# of every service (Traefik access log included) into
#   /var/log/councilgpt/<YYYY-MM-DD>/<service>-<HHMM>.log.gz
# on this server (Mumbai). Files older than LOG_RETENTION_DAYS (180) are
# deleted. With LOG_ARCHIVE_BUCKET set it also copies each file to that S3
# bucket, which must be in ap-south-1 or ap-south-2, and should have a
# lifecycle rule expiring objects after 180 days (or longer if counsel says
# a year, for DPDP).
#
#   bash deploy/in/log-archive.sh            # what cron runs
#   LOG_ARCHIVE_BUCKET=councilgpt-in-logs AWS_PROFILE=logs bash deploy/in/log-archive.sh
#
# Installed by deploy/in/setup-certin.sh. Settings come from the cron
# environment, not .env.prod. Logs carry ids, actions and timings, never
# document text (the services log no content).
set -uo pipefail

REPO="${REPO:-$HOME/councilgpt}"
DEST="${LOG_DIR:-/var/log/councilgpt}"
KEEP_DAYS="${LOG_RETENTION_DAYS:-180}"
BUCKET="${LOG_ARCHIVE_BUCKET:-}"
REGION="${LOG_ARCHIVE_REGION:-ap-south-1}"
STAMP_FILE="$DEST/.last-run"

[[ "$REGION" =~ ^ap-south-[12]$ ]] || { echo "log-archive: LOG_ARCHIVE_REGION must be in India (ap-south-1 or ap-south-2)" >&2; exit 1; }
cd "$REPO" || exit 1
mkdir -p "$DEST" && chmod 750 "$DEST"

NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
SINCE=$(cat "$STAMP_FILE" 2>/dev/null || date -u -d '-65 minutes' +%Y-%m-%dT%H:%M:%SZ)
DAY=$(date -u +%Y-%m-%d); HHMM=$(date -u +%H%M)
mkdir -p "$DEST/$DAY"

COMPOSE=(docker compose -f docker-compose.prod.yml --env-file .env.prod)
failed=0
for svc in $("${COMPOSE[@]}" ps --all --services 2>/dev/null); do
  out="$DEST/$DAY/$svc-$HHMM.log.gz"
  if "${COMPOSE[@]}" logs --no-color --timestamps --since "$SINCE" --until "$NOW" "$svc" 2>/dev/null | gzip -9 > "$out.tmp"; then
    mv "$out.tmp" "$out"
    # An hour with no lines leaves a 20-byte gzip: keep the record anyway, it shows the service was quiet.
    if [ -n "$BUCKET" ]; then
      aws s3 cp "$out" "s3://$BUCKET/$(hostname)/$DAY/$svc-$HHMM.log.gz" --region "$REGION" --only-show-errors || failed=1
    fi
  else
    rm -f "$out.tmp"; failed=1
  fi
done

# Only move the window forward when everything was written.
[ $failed = 0 ] && echo "$NOW" > "$STAMP_FILE"

# Rolling retention on this server.
find "$DEST" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??' -mtime +"$KEEP_DAYS" -exec rm -rf {} + 2>/dev/null || true
exit $failed
