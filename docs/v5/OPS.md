# Running the live sites

Operations for `app.in.councilgpt.com` and `app.us.councilgpt.com`. Shipping code is in [DEPLOY.md](DEPLOY.md). Everything here runs on a server over SSH (`ssh ubuntu@app.<in|us>.councilgpt.com`, then `cd ~/councilgpt`) and is done by the owner, never by the deploy. Scripts print names, never secret values.

## What a deploy does now

`deploy/server-deploy.sh`, in order:

1. Checks `.env.prod` against the new commit's `deploy/env.schema`.
2. Picks the services that changed.
3. **PocketBase backup first** when PocketBase restarts (its migrations run at start): `deploy/pb-api.py backup predeploy_<time>_<sha>.zip`. It goes where nightly backups go (the site's backups bucket). If the backup fails, nothing is deployed. `SKIP_PB_BACKUP=1` skips it on a manual run.
4. **Keeps the running images** as `councilgpt-rollback/<service>:prev`, builds while the old containers keep serving, then swaps.
5. On a failed health check, **rolls back to the kept images without rebuilding** (it only rebuilds if an image was not kept).
6. After a healthy deploy, prunes dangling images and build cache older than a week.

Containers: logs rotate at 20 MB x 5 per container; `init: true` and grace periods (engine 60 s, voice 120 s, app and browser 30 s, PocketBase 60 s) so a deploy stops work cleanly. The engine and voice still need their own SIGTERM handlers to finish in-flight work (engine and voice code).

Predeploy backups are not rotated by PocketBase. Add a lifecycle rule on each backups bucket: prefix `predeploy_`, expire after 30 days.

One-time on each server: Docker's own log rotation for anything outside compose, in `/etc/docker/daemon.json`:

```json
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }
```

then `sudo systemctl restart docker` in a quiet hour (it restarts every container).

## Health check and alerts

`deploy/healthcheck.py` checks `/login`, `/pb/api/health`, `/api/version`, every compose service, disk use (alert at 85%) and the age of the newest PocketBase backup (alert after 26 hours). On a failure it emails, through the site's own SES SMTP settings, `ALERT_EMAIL` (default: `PLATFORM_ADMIN_EMAIL`). It alerts on a change and every 6 hours while failing, and says when it recovers.

Install on each server (`crontab -e` as ubuntu):

```
*/5 * * * * cd ~/councilgpt && ALERT_EMAIL=ops@example.com python3 deploy/healthcheck.py >> ~/healthcheck.log 2>&1
```

Test first: `python3 deploy/healthcheck.py --dry-run`, then `python3 deploy/healthcheck.py --test-alert`. Optional: `ALERT_WEBHOOK_URL=` (a Slack incoming webhook or anything taking `{"text": ...}`). Knobs: `DISK_ALERT_PCT`, `BACKUP_MAX_AGE_H`, `ALERT_REPEAT_H`.

This runs on the server it watches, so it cannot report the server being down. Add one outside check too (any free uptime monitor on `https://app.<site>.councilgpt.com/api/version`, from outside both countries).

### Error tracking (owner decision)

There is no error tracking yet. Options: Sentry (hosted; US or EU data region only, so not for India data without counsel) or GlitchTip (self-hosted, Sentry-compatible, can run in India). Whichever is chosen: scrub request bodies, prompts, documents and transcripts before sending. The hook: set `SENTRY_DSN` per service and initialise the SDK in `instrumentation.ts` (app), `engine/src/index.ts`, `voice/src/index.ts` and `browser/src/index.ts`, where the process handlers already log the error.

## Client file backups (S3)

Uploaded files live in `S3_BUCKET`, not in the PocketBase backup. `deploy/s3-files-backup.sh`:

```
bash deploy/s3-files-backup.sh plan                     # shows what setup changes; changes nothing
AWS_PROFILE=<admin> OFFSITE_BUCKET=<copy> OFFSITE_REGION=<region> bash deploy/s3-files-backup.sh setup --yes
AWS_PROFILE=<backup> OFFSITE_BUCKET=<copy> OFFSITE_REGION=<region> bash deploy/s3-files-backup.sh sync
bash deploy/s3-files-backup.sh status
```

- `setup` turns on versioning (a delete or overwrite keeps the old version, 90 days), blocks public access and sets default encryption, on the files bucket and the offsite copy.
- `sync` copies new and changed files to the offsite bucket (never deletes there). Run it nightly after the 03:00 PocketBase backup: `30 4 * * * cd ~/councilgpt && AWS_PROFILE=... OFFSITE_BUCKET=... OFFSITE_REGION=... bash deploy/s3-files-backup.sh sync >> ~/files-backup.log 2>&1`.
- India: the copy stays in India (`ap-south-1` or `ap-south-2`); the script refuses anything else.
- Use an AWS profile for this, never the app's `S3_ACCESS_KEY`. Best: the offsite bucket in a second AWS account that the app's key cannot touch. S3 replication (same or cross account) is the AWS-native alternative to `sync`; either works.
- The app's key should not be able to remove versions. Add to its IAM policy: `{"Effect":"Deny","Action":["s3:DeleteObjectVersion","s3:PutBucketVersioning","s3:PutLifecycleConfiguration"],"Resource":["arn:aws:s3:::<bucket>","arn:aws:s3:::<bucket>/*"]}`.

A restore drill (backup plus files onto a scratch server, open 20 documents) is still to be done and written down.

## PocketBase on the internet

- Traefik sends only `/pb/api/health`, `/pb/api/realtime` and `/pb/api/files/` straight to PocketBase. Every other `/pb/api` path (records, sign-in) goes to the app's `/pb` proxy, which passes only the app's own collections. The superuser, settings, backups, logs, crons, batch and schema API are not reachable from outside.
- Rate limits are on (migration `1790002590_rate_limits.js`): for callers without a session, sign-in 15 a minute, codes 6 a minute, creates 10 per 10 s, the API 300 per 10 s, per client address (`X-Forwarded-For`, rightmost entry, as set by Traefik). Signed-in calls and the app's superuser are not limited. Tune them in the admin UI (Settings, Rate limits) over the SSH tunnel.
- Superuser MFA is **not** on: the app and the engine sign in as the superuser with a password and would be locked out. Decision for the owner: keep the superuser API private (done) and use a long random password, or give the app and engine a separate non-interactive credential first.

## Security headers

`next.config.ts` sends a Content-Security-Policy, HSTS, `X-Content-Type-Options` and `Referrer-Policy` on every page. The policy allows only what the app loads: its own origin (PocketBase at `/pb`, voice and browser sockets), the Google Drive picker, office.js on `/addin` and `/addins` pages (which Office on the web may frame), and `blob:` for previews and audio. If a feature breaks after a deploy, open the browser console: a CSP violation names the blocked address; add it to the right list in `next.config.ts`. Scripts still allow `'unsafe-inline'` (no nonces yet).

Word previews (`docx-preview`) drop any hyperlink that is not `http`, `https`, `mailto` or `#`, so a document cannot carry a `javascript:` link.

## Lisa's browser (US)

- Chrome runs as `pwuser` with its sandbox on. The container starts as root only to fix ownership of the profiles volume, then drops to `pwuser`. The sandbox needs the seccomp profile `deploy/browser-seccomp.json` (from Playwright, `utils/docker/seccomp_profile.json` at v1.63.0, Apache 2.0); compose sets it.
- If Chrome will not start after this deploy (log: "No usable sandbox"), check `sysctl kernel.apparmor_restrict_unprivileged_userns` on the host. Fix the host if possible. Last resort: `BROWSER_SANDBOX=0` in `.env.prod` turns the sandbox off.
- The address guard resolves every name and refuses it if any address is private, loopback, link-local, metadata or CGNAT, including WebSockets. The firewall underneath (for DNS rebinding): `sudo bash deploy/browser-egress.sh` (shows), `--apply` (installs), plus a root crontab line `@reboot sleep 60 && bash /home/ubuntu/councilgpt/deploy/browser-egress.sh --apply`. Re-run `--apply` if the browser network is recreated.
- Per-firm profiles: profiles move into `/profiles/firm-<firm id>/<id>` once the firm is known. The engine must send `x-browser-firm: <firm id>` on its calls, and the app should put `f: <firm id>` in live-view tickets. Until then profiles stay where they are (still one directory per matter or lawyer).

## India: CERT-In

CERT-In Directions (28 April 2022) require NTP from NIC or NPL and ICT logs kept for a rolling 180 days in India. On the India server only:

```
cd ~/councilgpt && sudo bash deploy/in/setup-certin.sh            # shows what it will do
cd ~/councilgpt && sudo bash deploy/in/setup-certin.sh --apply
```

It sets chrony to the NIC and NPL servers only (`deploy/in/chrony-certin.conf`), timezone Asia/Kolkata, keeps the systemd journal 180 days, keeps rsyslog files 26 weeks, and adds an hourly `deploy/in/log-archive.sh` that copies every service's new log lines to `/var/log/councilgpt/<date>/` (180 days kept). To keep a copy off the server, in India: create a bucket in `ap-south-1` with a 180-day lifecycle rule and add `LOG_ARCHIVE_BUCKET=<bucket> AWS_PROFILE=<profile>` to that crontab line. Check: `chronyc sources` lists only NIC and NPL; `ls /var/log/councilgpt` grows hourly. Whether a year applies (DPDP Rules) is for counsel.

## Local demo stack

`docker-compose.v5.yml` publishes PocketBase (8091) and the app (3000) on 127.0.0.1 only. The demo tunnel runs on the same machine, so it still works. Set real values for `PB_ADMIN_PASSWORD`, `VOICE_SECRET` and `MINIO_ROOT_PASSWORD` in the `.env` the stack reads; the defaults in that file are for made-up data only.

## Lint and dependencies

`npm run lint` runs in CI: bug rules fail the build, style rules warn. `eslint.config.cjs` borrows the engine's TypeScript 5 for typescript-eslint (it does not support TypeScript 7), so run `npm ci --prefix engine` first. Dependabot (`.github/dependabot.yml`) opens weekly update PRs into `v5-matter-os`; CI prints `npm audit` results without failing.
