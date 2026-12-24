# Nyaya Setu • AWS sign-in mail

The code is ready for staging. Nothing has been installed on your servers.
Keep both environment files private. Do not paste a password, code, link, transfer file or full container configuration into chat.

## Why a healthy firm can have no email

- The GCP console uses its own SMTP settings. A Gmail 235 response there confirms login only.
- The direct AWS worker deliberately filters operator secrets. It only creates a firm's AWS secret if AWSCURRENT is absent. A normal apply skips that upload for an existing firm.
- The AWS startup script invites the first admin. An invitation is not a users record. An unaccepted invitation, unknown address or disabled account can appear to accept a code request without sending a code.
- The invitation uses the firm's /api/os/mail handler. Sign-in uses PocketBase's native users OTP mail hook. Both require a mail path. The old startup script discarded the invitation result.

The patch sends only signed, typed OTP and account-link requests to the console over HTTPS. The console delivers fixed messages via its existing PocketBase SMTP configuration. This means the console processes recipient addresses, sign-in codes and account tokens. Confirm that this is acceptable for the customer. The customer VM receives a firm-specific mail key, never the console mail root or Gmail password through this feature. It cannot submit arbitrary HTML. Other notifications still use the firm's local SMTP configuration. The central relay is for direct AWS Type 3 onboarding with the existing sslip.io domain scheme. Broker deployments keep their own source configuration.

## 1. Install the source changes first

Use a staging firm and a maintenance window. Back up the console and firm PocketBase volumes, environments and current source revisions with your normal protected backup method. Confirm no deployment or deletion job is running. The commands below assume the standard installation layout, standalone Docker Compose v2, healthy PocketBase 0.40.4, and an existing worker on the console. Do not run Terraform destroy, remove volumes or replace the whole /opt/nyayasetu directory.

Choose one source path. The complete ZIP contains the patched project. For a Git checkout matching the uploaded ZIP, upload the separate patch to the operator's home directory and use the following in that checkout. Run as its owner. If the check fails, stop and reconcile the source versions instead of forcing the patch.

```bash
cd /opt/nyayasetu/src
git status --short
git apply --check "$HOME/nyayasetu-aws-mail.patch" &&
git apply "$HOME/nyayasetu-aws-mail.patch"
```

Apply the source changes on both the GCP console and the existing AWS VM, or check out the same reviewed release on each. The AWS ubuntu user may need sudo for the checkout. If the patch is in /home/ubuntu, use its absolute path with sudo git -C /opt/nyayasetu/src apply. Keep all .env files outside the repository.

**For future firms**, merge the patch into the repository and branch or tag selected by TYPE3_GIT_REF before enabling new jobs. The worker in this ZIP clones https://github.com/nikhilirri110/nyayasetu-customer-gcp.git. A local ZIP on the console alone cannot change that remote branch. Confirm that the selected ref includes the new PocketBase hooks and firm.aws-wif.compose.yml. Use the normal release process for the console app if the separate pre-deployment AWS approval email also needs the port 587 fix. The focused installer below does not rebuild the Next.js app.

## 2. GCP Central Console only

Verify the installed files /opt/nyayasetu/base.env and /opt/nyayasetu/console/.env correspond to the ones used for your deployment. CONSOLE_DOMAIN must be a lowercase public hostname without https:// in console/.env. For Gmail submission use smtp.gmail.com, port 587, SMTP_TLS=false (STARTTLS), the existing username and App Password, and a permitted sender address. Leave TYPE3_AWS_FULL_ENV_ACCOUNT empty. Do not enable full environment copying. The relay uses a separate NS_MAIL_ROOT generated on first installation. Preserve it in your protected deployment configuration across updates.

```bash
sudo bash /opt/nyayasetu/src/deploy/nyayasetu/mail-rollout.sh console
```

This tags the current images for rollback, backs up console/.env, builds a PocketBase image with just the modified hooks and rebuilds the worker. It restarts console PocketBase and the worker and probes the public mail route with an empty request. Expect a brief interruption. It does not send email. If your installer replaces console/.env, preserve NS_MAIL_ROOT and the image override. Remove NS_MAIL_PB_IMAGE at the next complete upgrade once the regular PocketBase image includes the new hooks, otherwise the overlay image stays pinned.

## 3. Existing AWS firm only

Run from a trusted Bash workstation with SSH access to both machines and verified host keys. Replace the values below. Use the firm's public Elastic IP, not its private hostname. The subdomain is the short firm slug. The SSH logins need noninteractive Docker access or sudo -n. Use your own SSH aliases. Do not run the export command by itself or use tee. The output is a secret.

```bash
SUB=yourfirm
IP=192.0.2.5
CENTRAL=your-console-ssh-alias
AWS=your-aws-ssh-alias
set -o pipefail
ssh -T "$CENTRAL" "sudo -n docker exec ns-console-terraform-worker node export-mail.mjs '$SUB' '$IP'" |
  ssh -T "$AWS" "sudo -n bash /opt/nyayasetu/src/deploy/nyayasetu/mail-rollout.sh firm '$SUB'"
```

The export checks the active console record, URL and IP. The installer checks the local domain, saves a protected backup, updates only the firm's local .env and restarts its PocketBase. It preserves the VM, volumes and other services. It does not rewrite the existing AWSCURRENT secret. Keep the local firm configuration in protected backups and repeat this step if recovering an old firm from an old cloud secret. Newly created direct AWS firms get the relay configuration in their initial AWS secret automatically after step 1 and step 2.

## 4. Check the original admin on the AWS VM

Run in the AWS SSH terminal after replacing both values. The check is read-only.

```bash
SUB=yourfirm
EMAIL=admin@example.com
sudo bash -c 'docker exec -i "ns-$1-app" node --input-type=module - check "$2" < /opt/nyayasetu/src/deploy/nyayasetu/recover-invite.mjs' _ "$SUB" "$EMAIL"
```

- **Account exists** — open the firm's sign-in page and request one code for that address. Use the latest code within 10 minutes. Check spam and confirm a successful sign-in.
- **Pending** — confirm the intended recipient first. The command below invalidates the prior pending link and sends one replacement valid for seven days, including when the old unused link expired. It does not grant a new role or create a new user. If delivery fails, the old link remains invalid. Accept the new invitation before requesting a sign-in code.
- **Disabled, missing or ambiguous** — check the administrator address and account state in the firm. The script refuses to create an admin or reactivate a disabled person.

```bash
sudo bash -c 'docker exec -i "ns-$1-app" node --input-type=module - resend "$2" < /opt/nyayasetu/src/deploy/nyayasetu/recover-invite.mjs' _ "$SUB" "$EMAIL"
```

## 5. Verification and recovery

For a new staging firm, check the invitation line in /opt/nyayasetu/deployment-result.txt. Accepted means the mail service accepted the message. Verify the inbox and actual login. The application limits OTP requests to five per address in 15 minutes. The relay reserves up to six attempts per recipient per 15 minutes across firms, 60 per firm and 300 overall per hour. A Gmail provider limit can be lower. Both hosts need synchronized clocks. The first invite requires Traefik to forward X-Real-Ip matching the VM's Elastic IP. An extra proxy or outbound NAT can cause a 403. Check routing instead of disabling that check. Once active, the registered firm URL and IP are used.

```bash
sudo docker logs --since 15m "ns-$SUB-pb" 2>&1 | grep -F '[aws-mail]'
```

HTTP 403 indicates identity, signature, status or URL mismatch. 404 suggests missing routing or root configuration. 409 means a suppressed address. 429 indicates a duplicate or rate limit. 502 indicates an SMTP error and 503 indicates missing console SMTP settings. Logs should never include a code or link. Use the same log command with ns-console-pb on the console for SMTP failures. The mail root is high privilege. Stop access for a suspended firm in the console. Rotating the root requires reissuing all derived keys, including any retained cloud secret versions.

**Rollback** — pause deployment jobs. Restore the corresponding .env.pre-mail-TIMESTAMP backup on each affected machine with mode 600, and restore the prior source revision. For the console, retag nyayasetu-terraform-worker:before-mail-TIMESTAMP as nyayasetu-terraform-worker:local. Use the previous Compose project names and environment files to bring up only the original pocketbase and terraform-worker services, without rebuilding. For the firm use the original compose_firm helper in deploy/nyayasetu/lib.sh with up -d --no-deps pocketbase. Keep all volumes. Rollback does not restore a rotated invitation. The console's small replay table can remain unused.

## Local verification

- PocketBase 0.40.4 with the project's actual migrations and two temporary databases, a local TLS proxy and an SMTP capture server. Tested the invitation, existing invitation recovery, user OTP generation and login, forgery, replay, expiry, URL mismatch, invalid value, suppression, throttling and suspension. The fixture creates the test user separately. It does not click the invitation in a browser.
- Run PB_BIN=/absolute/path/to/pocketbase node deploy/nyayasetu/test/mail-integration.mjs with Node 22+ and OpenSSL from the project root.
- Root TypeScript check passed. Vitest passed 2,333 tests with four skips across two runs after installing the locked root, engine, browser, agent-worker and voice dependencies. The two voice ADC tests used K_SERVICE=local-adc-test with their loopback metadata stub because the workspace cannot inspect network interfaces. TZ=UTC was used. One stale engine test was aligned with the existing provider list. Runtime AI routing was unchanged.
- Compose configuration rendered with synthetic values. Shell and Node syntax were checked. Docker service restarts, Terraform, live Gmail delivery, customer networks, the actual SSH transfer and live browser sign-in still need staging verification.
