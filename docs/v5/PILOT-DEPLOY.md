# India pilot on one server (Contabo)

One server runs the whole product for a few law firms (about 10 people in
total). Each firm's data is walled off from the others. You, as super admin,
onboard firms and people at `https://<domain>/platform`.

## Server

Contabo Cloud VPS 8 (8 vCPU, 24 GB RAM, 300 GB SSD), region India, Ubuntu 24.04.
The models run at Anthropic, so the server mostly moves files; 24 GB covers
the app, engine, PocketBase, Word-to-PDF conversion and a build on the server
at the same time.

## What runs

| Service | Role | Public |
|---|---|---|
| traefik | HTTPS (Let's Encrypt) | 80, 443 |
| app | CouncilGPT (Next.js), super admin area, transcription | yes |
| pocketbase | database and files, nightly backups | API only (`/pb/api`) |
| engine | Lisa (plans, review, drafting) on the Anthropic API | no |
| voice | Lisa voice relay to Gemini Live | socket only (`/voice/ws`) |
| gotenberg | Word and PowerPoint to PDF | no |

## One-time server setup

```sh
# as root on the new server
adduser deploy && usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy   # your SSH key
sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config && systemctl restart ssh
apt update && apt -y upgrade && apt -y install ufw fail2ban unattended-upgrades git
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
curl -fsSL https://get.docker.com | sh && usermod -aG docker deploy
timedatectl set-timezone Asia/Kolkata
```

DNS: an A record for the pilot hostname pointing at the server's IPv4.

## Deploy

```sh
# as deploy
git clone -b v5-matter-os <repo> councilgpt && cd councilgpt/lisa
cp .env.prod.example .env.prod      # fill it in (see below)
mkdir -p .secrets && chmod 700 .secrets
# copy the Google Cloud service account key to .secrets/gcp.json (scp from your machine)
chmod 600 .env.prod .secrets/gcp.json
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml logs -f app   # "[platform] super admin created"
```

`.env.prod` needs: `DOMAIN`, `ACME_EMAIL`, `PLATFORM_ADMIN_EMAIL`,
`PLATFORM_ADMIN_PASSWORD`, `PLATFORM_SECRET`, `PB_ADMIN_*`, `ENGINE_KEY`,
`VOICE_SECRET`, `ANTHROPIC_API_KEY`, `INDIAN_KANOON_API_KEY`, `GCP_PROJECT`,
and a backup bucket (`BACKUP_S3_*`). Generate each secret with
`openssl rand -hex 32`.

Updates: `git pull && docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build`.

## First sign-in

1. Open `https://<domain>/login` and sign in with the super admin email.
2. Scan the QR code with an authenticator app, enter the code, and save the
   ten recovery codes somewhere safe (password manager or paper).
3. Change the password under Security.

Every later sign-in asks for a code. The super admin session lasts 12 hours
or until the tab is closed.

## Onboarding a firm

`/platform` → Onboard a firm:

1. Firm: name, offices, practice areas, jurisdictions, contact.
2. Subscription: plan, trial or active, seats, price, monthly AI budget.
3. People: name, email and role for each person (at least one firm admin).
4. Features: Lisa voice, second opinion, decision checks (all on by default).
5. Review and create. Each person is emailed their own invitation (7 days,
   one use) from no-reply@notify.councilgpt.com. The links are also shown
   once, so you can pass on any that could not be emailed. Each person picks
   their own password. Reset and reactivation links are emailed the same way.
6. Load the firm's playbooks, templates and precedents into its library.

Only the super admin can add people to a firm. Firm admins can change roles,
deactivate someone and issue password reset links; they cannot add anyone.

## Billing

Firms are billed through Stripe (sandbox until launch). Set `STRIPE_SECRET_KEY`
and `STRIPE_WEBHOOK_SECRET` in `.env.prod`, then on a firm's page: Subscription
(price, billing email) → Billing → Start billing. Revenue is on `/platform`.
Setup, the live switch and tests: [BILLING.md](BILLING.md).

## Walls between firms

- Every database rule checks the person's firm, and the account must be
  active. Accounts cannot be created or edited from a browser at all.
- Every server route checks that ids in a request belong to the caller's firm.
- Suspending a firm signs everyone at the firm out at once.
- The super admin sees firm settings, people, counts and usage, never matter
  documents, issues, conversations or work product.

## Where data is processed

- Stored: on this server in India (database and files), backups in the bucket
  you set.
- Models: Anthropic API (United States) until Bedrock in Mumbai is approved;
  then `LLM_PROVIDER=bedrock`, `AWS_REGION=ap-south-1`.
- Transcription: Gemini 3.5 Transcribe, Google's global endpoint (no India
  region for this model yet).
- Voice: Gemini Live, Google Cloud `us-central1`.

## Backups and restore

PocketBase takes a snapshot every night (`BACKUP_CRON`, server time), keeps 14,
and writes them to `BACKUP_S3_BUCKET` when set. To restore: stop the app and
engine, open the PocketBase admin over an SSH tunnel
(`ssh -L 8090:localhost:8090 deploy@<server>`, then `http://localhost:8090/_/`),
Settings → Backups → Restore.
