# Nyaya Setu on the India server

Each firm gets a private instance at `https://<sub>.nyayasetu.councilgpt.com`. The super admin console is at `https://nyayasetu.councilgpt.com`. Everything sits beside the live site (`app.in.councilgpt.com`) and touches it in only one way: its Traefik container is attached to each `ns-*-edge` network at runtime.

## Layout

| Path | What |
|---|---|
| `/opt/nyayasetu/src` | `v5-India` source. `.ns-version` holds its commit. |
| `/opt/nyayasetu/base.env` | Shared keys copied from the live `.env.prod`: AI, GCP, Indian Kanoon, SES, backup bucket. |
| `/opt/nyayasetu/secrets/gcp.json` | Google service account (voice, transcription). |
| `/opt/nyayasetu/console/.env` | Console settings and secrets. |
| `/opt/nyayasetu/firms/<sub>/.env` | One firm: version, secrets, console key (mode 600). |
| `/opt/nyayasetu/shared-source.env` | Read-only access to the live PocketBase, for `ns import-shared`. |

## Containers

- **Console** (compose project `ns-console`):
  - `ns-console-app`: the console UI;
  - `ns-console-pb`: the console's database;
  - `ns-console-provisioner`: runs `ns`; holds the Docker socket; private network only;
  - `ns-causelist`: the shared High Court cause-list reader.
- **Each firm** (`ns-<sub>`): `ns-<sub>-app`, `ns-<sub>-pb`, `engine`, `voice`, `gotenberg`, on the networks `ns-<sub>-int` and `ns-<sub>-edge`.

## Everyday commands

Run these on the server as root.

```sh
docker exec ns-console-provisioner ns status
docker exec ns-console-provisioner ns backup medhaslaw manual
docker exec ns-console-provisioner ns restore medhaslaw s3://<bucket>/nyayasetu/medhaslaw/nightly/<file>.zip
docker exec ns-console-provisioner ns upgrade medhaslaw            # newest version, backup first
docker exec ns-console-provisioner ns rollback medhaslaw
```

## Releasing a new version

```sh
# from the Mac: copy the branch to the server
git -C lisa archive --format=tar v5-India | ssh root@app.in.councilgpt.com 'rm -rf /opt/nyayasetu/src.new && mkdir -p /opt/nyayasetu/src.new && tar -x -C /opt/nyayasetu/src.new'
ssh root@app.in.councilgpt.com 'cd /opt/nyayasetu && echo <commit> > src.new/.ns-version && rm -rf src.old && mv src src.old && mv src.new src && src/deploy/nyayasetu/ns build && src/deploy/nyayasetu/ns console-up'
```

After that, firms upgrade from the console: click Upgrade, or turn on Auto-upgrade and the console upgrades the firm at 02:00 IST.

## Backups

- **Nightly:** at 01:30 IST through `/etc/cron.d/nyayasetu`, to `s3://$BACKUP_S3_BUCKET/nyayasetu/<sub>/nightly/`. The 14 newest are kept.
- **Pre-upgrade:** one before every upgrade, under `.../pre-upgrade/`. The 5 newest are kept.
- **Console:** the console's own database goes to `nyayasetu/_console/`.

Each backup holds the PocketBase database and every uploaded file. Logs are in `/var/log/nyayasetu-backup.log`.

## Re-attaching Traefik

The live site's deploys can recreate its Traefik. `ns-attach.timer` re-attaches it every minute, so firm sites come back within a minute.

## Removing Nyaya Setu

1. Run the following on the server:

   ```sh
   docker exec ns-console-provisioner ns destroy-all
   systemctl disable --now ns-attach.timer
   rm /etc/cron.d/nyayasetu /etc/systemd/system/ns-attach.*
   rm -rf /opt/nyayasetu
   ```

2. Delete the `nyayasetu` and `*.nyayasetu` DNS records in Cloudflare.
3. Delete `s3://<bucket>/nyayasetu/` if the backups are no longer wanted.

## Recover a zero-byte Type 2 firm file

Keep the app running. Do not retry onboarding, destroy the firm or rotate its keys.
First verify the subdomain and its 15-character PocketBase record ID in the
console. With the updated checkout mounted in the provisioner, run as an operator
(replace both placeholders with the matching values):

```sh
docker exec ns-console-provisioner ns recover-env SUBDOMAIN RECORD_ID
```

The command only replaces an existing zero-byte regular firm file. It checks
the running app's Compose project, service and URL, then restores the current
version, domain and original credentials with mode 600. The supplied record ID
is operator-verified because older containers do not carry it. Backup history,
rollback metadata and custom overrides require an independent backup. Shared
settings remain in base.env. No container is restarted. Check the host file
size and permissions without printing secrets:

```sh
stat -c '%a %s %n' /opt/nyayasetu/firms/SUBDOMAIN/.env
```

## Shared firm Google credentials

Before provisioning or upgrading a shared firm, install the authorized testing
or production service account JSON at `$NS_HOME/secrets/gcp.json` on the host
(root-owned, mode 600). This file is shared by the app, engine and voice
containers. Keep it outside Git. Do not use the infrastructure worker key.
Check it with `docker exec ns-console-provisioner ns check-google`. This checks
the local file and RSA key structure only. It cannot detect revoked keys, IAM
permissions or model availability. The provisioner includes Node.js for this
check. Type 3 retains its own credential setup.

If the path is an empty directory, use rmdir on that directory only before
installing the file. After replacing a credential, recreate the affected firm's
app, engine and voice containers to refresh their bind mounts. Check
`/voice/healthz` for `ready: true` and test a voice session.

### Keyless Type 2 on Compute Engine

Use a dedicated shared runtime VM with a narrowly scoped Vertex AI service
account. Keep Terraform and infrastructure credentials on separate compute.
All workloads with metadata access can use the VM identity. This is not
per-firm IAM isolation. Do not enable on a VM attached to the worker account.
Do not reuse the Type 3 marker. Check DNS/static IP and downtime before
changing the attached identity. Keep GCP_PROJECT in base.env.

After attaching the intended identity, as root on the shared server:

```sh
cd /opt/nyayasetu
printf '%s\n' "$RUNTIME_SERVICE_ACCOUNT" > .shared-gcp-adc
docker exec ns-console-provisioner ns check-google
# Once per existing firm. Briefly interrupts app, engine and voice.
docker exec ns-console-provisioner ns refresh-google "$SUB"
```

Set RUNTIME_SERVICE_ACCOUNT to the runtime service account email and SUB to
the firm subdomain first. The check compares metadata with that email and
rejects the configured worker. It cannot audit IAM roles or future changes to
the VM identity. New shared provisions select ADC automatically. Check each
firm's /voice/healthz and a real session. For rollback, restore a valid shared
credential file, remove .shared-gcp-adc and refresh each firm. No key is
deleted or revoked automatically. Always use ns for lifecycle changes, since
raw base Compose commands omit overlays.
