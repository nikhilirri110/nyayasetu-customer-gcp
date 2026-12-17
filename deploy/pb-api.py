#!/usr/bin/env python3
"""Small PocketBase superuser calls for the deploy and the health check.

Runs ON a live server, next to .env.prod. Talks to PocketBase on the server's
loopback (127.0.0.1:8090, published only there by docker-compose.prod.yml),
signs in with PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD read from .env.prod, and
never prints a credential or a token.

  python3 deploy/pb-api.py [--env .env.prod] backup <name>   # make a backup now, wait for it
  python3 deploy/pb-api.py [--env .env.prod] backup-age      # hours since the newest backup
  python3 deploy/pb-api.py [--env .env.prod] health          # exit 0 when PocketBase answers

Backups go wherever PocketBase's backup settings point (the site's backups
bucket on S3 once BACKUP_S3_BUCKET is set, see pb_hooks/backups.pb.js).
Standard library only.
"""
import json
import os
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone

PB = os.environ.get("PB_LOCAL_URL", "http://127.0.0.1:8090")


def read_env(path):
    out = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\r\n")
            m = re.match(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$", line)
            if not m or line.lstrip().startswith("#"):
                continue
            v = m.group(2)
            q = re.match(r"""^(["'])(.*)\1\s*$""", v)
            out[m.group(1)] = q.group(2) if q else v
    return out


def call(method, path, body=None, token=None, timeout=30):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(PB + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", token)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


def login(env):
    email, password = env.get("PB_ADMIN_EMAIL"), env.get("PB_ADMIN_PASSWORD")
    if not email or not password:
        sys.exit("pb-api: PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD missing from the env file")
    try:
        res = call("POST", "/api/collections/_superusers/auth-with-password", {"identity": email, "password": password})
    except Exception as e:  # never echo the request (it holds the password)
        sys.exit(f"pb-api: superuser sign-in failed ({type(e).__name__}: {getattr(e, 'code', '')})")
    return res["token"]


def wait_for_backup(token, name, wait=1800):
    deadline = time.time() + wait
    while time.time() < deadline:
        try:
            if any(i.get("key") == name for i in call("GET", "/api/backups", token=token, timeout=60) or []):
                return True
        except Exception:
            pass
        time.sleep(15)
    return False


def main(argv):
    env_path = ".env.prod"
    if len(argv) >= 2 and argv[0] == "--env":
        env_path, argv = argv[1], argv[2:]
    if not argv:
        sys.exit(__doc__)
    cmd = argv[0]
    if cmd == "health":
        try:
            call("GET", "/api/health", timeout=5)
            return 0
        except Exception:
            return 1
    env = read_env(env_path)
    token = login(env)
    if cmd == "backup":
        name = argv[1] if len(argv) > 1 else "predeploy_" + datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S") + ".zip"
        if not re.match(r"^[a-z0-9_-]+\.zip$", name):
            sys.exit("pb-api: backup name must be lowercase letters, digits, _ or - and end in .zip")
        try:
            # PocketBase answers once the backup is written (large databases take minutes).
            call("POST", "/api/backups", {"name": name}, token, timeout=1800)
        except Exception as e:
            # A long backup can outlive the connection (the request logs in
            # auxiliary.db are part of it): the backup is still written, so wait for it.
            if not wait_for_backup(token, name):
                sys.exit(f"pb-api: backup failed ({type(e).__name__}: {getattr(e, 'code', '')})")
        print(f"pb-api: backup {name} written")
        return 0
    if cmd == "backup-age":
        items = call("GET", "/api/backups", token=token, timeout=60) or []
        if not items:
            print("none")
            return 2
        newest = max(datetime.fromisoformat(i["modified"].replace("Z", "+00:00").replace(" ", "T")) for i in items)
        hours = (datetime.now(timezone.utc) - newest).total_seconds() / 3600
        print(f"{hours:.1f}")
        return 0
    sys.exit(f"pb-api: unknown command {cmd}")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
