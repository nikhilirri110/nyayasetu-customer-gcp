# Nyaya Setu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A super admin console at `nyayasetu.councilgpt.com` that provisions a private, isolated Nyaya Setu instance per Indian firm at `<sub>.nyayasetu.councilgpt.com`, with licenses, usage, upgrades and backups. Medha's Law is the first firm, with a read-only copy of its cases.

**Architecture:** One set of images built from `v5-India`. Each firm is a docker compose project `ns-<sub>` with its own PocketBase, engine, app, voice and Gotenberg, on two private networks of its own. The live site's Traefik is attached to each firm's edge network at runtime. The console is the same app image in console mode, with its own PocketBase. A provisioner container (holding the Docker socket, on the console's private network only) runs the `ns` scripts. Instances expose a key-guarded internal API (`/api/ns/*`) that the console calls over Docker networks.

**Tech Stack:** Next.js 16 app, PocketBase (migrations in `infra/v5/pocketbase/pb_migrations`), Node/TypeScript engine (vitest), bash plus docker compose for provisioning, the AWS CLI for S3 backups, and Traefik v3.6 (existing).

**Spec:** `docs/superpowers/specs/2026-11-08-nyaya-setu-design.md`

## Global Constraints

- **Never touch the live site.** That means `/home/ubuntu/councilgpt`, its `.env.prod`, its containers, volumes and compose project `councilgpt`, its Traefik flags, and its cron. The only runtime action allowed on `councilgpt-traefik-1` is `docker network connect/disconnect ns-*-edge`.
- **Traefik names.** Labels must never use the router, service or middleware names `app`, `pb`, `voice`, `browser`, `sec-headers` or `pb-strip`. Every label name starts `ns-<sub>-` or `ns-console-`. Every Traefik-enabled container sets `traefik.docker.network=ns-<sub>-edge`.
- **Server layout.** Everything lives under `/opt/nyayasetu`; firm env files are mode 600. Backups go to `s3://$BACKUP_S3_BUCKET/nyayasetu/<sub>/` and `.../nyayasetu/_console/`. Keep 14 nightly backups; pre-upgrade backups are kept separately (newest 5).
- **Times:** backups at 01:30 IST, auto-upgrade at 02:00 IST, morning summary at 06:30 IST (channels app and email), evening hearing follow-up from 18:30 IST.
- **Product copy:** the product and the assistant are "Nyaya Setu", with "by CouncilGPT" on sign-in and in email footers. Say "case" everywhere, never "matter", in anything a lawyer reads. Never use the em dash character in UI, copy or generated output. The assistant is "it", never "she".
- **Firm instances:** `COUNTRY_CODE=IN`. The phone line, Lisa's browser, mail and calendar connectors and the Drive picker are off, and their buttons are hidden.
- **Expired license or budget:** `license_hold` stops AI work (engine model calls, voice tickets, transcription). Sign-in, reading and export keep working. `suspended` keeps today's behaviour (signs everyone out).
- **Money:** the budget is entered in rupees and converted with `inr_per_usd` (default 84) into `firms.ai_budget_usd`. The budget month is the calendar month in Asia/Kolkata.
- **Gates:** `npx tsc --noEmit`, `npx vitest run` (app), `cd engine && npx vitest run`, `cd voice && npx vitest run`. ESLint checks nothing in this repo.

## Review Focus

1. **A subdomain that is not a safe DNS label** (uppercase, spaces, `--`, reserved names `www`, `console`, `admin`, `api`, `traefik`, `mail`, or a name already used): the console refuses it before anything is created. *Test in Task 6.*
2. **A provision that fails halfway** (bad image, port, PocketBase never healthy): the firm is marked `failed` with the error in its events, and `ns destroy <sub>` cleans up containers, networks and the Traefik attachment completely. *Test in Task 5.*
3. **The live site is redeployed during the night** (Traefik recreated): firm sites come back within a minute through the re-attach timer. *Test in Task 5.*
4. **The license expires or the budget runs out while a lawyer is mid-task:** the next model call, voice start or transcription fails with a plain message naming the reason. Reading and export still work, and the banner shows. *Test in Task 3.*
5. **Copy from the live site interrupted or run twice:** the import is idempotent (a source id map is stored) and never writes to the source. *Test in Task 7.*

---

### Task 1: Rename to Nyaya Setu

**Files:**
- Create: `scripts/nyayasetu-rename.mjs` (codemod with `--check` mode), `__tests__/nyayasetu-brand.test.ts`
- Modify: user-facing strings in `app/**`, `components/**`, `lib/os/**`, `engine/src/**`, `voice/src/**`, `infra/v5/pocketbase/pb_hooks/**`, plus `public/brand` wordmark usage in the sidebar, login and emails

**Interfaces:**
- Produces: `lib/brand.ts` exporting `BRAND = { product: 'Nyaya Setu', agent: 'Nyaya Setu', by: 'by CouncilGPT' }` (shared by app and console).

- [ ] **Step 1: Write the failing test.** `nyayasetu-brand.test.ts` runs `node scripts/nyayasetu-rename.mjs --check`. It expects exit 0 and an empty list of remaining user-facing `Lisa` and `CouncilGPT` strings. It skips code identifiers (`LisaOrb`, `lisa_state`, file names and imports) and files listed in the script's `ALLOW` list.
- [ ] **Step 2: Run it** with `npx vitest run __tests__/nyayasetu-brand.test.ts`. It should fail and list the files.
- [ ] **Step 3: Write the codemod and run it.**
  - What it replaces: string literals, template text and JSX text, swapping `Lisa` for `Nyaya Setu` and `CouncilGPT` for `Nyaya Setu`. It handles `Lisa's` → `Nyaya Setu's`.
  - Pronouns: after the codemod, hand-fix the sentences that use she/her for the assistant (`grep -rnE "\b(she|her|She|Her)\b"` near "Nyaya Setu"), rewording them to "it" or to the name.
  - Prompts: in engine and voice prompts, "You are Lisa" becomes "You are Nyaya Setu".
- [ ] **Step 4: Run all four gates.** Fix any test that asserts the old copy by updating its expected strings.
- [ ] **Step 5: Commit** `feat(nyayasetu): the product and the assistant are Nyaya Setu`.

### Task 2: One image for any host, and console/instance roles

**Files:**
- Modify: `Dockerfile.os` (default `NEXT_PUBLIC_OS_PB_URL=/pb`), `next.config.ts` (CSP adds no host when the PocketBase URL is relative: `'self'` already covers same-origin `https`/`wss`), `lib/os/platform.ts`, `app/platform/layout.tsx`
- Create: `lib/os/ns-role.ts`, `__tests__/ns-role.test.ts`

**Interfaces:**
- Produces: `nsRole(): 'console' | 'instance' | 'off'`, read from `NS_ROLE`.
- Produces: `requirePlatformAccount` throws `HttpError(404)` when `nsRole() === 'instance'`.
- Produces: `app/platform/*` renders `notFound()` on an instance. On the console, `/platform` redirects to `/console`.

- [ ] **Step 1: Write the test.** `ns-role.test.ts` covers three cases:
  - `nsRole()` returns `'off'` when `NS_ROLE` is unset and `'console'` when it is `console`.
  - With `NS_ROLE=instance`, `requirePlatformAccount(req)` rejects with status 404.
  - The CSP built with `NEXT_PUBLIC_OS_PB_URL=/pb` has `connect-src` containing `'self'` and no `localhost` in production.
- [ ] **Step 2: Implement it, then run the gates.**
- [ ] **Step 3: Commit** `feat(nyayasetu): one image for console and instances`.

### Task 3: License, features and the instance API

**Files:**
- Create:
  - `lib/os/license.ts`: pure.
  - `lib/os/license-server.ts`.
  - `app/api/ns/_lib.ts`.
  - Routes: `app/api/ns/firm/route.ts`, `app/api/ns/license/route.ts`, `app/api/ns/people/route.ts`, `app/api/ns/people/[id]/route.ts`, `app/api/ns/usage/route.ts`, `app/api/ns/health/route.ts`.
  - `app/api/os/firm/license/route.ts`: the banner state for signed-in users.
  - Tests: `engine/src/license.ts`, `__tests__/license.test.ts`, `__tests__/ns-api.test.ts`, `engine/__tests__/license.test.ts`.
- Modify:
  - `engine/src/budget.ts`: IST month; adds voice and transcription cost from `usage_daily`; expiry hold.
  - `app/api/os/voice/session/route.ts` and `lib/os/transcribe.ts`: call `assertAiAllowed`.
  - The app shell: a banner when on hold.
  - `engine/src/workflow/causelist.ts:460`: skips firms whose `causelists` feature is off.

**Interfaces:**
- Produces: `type License = { seats: number; expires_on: string /* YYYY-MM-DD or '' */; budget_inr: number; inr_per_usd: number; features: { voice: boolean; causelists: boolean } }`, stored at `firms.settings.license`. It also mirrors `firms.seats` and `firms.ai_budget_usd = budget_inr / inr_per_usd`.
- Produces: `licenseHold(l: License | undefined, spentUsd: number, capUsd: number, todayIst: string): '' | 'expired' | 'budget'` in both `lib/os/license.ts` and `engine/src/license.ts`. The two copies are identical: the engine cannot import from the app.
- Produces: `assertAiAllowed(firmId: string): Promise<void>` throws `HttpError(402, message)`. The messages are "This firm's Nyaya Setu license ended on <date>. Ask CouncilGPT to renew it." and "This firm's AI budget for <Month> is used. Ask CouncilGPT to raise it."
- Produces: `requireConsoleKey(req: Request): void`. It throws 404 unless `nsRole()==='instance'`, `authorization: Bearer <NS_CONSOLE_KEY>` matches (timing-safe), and the request has none of `x-forwarded-for`, `x-real-ip` or `x-forwarded-host` (Traefik always adds them).
- The `/api/ns/*` routes:
  - `POST /api/ns/firm` takes `{name, admin:{name,email}, license}`. It creates the instance's single firm if absent, with workflow flags `daily_brief`, `hearing_capture`, `calendar` and `closure_workflow` on, `email_triage` and `web_browser` off, and `voice_agent` set to `features.voice`. It invites the admin by email. It returns `{firm, links}`. Calling it again with the same name returns the existing firm.
  - `PUT /api/ns/license` takes a `License`.
  - `POST /api/ns/people` takes `{name,email,role}`. It checks the seat count and invites by email.
  - `PATCH /api/ns/people/[id]` takes `{disabled:boolean}`.
  - `GET /api/ns/usage` returns `{month, spent_usd, model_calls, tokens_in, tokens_out, voice_minutes, transcribe_minutes, active_people, seats, cases, hold}`.
  - `GET /api/ns/health` returns `{ok, version: GIT_COMMIT}`.

- [ ] **Step 1: Write the tests.**
  - `license.test.ts`:
    - `licenseHold` returns `'expired'` when `todayIst > expires_on`, and `''` on the expiry day itself.
    - It returns `'budget'` when `spent >= cap > 0`, and `''` when `cap == 0`.
  - `engine/__tests__/license.test.ts`:
    - The month start for `2026-11-30T19:00:00Z` is `2026-11-30 18:30:00` UTC (IST rolls over).
    - `assertBudget` throws when the firm is expired.
  - `ns-api.test.ts`:
    - `requireConsoleKey` rejects a wrong key, a missing key and a request carrying `x-forwarded-for`, and rejects everything when `NS_ROLE` is not `instance`.
    - `POST /api/ns/firm` is idempotent.
    - People beyond the seat count get 409.
- [ ] **Step 2: Run them.** They fail.
- [ ] **Step 3: Implement.** Usage reads `events` (model.call) and `usage_daily` for the IST month.
- [ ] **Step 4: Run the gates.** They pass.
- [ ] **Step 5: Commit** `feat(nyayasetu): licenses, feature switches and the console API on instances`.

### Task 4: Shared cause-list reader

**Files:**
- Create: `engine/src/causelist/remote.ts`, `engine/src/causelist-server.ts`, `engine/__tests__/causelist-remote.test.ts`
- Modify: `engine/src/workflow/causelist.ts` (`defaultDeps().providers` uses remote providers when `CAUSELIST_SOURCE_URL` is set), `engine/src/index.ts` (when `ENGINE_ROLE=causelist`, start only the cause-list server, with no PocketBase)

**Interfaces:**
- Produces: `remoteProvider(code: CourtCode, base: string): CourtProvider`. It wraps three calls:
  - `GET {base}/causelist/{code}/dates` returns `string[]`.
  - `GET {base}/causelist/{code}/{date}/halls` returns `CourtHall[]`.
  - `POST {base}/causelist/{code}/{date}/hall` with a `CourtHall` body returns `HallList`.
  - A 503 with `{blocked:true}` becomes `BlockedError`; any other error becomes `ExtractionError`.
- Produces: `startCauselistServer(port = 8797, providers = PROVIDERS)`. It caches each response for 10 minutes keyed by path and body, and joins identical in-flight requests. It uses the existing per-site gates.

- [ ] **Step 1: Test.** A fake provider counts calls. Two concurrent and one later `fetchHall` for the same hall within 10 minutes make exactly 1 upstream call. A `BlockedError` upstream reaches the client as a `BlockedError`.
- [ ] **Step 2: Implement, then run the engine gate.**
- [ ] **Step 3: Commit** `feat(nyayasetu): one shared cause-list reader for all firms`.

### Task 5: Firm and console compose, the `ns` CLI, the provisioner

**Files:**
- Create under `deploy/nyayasetu/`:
  - `ns`: bash CLI.
  - `lib.sh`.
  - `firm.compose.yml`.
  - `console.compose.yml`: services `pocketbase`, `app` (`NS_ROLE=console`), `provisioner` and `causelist`.
  - `base.env.example`.
  - `provisioner/Dockerfile`: `docker:27-cli` plus `nodejs`, `bash`, `jq` and `aws-cli`.
  - `provisioner/server.mjs`.
  - `systemd/ns-traefik-attach.service` and `systemd/ns-traefik-attach.timer`.
  - `cron.d/nyayasetu`.
  - `README.md`: the runbook.
  - `test/ns.bats`, or `test/ns.test.sh` if bats is missing.

**Interfaces:**
- CLI: `ns build [--ref <git ref>]` builds `nyayasetu-{app,engine,voice,pocketbase}:<short sha>` and writes `/opt/nyayasetu/versions` (newest first). It refuses to run while a `councilgpt` compose build is running, and runs with `nice -n 10`.
- CLI: `ns console-up` and `ns console-backup`.
- CLI: `ns provision <sub> <version>` performs these steps:
  1. Validates the subdomain against `^[a-z][a-z0-9-]{1,30}[a-z0-9]$`, rejects reserved and used names, and requires at least 8 GB free disk.
  2. Writes `firms/<sub>/.env` from `base.env` plus newly generated secrets.
  3. Creates networks `ns-<sub>-int` and `ns-<sub>-edge`.
  4. Starts `docker compose -p ns-<sub>`.
  5. Attaches Traefik and the console app to `ns-<sub>-edge`.
  6. Waits until it is healthy.

  It prints JSON `{sub, version, console_key}` and exits non-zero on failure, leaving a state the next command can clean up.
- CLI: `ns upgrade <sub> <version>`, `ns rollback <sub>`, `ns backup <sub>|all`, `ns restore <sub> <s3 key>`, `ns suspend <sub>`, `ns resume <sub>`, `ns destroy <sub>`, `ns destroy-all`, `ns attach`, `ns status [--json]`.
  - `upgrade` and `rollback` always take a backup first.
  - `rollback` returns to `previous_version` and restores the pre-upgrade backup.
  - `attach` is idempotent and re-attaches Traefik and the console to every `ns-*-edge`.
- `firm.compose.yml` services:
  - `pocketbase`: no `S3_*`, no `BACKUP_S3_*`.
  - `engine`: `CAUSELIST_SOURCE_URL=http://ns-causelist:8797`, with the engine attached to the external `ns-causelist` network.
  - `app`: `NS_ROLE=instance`, `NS_CONSOLE_KEY`, `APP_URL=https://<sub>.nyayasetu.councilgpt.com`, `VOICE_WS_URL=wss://<sub>.../voice/ws`. The phone, browser and connector variables are empty.
  - `voice`.
  - `gotenberg`.

  Only `app` (router `ns-<sub>-app`, Host) and `voice` (router `ns-<sub>-voice`, Host plus PathPrefix `/voice/`) carry Traefik labels. Each has its own `ns-<sub>-hdr` headers middleware. PocketBase is reached only through the app's `/pb` proxy.
- Provisioner: `POST /jobs {cmd, args}` is HMAC-SHA256-signed with `NS_PROVISIONER_KEY` over the body and a timestamp (±5 min). It runs only allow-listed `ns` subcommands, serially, and returns `{job, status, output}`. Status is available at `GET /jobs/:id`. It listens only on `ns-console-int`.

- [ ] **Step 1: Write `test/ns.test.sh`** (runs on the server and locally with Docker). It checks five things:
  - The subdomain validator rejects `Medha`, `a`, `www`, `x--y` and `-x`, and accepts `medhaslaw`.
  - `ns provision nstest <version>` reaches healthy, and `curl -sk --resolve nstest.nyayasetu.councilgpt.com:443:127.0.0.1 https://nstest.nyayasetu.councilgpt.com/api/version` returns 200.
  - After `docker network disconnect ns-nstest-edge councilgpt-traefik-1` and `ns attach`, the site answers again.
  - `ns destroy nstest` leaves no `ns-nstest` containers, networks or volumes.
  - The provisioner rejects an unsigned job and a job signed more than 5 minutes ago.
- [ ] **Step 2: Implement.** Then run the validator and the provisioner-signature parts locally (no Docker needed).
- [ ] **Step 3: Commit** `feat(nyayasetu): provisioning, per-firm compose, ns CLI`.

### Task 6: Console app

**Files:**
- Create:
  - `infra/v5/pocketbase/pb_migrations/1790003000_nyayasetu_console.js`: `ns_firms` and `ns_events`, superuser-only rules.
  - `lib/os/console.ts`: provisioner client, instance client, rupee conversion, subdomain rules shared with Task 5's regex.
  - Pages: `app/console/layout.tsx`, `app/console/page.tsx`, `app/console/firms/new/page.tsx`, `app/console/firms/[sub]/page.tsx`.
  - API routes: `app/api/console/firms/route.ts`, `app/api/console/firms/[sub]/route.ts`, `app/api/console/firms/[sub]/[action]/route.ts`, `app/api/console/versions/route.ts`.
  - A usage poller in `instrumentation.ts`, active only when `NS_ROLE=console`.
  - `__tests__/console.test.ts`.

**Interfaces:**
- `ns_firms` fields: `sub` (unique), `name`, `server` (default `india-1`), `status` (`provisioning|active|failed|suspended|destroyed`), `version`, `previous_version`, `auto_upgrade` (bool, default false), `license` (json `License`), `admin_email`, `admin_name`, `console_key` (hidden), `usage` (json from `/api/ns/usage`), `usage_at`, `last_backup`, `last_error`.
- `ns_events` fields: `firm`, `kind`, `summary`, `detail`, `created`.
- Actions: `upgrade`, `rollback`, `backup`, `suspend`, `resume`, `auto-upgrade` (toggle), `people` (add or deactivate), `license`. Every action writes an `ns_events` row. Long actions return a job id, and the page polls it.
- Console scheduler (in `instrumentation.ts`, console only): usage every 10 minutes. At 02:00 IST it runs `upgrade` to the newest version for firms with `auto_upgrade` on that are behind. The firm list shows server free disk and memory from `ns status --json`.
- Host cron (`cron.d/nyayasetu`, `CRON_TZ=Asia/Kolkata`): `30 1 * * * root /opt/nyayasetu/src/deploy/nyayasetu/ns backup all && ns console-backup`.
- Auth: every `/api/console/*` route and `/console` page uses the existing `requirePlatform` (password plus authenticator) and throws 404 unless `nsRole()==='console'`.
- Onboarding form fields:
  - Firm name.
  - Subdomain (suggested with `slugify` with dashes removed, editable, checked live).
  - Admin name and email.
  - Seats.
  - Expiry date.
  - Monthly AI budget (₹).
  - Voice on/off.
  - Cause lists on/off.

  Submitting runs, in order: `ns provision`, then `POST /api/ns/firm`, then `PUT /api/ns/license`. Progress shows as named steps.

- [ ] **Step 1: Test.** `console.test.ts` covers four things:
  - Subdomain rules match the shell regex and the reserved list.
  - Rupees convert to dollars: `budget_inr 8400, inr_per_usd 84` gives `ai_budget_usd 100`.
  - The provisioner request signature verifies.
  - Every `/api/console` route returns 404 when `NS_ROLE` is not `console`.
- [ ] **Step 2: Implement.** Use the `impeccable` skill for the three pages, in the existing design system.
- [ ] **Step 3: Run the gates, then commit** `feat(nyayasetu): super admin console`.

### Task 7: Copy a firm from the shared India site

**Files:**
- Create: `engine/scripts/ns-import-shared.ts`, `engine/__tests__/ns-import-shared.test.ts`
- Read first: the existing importers in `engine/scripts/` (`ls engine/scripts | grep -i import`). Reuse their collection order and id remapping.

**Interfaces:**
- Run: `npx tsx scripts/ns-import-shared.ts --source <url> --source-admin <email> --source-password-file <file> --firm <id> --target <url> --target-admin ... [--dry-run]`. Through `ns import-shared <sub> <firm id>`, it runs in a one-off engine container that joins `ns-<sub>-int` and reads the live PocketBase at `http://host.docker.internal:8090` (loopback port of the live site).
- Behaviour:
  - It uses only GET on the source; a test asserts the source client never issues another method.
  - It copies the collections the spec lists, in dependency order, keeping a map from source id to target id in the target collection `ns_import_map` (added in Task 6's migration). Running it again skips records already copied.
  - Files are downloaded through the source's files API with a superuser file token and uploaded to the target.
  - People are created with `disabled: true`, `suspended_with_firm: false`. The instance admin is added to every case's `team`.
  - It writes one audit event to the target: "Copied from the shared India site on <date>: N cases, M documents".
  - It prints counts per collection for source and target.

- [ ] **Step 1: Test.**
  - Against two fake PocketBase clients: a second run creates nothing new.
  - The source client records only GET calls.
  - Copied users are disabled.
  - Remapped relations point at target ids.
- [ ] **Step 2: Implement, then run the engine gate.**
- [ ] **Step 3: Commit** `feat(nyayasetu): read-only copy of a firm from the shared India site`.

### Task 8: The lawyer's day

**Files:**
- Modify:
  - `engine/src/workflow/scheduler.ts`: when `NS_ROLE=instance`, every active user without a `brief_morning` schedule gets one at `06:30` `Asia/Kolkata` with channels `['app','email']`, once.
  - `engine/src/workflow/brief.ts`: hearings first, each with court, hall, item and bench, in the email and in Today.
  - `engine/src/workflow/hearing-update.ts`: adds an email channel alongside push, linking to the case's hearing update page. It sends one email per person per evening, listing every listed case.
  - Calendar: hearings from cause lists and journey next dates, plus deadlines, all appear in the firm calendar. Fix whatever is missing.
  - Today: a "What happened in court?" card for yesterday's and today's listed cases that have no update.
- Tests: extend `engine/__tests__` for the schedule sweeper (idempotent; skips disabled users; uses 06:30 IST) and for the hearing-update email (one per person, with a link per case).

- [ ] **Step 1: Write the tests, then run them.** They fail.
- [ ] **Step 2: Implement, then run the gates.** They pass.
- [ ] **Step 3: UI pass.** Use the `impeccable` skill on sign-in, Today, Cases, the case Court tab, Calendar and the Nyaya Setu panel. Remove what cannot work on an instance: connectors, the phone line, the browser, the US wording. Check in the browser against a local stack, at desktop and mobile widths.
- [ ] **Step 4: Commit** `feat(nyayasetu): morning cause-list summary, evening follow-up, calendar, UI pass`.

### Task 9: Deploy, copy Medha's Law, prove backups and upgrades

- [ ] **Step 1: Prepare the server.**
  - Push `v5-India`. On the server, clone it to `/opt/nyayasetu/src`.
  - Create `base.env` from the live `.env.prod`, copying only the shared keys: AI keys, `GCP_*`, `INDIAN_KANOON_API_KEY`, `SMTP_*`, `BACKUP_S3_*`, `MODEL_*`, `ALLOWED_MODELS`, `LLM_*`, `OPENROUTER_*`, `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD`. Copy `.secrets/gcp.json`.
- [ ] **Step 2: Start Nyaya Setu.**
  - Run `ns build`, then `ns console-up`, then install the systemd timer and the cron file.
  - Expected: `https://nyayasetu.councilgpt.com` serves the console sign-in with a valid certificate, and `https://app.in.councilgpt.com/api/version` is unchanged.
- [ ] **Step 3: Rehearse on a scratch firm.**
  - Run `test/ns.test.sh` on the server with the scratch firm `nstest`.
  - Then `ns import-shared nstest <Medha's Law firm id> --dry-run`, then a real run into `nstest`. Case and file counts must match the source.
  - Then `ns backup nstest` and `ns restore nstest <key>` (counts unchanged), `ns upgrade nstest <same version>` and `ns rollback nstest`.
  - Finally `ns destroy nstest`.
- [ ] **Step 4: Provision Medha's Law.**
  - Provision `medhaslaw` through the provisioner API, the same path the console uses: `ns provision`, then `POST /api/ns/firm` with admin themanth2012@gmail.com, then the license (seats 10, expiry 2027-02-08, ₹25,000 a month, voice on, cause lists on). Record the firm in the console's `ns_firms`.
  - Run `ns import-shared medhaslaw <id>`.
  - Confirm SES accepted the invitation email (app logs).
- [ ] **Step 5: Watch the first nightly run.** At 01:30 IST the backups must appear in S3 under `nyayasetu/medhaslaw/` and `nyayasetu/_console/`.
- [ ] **Step 6: Final check, then commit the runbook and the status.**
  - The live site is healthy and its containers' start times are unchanged.
  - Every `ns-*` container is healthy.
  - Memory and disk headroom are recorded in `deploy/nyayasetu/README.md`.
