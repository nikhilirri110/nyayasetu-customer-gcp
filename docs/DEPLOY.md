# Deploying CouncilGPT OS (single server)

One file, `docker-compose.prod.yml`, runs everything:

| Service | Role |
|---|---|
| Traefik | HTTPS (Let's Encrypt), HTTP→HTTPS redirect, security headers |
| PocketBase | Database, auth, files. Only `/pb/api/*` is public; the admin UI is not routed |
| Engine | Lisa: plans, review, verification, approvals, quick API for Word/Outlook/MCP. Private |
| App | The Next.js product, the Office add-in task panes, the MCP server, OAuth |
| Backup | Nightly PocketBase snapshot; keeps 14 |

## 1. Server

- Ubuntu 22.04+ (or any Linux with Docker Engine 24+ and the Compose plugin).
- 4 vCPU / 8 GB RAM / 80 GB disk is plenty for a pilot.
- Open ports **80** and **443**.
- Point a DNS **A record** for your domain (e.g. `app.councilgpt.com`) at the server.

## 2. AWS Bedrock (models)

1. In the Bedrock console (a US region, e.g. `us-east-1`), enable access to Claude Opus 5.5 and Claude Sonnet 5.
2. Set the account's **data retention to none** (the compliance workbook's BR-01), and use in-region or US inference profiles. The engine refuses `global.*` profiles and non-US regions.
3. Create an IAM user or role limited to `bedrock:InvokeModel*` on those models, or a Bedrock API key.
4. Copy the exact model / inference-profile IDs into `.env.prod` (`MODEL_*`) and `ALLOWED_MODELS`.

## 3. Configure and start

```bash
git clone https://github.com/councilgpt/lisa.git && cd lisa && git checkout v5-matter-os
cp .env.prod.example .env.prod && nano .env.prod      # DOMAIN, ACME_EMAIL, secrets, AWS
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
```

Open `https://<DOMAIN>/setup` to create the firm and the first admin account. Then load the firm's standard library (clause library and default buy-side playbook):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod exec engine npx tsx scripts/seed-library.ts
```

Invite lawyers from **Admin → People**. Each invite is a link to copy into your own email.

## 4. Connect Word, Outlook, Claude and ChatGPT

- **Word / Outlook:** an M365 admin deploys `https://<DOMAIN>/addins/word/manifest.xml` and `https://<DOMAIN>/addins/outlook/manifest.xml` via *Integrated apps* (centralized deployment). Details are in `docs/v5/OFFICE.md`.
- **Claude Code:** Settings → Claude Code → create token, then run the command shown.
- **ChatGPT / Claude.ai:** add a custom connector with the URL `https://<DOMAIN>/api/mcp`. Sign-in uses OAuth. Details are in `docs/v5/INTEGRATIONS.md`.

## 5. Operate

| Task | Command |
|---|---|
| Logs | `docker compose -f docker-compose.prod.yml logs -f engine app` |
| Update | `git pull && docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build` |
| Backups | Stored in the `pb_data` volume under `pb_data/backups`. Copy them off-site (e.g. `rclone`) on a schedule |
| Restore | Stop the app and engine. Use the PocketBase admin UI over an SSH tunnel: `ssh -L 8090:<pocketbase-container-ip>:8090 server`. Go to Backups → Restore |
| Engine health | `docker compose exec app wget -qO- http://engine:8787/healthz` |
| Audit integrity | Admin → Audit & integrity (verifies the hash chain) |

**Security notes:**
- `.env.prod` holds secrets. Keep it `chmod 600` and never commit it.
- Rotate `ENGINE_KEY` and `PB_ADMIN_PASSWORD` if anyone who had access leaves.
- Integration tokens can be revoked per user under Settings → Connected apps.
