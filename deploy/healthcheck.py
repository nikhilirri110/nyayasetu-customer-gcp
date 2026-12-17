#!/usr/bin/env python3
"""Site health check with email alerts. No new vendor: it uses the site's own
SES SMTP settings from .env.prod. Runs ON each live server from cron:

  */5 * * * * cd ~/councilgpt && python3 deploy/healthcheck.py >> ~/healthcheck.log 2>&1

Checks (each one prints a line; nothing secret is printed):
  - https://<DOMAIN>/login, /pb/api/health and /api/version answer 200
  - every compose service that should run is running (and healthy, if it has a check)
  - disk use of / and of Docker's data directory is under DISK_ALERT_PCT (default 85)
  - the newest PocketBase backup is younger than BACKUP_MAX_AGE_H (default 26 hours)

On a failure it emails ALERT_EMAIL (default: PLATFORM_ADMIN_EMAIL from
.env.prod), and optionally posts to ALERT_WEBHOOK_URL (any endpoint that
accepts {"text": "..."}, such as a Slack incoming webhook). It alerts when
the state changes (failing, then recovered) and repeats every
ALERT_REPEAT_H hours (default 6) while something is still failing.

These knobs are read from the cron environment, not from .env.prod, so the
deploy env schema does not change. `--dry-run` prints the report and sends
nothing. `--test-alert` sends one test email.

Error tracking (Sentry or a self-hosted GlitchTip) is a separate decision for
the owner: see docs/v5/OPS.md, "Error tracking".
"""
import importlib.util
import json
import os
import shutil
import smtplib
import socket
import subprocess
import sys
import time
import urllib.request
from email.message import EmailMessage

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
ENV_FILE = os.environ.get("ENV_FILE", os.path.join(REPO, ".env.prod"))
STATE = os.path.expanduser(os.environ.get("HEALTH_STATE", "~/.healthcheck-state.json"))
DISK_PCT = int(os.environ.get("DISK_ALERT_PCT", "85"))
BACKUP_MAX_H = float(os.environ.get("BACKUP_MAX_AGE_H", "26"))
REPEAT_H = float(os.environ.get("ALERT_REPEAT_H", "6"))

spec = importlib.util.spec_from_file_location("pb_api", os.path.join(HERE, "pb-api.py"))
pb_api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pb_api)


def http_status(url, timeout=15):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method="GET"), timeout=timeout) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0


def check_http(env):
    domain = env.get("DOMAIN", "")
    out = []
    for path in ("/login", "/pb/api/health", "/api/version"):
        code = http_status(f"https://{domain}{path}")
        out.append((code == 200, f"https://{domain}{path} -> {code or 'no answer'}"))
    return out


def check_services():
    try:
        raw = subprocess.run(
            ["docker", "compose", "-f", "docker-compose.prod.yml", "--env-file", ".env.prod", "ps", "--all", "--format", "json"],
            cwd=REPO, capture_output=True, text=True, timeout=60,
        ).stdout
    except Exception as e:
        return [(False, f"docker compose ps failed: {type(e).__name__}")]
    rows = []
    for line in raw.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            item = json.loads(line)
        except ValueError:
            continue
        rows.extend(item if isinstance(item, list) else [item])
    if not rows:
        return [(False, "no compose services found")]
    out = []
    for r in rows:
        name, state, health = r.get("Service", "?"), r.get("State", ""), r.get("Health", "")
        ok = state == "running" and health in ("", "healthy", "starting")
        out.append((ok, f"service {name}: {state}{' (' + health + ')' if health else ''}"))
    return out


def docker_root():
    try:
        return subprocess.run(["docker", "info", "--format", "{{.DockerRootDir}}"], capture_output=True, text=True, timeout=30).stdout.strip() or "/var/lib/docker"
    except Exception:
        return "/var/lib/docker"


def check_disk():
    out, seen = [], set()
    for path in ("/", docker_root()):
        try:
            u = shutil.disk_usage(path)
        except OSError:
            continue
        key = (u.total, u.used)
        if key in seen:
            continue
        seen.add(key)
        pct = round(u.used * 100 / u.total)
        out.append((pct < DISK_PCT, f"disk {path}: {pct}% used (alert at {DISK_PCT}%)"))
    return out


def check_backup():
    try:
        if pb_api.main(["health"]) != 0:
            return [(False, "PocketBase not answering on 127.0.0.1:8090 (backup age unknown)")]
        env = pb_api.read_env(ENV_FILE)
        token = pb_api.login(env)
        items = pb_api.call("GET", "/api/backups", token=token, timeout=60) or []
    except SystemExit as e:
        return [(False, f"backup check: {e}")]
    except Exception as e:
        return [(False, f"backup check failed: {type(e).__name__}")]
    if not items:
        return [(False, "no PocketBase backups at all")]
    from datetime import datetime, timezone
    newest = max(datetime.fromisoformat(i["modified"].replace("Z", "+00:00").replace(" ", "T")) for i in items)
    age = (datetime.now(timezone.utc) - newest).total_seconds() / 3600
    return [(age < BACKUP_MAX_H, f"newest PocketBase backup: {age:.1f} h old (alert at {BACKUP_MAX_H:g} h)")]


def send_alert(env, subject, body):
    to = os.environ.get("ALERT_EMAIL") or env.get("PLATFORM_ADMIN_EMAIL")
    sent = []
    host = env.get("SMTP_HOST")
    if to and host:
        msg = EmailMessage()
        msg["From"] = f"{env.get('SMTP_SENDER_NAME', 'CouncilGPT')} <{env.get('SMTP_SENDER_ADDRESS', '')}>"
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(body)
        port = int(env.get("SMTP_PORT") or 587)
        try:
            if env.get("SMTP_TLS") == "true":
                s = smtplib.SMTP_SSL(host, port, timeout=30)
            else:
                s = smtplib.SMTP(host, port, timeout=30)
                s.starttls()
            s.login(env.get("SMTP_USERNAME", ""), env.get("SMTP_PASSWORD", ""))
            s.send_message(msg)
            s.quit()
            sent.append("email")
        except Exception as e:
            print(f"alert email failed: {type(e).__name__}")
    hook = os.environ.get("ALERT_WEBHOOK_URL")
    if hook:
        try:
            req = urllib.request.Request(hook, data=json.dumps({"text": f"{subject}\n{body}"}).encode(), headers={"Content-Type": "application/json"}, method="POST")
            urllib.request.urlopen(req, timeout=15).read()
            sent.append("webhook")
        except Exception as e:
            print(f"alert webhook failed: {type(e).__name__}")
    return sent


def main(argv):
    dry = "--dry-run" in argv
    if not os.path.isfile(ENV_FILE):
        print(f"healthcheck: {ENV_FILE} not found (run on a live server, from ~/councilgpt)")
        return 2
    env = pb_api.read_env(ENV_FILE)
    site = env.get("DOMAIN") or socket.gethostname()
    if "--test-alert" in argv:
        print("sent:", send_alert(env, f"[CouncilGPT] test alert from {site}", "The health check can reach you.") or "nothing")
        return 0
    results = check_http(env) + check_services() + check_disk() + check_backup()
    failing = [m for ok, m in results if not ok]
    stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    for ok, m in results:
        print(f"{stamp} {'ok  ' if ok else 'FAIL'} {m}")
    if dry:
        return 1 if failing else 0
    try:
        with open(STATE, encoding="utf-8") as f:
            state = json.load(f)
    except Exception:
        state = {"failing": [], "alerted_at": 0}
    now = time.time()
    changed = sorted(failing) != sorted(state.get("failing", []))
    due = failing and now - state.get("alerted_at", 0) > REPEAT_H * 3600
    if failing and (changed or due):
        body = "Failing:\n" + "\n".join(f"  - {m}" for m in failing) + "\n\nAll checks:\n" + "\n".join(f"  {'ok  ' if ok else 'FAIL'} {m}" for ok, m in results)
        send_alert(env, f"[CouncilGPT] {site}: {len(failing)} check(s) failing", body)
        state["alerted_at"] = now
    elif not failing and state.get("failing"):
        send_alert(env, f"[CouncilGPT] {site}: recovered", "Every check passes again.")
        state["alerted_at"] = 0
    state["failing"] = failing
    try:
        with open(STATE, "w", encoding="utf-8") as f:
            json.dump(state, f)
    except OSError:
        pass
    return 1 if failing else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
