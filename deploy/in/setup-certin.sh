#!/usr/bin/env bash
# India site only: one-time CERT-In setup on app.in.councilgpt.com. Run by the
# owner over SSH, never by the deploy:
#
#   cd ~/councilgpt && sudo bash deploy/in/setup-certin.sh            # shows what it would do
#   cd ~/councilgpt && sudo bash deploy/in/setup-certin.sh --apply    # does it
#
# 1. Time: chrony syncs only to the NIC and NPL NTP servers; timezone Asia/Kolkata.
# 2. Host logs: systemd journal kept 180 days (capped at 4 GB).
# 3. Service logs: deploy/in/log-archive.sh every hour from the ubuntu user's
#    crontab, 180 days kept in /var/log/councilgpt (and in an India S3 bucket
#    when LOG_ARCHIVE_BUCKET is set in that crontab line).
# Re-running is safe.
set -euo pipefail
APPLY="${1:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
RUN_AS="${SUDO_USER:-ubuntu}"

[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }
grep -qE '^COUNTRY_CODE=IN' "$REPO/.env.prod" 2>/dev/null || { echo "this is not the India site (.env.prod COUNTRY_CODE is not IN); stopping" >&2; exit 1; }

do_() { echo "+ $*"; if [ "$APPLY" = --apply ]; then "$@"; fi; }

echo "== time (NIC / NPL)"
do_ apt-get install -y chrony
do_ mkdir -p /etc/chrony/sources.d
do_ install -m 644 "$HERE/chrony-certin.conf" /etc/chrony/sources.d/certin.sources
# Ubuntu's default pool lines: comment them out so only NIC and NPL are used.
do_ sed -i -E 's/^(pool |server )/# certin: \1/' /etc/chrony/chrony.conf
do_ timedatectl set-timezone Asia/Kolkata
do_ systemctl restart chrony

echo "== host logs: 180 days"
do_ mkdir -p /etc/systemd/journald.conf.d
if [ "$APPLY" = --apply ]; then
  printf '[Journal]\nStorage=persistent\nMaxRetentionSec=180day\nSystemMaxUse=4G\n' > /etc/systemd/journald.conf.d/certin.conf
else
  echo "+ write /etc/systemd/journald.conf.d/certin.conf (Storage=persistent, MaxRetentionSec=180day, SystemMaxUse=4G)"
fi
do_ systemctl restart systemd-journald
# rsyslog files (auth.log, syslog): rotate weekly, keep 26 weeks (182 days).
if [ -f /etc/logrotate.d/rsyslog ]; then do_ sed -i -E 's/^([[:space:]]*rotate )[0-9]+/\126/' /etc/logrotate.d/rsyslog; fi

echo "== service logs: hourly archive, 180 days"
do_ mkdir -p /var/log/councilgpt
do_ chown "$RUN_AS:$RUN_AS" /var/log/councilgpt
LINE="5 * * * * cd $REPO && bash deploy/in/log-archive.sh >> /var/log/councilgpt/archive.log 2>&1"
if [ "$APPLY" = --apply ]; then
  ( crontab -u "$RUN_AS" -l 2>/dev/null | grep -v 'deploy/in/log-archive.sh' || true; echo "$LINE" ) | crontab -u "$RUN_AS" -
else
  echo "+ add to $RUN_AS's crontab: $LINE"
fi

echo "== check"
do_ chronyc sources
[ "$APPLY" = --apply ] || echo "(dry run: nothing changed; add --apply)"
