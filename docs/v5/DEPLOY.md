# Deploying the live sites

| Branch | What it is | Deploys to |
|---|---|---|
| `v5-matter-os` | Core branch. All work lands here (CI: env schema, types, tests). | nothing |
| `matter-os-in` | What runs in India. | app.in.councilgpt.com |
| `matter-os-us` | What runs in the US. | app.us.councilgpt.com |

## Ship a site

1. Land the work on `v5-matter-os` (CI must be green).
2. Open a PR from `v5-matter-os` into `matter-os-in` or `matter-os-us` and merge it. The merge is the approval.
3. GitHub Actions (`Deploy site`) checks the branch, runs the checks, then deploys on the server:
   - checks the server's `.env.prod` against `deploy/env.schema` (stops before changing anything if a variable is missing or malformed);
   - rebuilds the app, plus PocketBase, the engine or voice only if their code changed;
   - takes a PocketBase backup first when PocketBase restarts (migrations run at start);
   - keeps the running images, builds while they serve, then swaps;
   - waits until `/login`, `/pb/api/health` and `/api/version` (the new commit) answer;
   - if not, rolls the server back to the commit it was running, on the kept images (no rebuild), and fails the run;
   - prunes old images after a healthy deploy.

Health checks, alerts, file backups, CERT-In and the browser firewall: [OPS.md](OPS.md).

Ship India first when a change touches the database or the engine: it has less traffic.
To redeploy a site without a new merge: Actions, Deploy site, Run workflow, pick the site.

## Rules

- Site branches only ever contain commits from `v5-matter-os` (the deploy refuses anything else). Fix forward on `v5-matter-os`, then merge into the site.
- Site differences are configuration, not code: `COUNTRY_CODE` and the rest of each server's `~/councilgpt/.env.prod`.

## Credentials per site

India and US have separate credentials (AWS IAM users, buckets, SES SMTP users, SNS topics, generated secrets; Plivo only on US). They live only in each server's `.env.prod` (chmod 600) and `.secrets/gcp.json`; private copies in `DEPLOYMENT.private.md` and `.secrets/env.prod.{in,us}` on the owner's machine.

`deploy/env.schema` is the contract: every variable, which site needs it, and the format a valid value has (for example `S3_BUCKET` must be `councilgpt-in-files` on India and `councilgpt-us-files` on US, `SMTP_HOST` must be the SES endpoint of that site's region).

Adding a variable:
1. Add it to `docker-compose.prod.yml` and a row to `deploy/env.schema` (CI fails if the schema misses a variable compose reads).
2. Put the value in each server's `.env.prod` that needs it (`ssh ubuntu@app.<in|us>.councilgpt.com`, edit `~/councilgpt/.env.prod`), and in the private copies.
3. Check a server by hand: `cd ~/councilgpt && bash deploy/check-env.sh in` (or `us`). It prints names only, never values.

JSON values such as `FCM_SERVICE_ACCOUNT_JSON` go on one line, single-quoted (`FCM_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}'`) or unquoted, never in double quotes: the JSON's own quotes end a double-quoted value, and Compose turns the private key's `\n` escapes into real line breaks there. The engine then logs that the JSON is invalid and sends no push.

GitHub holds no application secrets. Each site has a GitHub environment (`in`, `us`) with only `DEPLOY_SSH_KEY` (a key that can log in as `ubuntu` on that server, comment `github-actions-deploy-<site>`) and `DEPLOY_KNOWN_HOSTS` (the server's host keys, so the workflow cannot be pointed at another machine). To revoke: remove that line from the server's `~/.ssh/authorized_keys`.

## Turning Lisa's browser on for India

Court portals (case status, eFiling 3.0, court fee) run in Lisa's own browser on the India server: nothing runs on the advocate's laptop and court data stays in India. The code is the same on both sites; India only needs configuration, done by the owner over SSH with the user's OK. No server or compose change is needed.

1. **Key.** On the India server, `openssl rand -hex 32` and add to `~/councilgpt/.env.prod` (and the private copy `.secrets/env.prod.in`):
   ```
   BROWSER_ENABLED=1
   BROWSER_KEY=<64 hex characters>
   ```
   Optional: `BROWSER_MAX=4` (Chromes at once; each needs about 1 GB of memory), `MODEL_BROWSER=`. `deploy/env.schema` keeps these optional for `in`, so nothing breaks before this step. Check with `bash deploy/check-env.sh in`.
2. **Deploy.** With `BROWSER_ENABLED=1` in `.env.prod`, `deploy/server-deploy.sh` adds the compose profile `browser`, builds the browser image and starts it (the engine gets `BROWSER_URL`, the app the live-view tickets). Redeploy India from Actions (Deploy site, Run workflow, `in`) or merge the next change.
3. **Egress firewall** (the fence under the browser's address guard), once, then on every reboot:
   ```
   sudo bash deploy/browser-egress.sh            # shows the rules
   sudo bash deploy/browser-egress.sh --apply
   ```
   plus the root crontab line `@reboot sleep 60 && bash /home/ubuntu/councilgpt/deploy/browser-egress.sh --apply`. The rules only see traffic between containers when the host filters bridged traffic: `modprobe br_netfilter`, `sysctl -w net.bridge.bridge-nf-call-iptables=1 net.bridge.bridge-nf-call-ip6tables=1`, and persist both (`/etc/modules-load.d/councilgpt-browser.conf` with `br_netfilter`, `/etc/sysctl.d/99-councilgpt-browser.conf`). Both servers had this missing until 2026-10-20 (fixed then). Check the engine is not reachable from the browser:
   `docker exec councilgpt-browser-1 node -e "fetch('http://engine:8787/healthz').then(()=>console.log('REACHABLE: rules not working'),()=>console.log('blocked'))"`.
4. **Chrome sandbox.** If the browser log says "No usable sandbox", see OPS.md (Lisa's browser): fix `kernel.apparmor_restrict_unprivileged_userns` on the host; `BROWSER_SANDBOX=0` only as a last resort.
5. **Profiles.** Each matter's browser keeps its own Chrome profile (portal sign-ins) on the `browser_profiles` volume, under `firm-<firm id>/`. It stays on the India server. "Forget this browser" on a matter removes its profile. The volume is not in the PocketBase backup; it holds sessions, not records, so losing it only means signing in to the portals again.
6. **Per firm.** A firm admin turns the browser on in Admin, Model governance (`web_browser`). Until then the Court portals panel says it is off.
7. **Smoke test** (a real matter on the pilot firm, with the advocate watching): Court portals, Check case status on the TSHC CSIS. Lisa opens the page with the case number, the CAPTCHA goes to the advocate (push on the phone, live view), she records what she reads as a suggested journey event. Then e-filing up to the first acknowledgement only (no submit), to see the acknowledgement sheet with the fields, documents and screenshot.

Portal reachability from the India server is not yet tested: `services.tshc.gov.in` and `efiling.sci.gov.in` refused connections during research; `filing.ecourts.gov.in`, `csis.tshc.gov.in`, `aphc.gov.in` and `pay.ecourts.gov.in` loaded. Try each portal once in the smoke test. Lisa never solves a CAPTCHA and the browser has no CAPTCHA solver: keep it that way (advocates are liable for everything done under their e-filing login).

## Local hooks

`npm install` sets `core.hooksPath` to `.githooks`:
- pre-commit: refuses `.env*`/`.secrets/`/key files and pasted keys (AWS, Anthropic, OpenRouter, Stripe, private keys), and em dashes in product code.
- pre-push: env schema coverage, type check, tests.

## Manual fallback

`bash scripts/deploy-sites.sh [in|us|both]` still deploys the pushed `v5-matter-os` directly from a laptop, without the env check or rollback. Prefer the branches.
