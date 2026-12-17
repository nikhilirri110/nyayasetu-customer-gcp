# Nyaya Setu: a private CouncilGPT instance per Indian firm

Branch `v5-India` (from `v5-matter-os` at ce7b6ec). An experiment, kept apart from the existing product so it can be thrown away in a week without leaving anything behind.

## Why

Today one India deployment (`app.in.councilgpt.com`) holds every firm in one database, separated by access rules. Firms will buy Nyaya Setu as a **private deployment**: each firm gets its own instance (its own database, files, engine and address), and later its own server. Tonight proves the idea on the existing India server: a super admin onboards a firm in a form, the firm's instance starts on its own subdomain, and the firm's lawyers can use it the next morning.

What a lawyer at the firm should be able to do:
- Talk to Nyaya Setu (text and browser voice in English, Telugu or Hindi) and open cases from a conversation, call or documents.
- At 6:30 IST, get the day's cause list summary by email and on Today: which court, which hall, which item, which case.
- Have their cases followed up for them: in the evening, Nyaya Setu asks what happened in court for each case that was listed, so the lawyer can record the result and next date immediately.
- See one firm calendar with hearings, deadlines and due dates.

## Goals

1. **Console** at `https://nyayasetu.councilgpt.com`: the super admin's panel. Sign-in is the existing super admin method (themanth2012@gmail.com, password plus authenticator code).
2. **Onboard a firm** in one form: firm name, subdomain (suggested from the name, for example `medhaslaw`), first admin's name and email, seats, license expiry date, monthly AI budget in rupees, and features (voice, cause lists). Submitting it provisions the instance and emails the admin an invitation. Firm accounts are created only from the console.
3. **Firm instance** at `https://<sub>.nyayasetu.councilgpt.com`: the v5 app with one firm in it, India settings (`COUNTRY_CODE=IN`), and its own PocketBase, files, engine, voice and PDF converter in its own containers.
4. **License controls**, set in the console and enforced by the instance:
   - Seats: the most people who can be active.
   - Expiry date and monthly AI budget: when either runs out, Nyaya Setu stops doing AI work. People can still sign in, read and export their cases, and a banner says why.
   - Features: voice and cause lists can each be on or off.
5. **Usage** in the console for each firm: tokens and cost this month (shown in rupees), model calls, active people, and the last backup.
6. **Upgrades** from the console. Each firm runs a named version (the git commit of its images). Clicking **Upgrade** takes a backup, then moves the firm to the newest built version. **Roll back** returns the firm to its previous version and restores the backup taken before the upgrade. Each firm also has an **Auto-upgrade** switch, off by default. When it is on, the firm upgrades at 02:00 IST if a newer version exists.
7. **Backups**: every night at 01:30 IST, each firm's database and files go to the India site's existing S3 backup bucket under `nyayasetu/<sub>/`. The 14 newest are kept. A backup is also taken before every upgrade. The console's own database is backed up the same way under `nyayasetu/_console/`. One command restores a firm from any backup. A restore drill is run on a scratch firm before handover.
8. **Rename**: the product and the assistant are both Nyaya Setu, with "by CouncilGPT" in small print. The India site already calls a matter a case, and that stays.
9. **First firm**: Medha's Law at `medhaslaw.nyayasetu.councilgpt.com`. Its first admin is themanth2012@gmail.com for now; more people can be added from the console later. Medha's Law is already a real firm on the shared India site, with about 72 cases. Its cases are **copied** into the new instance, and the live site's Medha's Law is left exactly as it is (see "Copying Medha's Law").
10. **Lawyer experience**: polish what is missing on the screens a lawyer uses every day (sign-in, Today, Cases, a case's Court tab, Calendar, Nyaya Setu chat). The work is listed under "Experience" below.

## Non-goals (tonight)

- The phone app, the Plivo phone line and Lisa's browser stay off for firm instances. The phone line has one number and stays with the existing India site.
- Gmail, Outlook and Google Drive connections: their sign-in redirect addresses are registered for `app.in.councilgpt.com`, so they cannot work on new subdomains until each vendor's redirect list is updated. The connect buttons are hidden on firm instances.
- Placing firms on other servers or clouds. The design keeps a "server" field for each firm (always this India server for now) so a later version can provision elsewhere.
- Payments and invoices.
- Merging anything back into `v5-matter-os`, `matter-os-in` or `dev`.

## Anti-goals: these would make it a failure even if it works

- Any change to the existing India site: its containers, database, `.env.prod`, its checkout under `/home/ubuntu/councilgpt`, or its Traefik configuration.
- One firm being able to reach another firm's database, files or engine.
- A deploy that pushes to `matter-os-in` or `matter-os-us`. Those branches deploy the live sites.
- Lost data with no way back: no upgrade without a backup first.

## Constraints and facts

- India server: `root@app.in.councilgpt.com` (217.217.250.59), key `~/.ssh/councilgpt_servers_ed25519`. It has 6 vCPU, 11 GB RAM (about 8 GB free) and 39 GB free disk. The existing site uses about 1.4 GB. Each firm instance needs about 1.3 GB, so this server holds the console plus about four firms.
- Traefik v3.6 already runs there as `councilgpt-traefik-1`. It reads Docker labels (`exposedbydefault=false`) and issues Let's Encrypt certificates per host over HTTP (resolver `le`). New subdomains therefore need only a DNS record and labels, with no Traefik configuration change.
- DNS is Cloudflare. Two A records, set to DNS only: `nyayasetu.councilgpt.com` and `*.nyayasetu.councilgpt.com`, both pointing to 217.217.250.59. Today both names fall through to the existing `*.councilgpt.com` wildcard and point at another server (209.126.86.229).
- Secrets: the AI keys, Gemini and GCP key, Indian Kanoon key, SES SMTP and backup S3 credentials are copied from the existing India `.env.prod` into a separate Nyaya Setu base file. Per-firm secrets (PocketBase admin, engine key, voice secret, platform secret, connector key) are generated for each firm.
- Email goes from `no-reply@notify.councilgpt.com` through SES, branded Nyaya Setu.

## How it is built (decided)

**Where it lives.** Everything is under `/opt/nyayasetu` on the server:
- `src/`: a checkout of `v5-India`.
- `base.env`: the shared secrets above.
- `console/`: the console's own data.
- `firms/<sub>/`: each firm's `.env`, with mode 600.

Docker compose projects are named `ns-console` and `ns-<sub>`. Images are tagged `nyayasetu-*:<commit>`, built once and shared by every firm.

**Isolation.** Each firm gets two Docker networks:
- a private network for its PocketBase, engine, voice and Gotenberg containers;
- an edge network (`ns-<sub>-edge`) that holds only that firm's public-facing containers.

The provisioner attaches the existing Traefik container to each firm's edge network with `docker network connect`. That is a runtime attachment, not a configuration change: the existing site's compose file and labels are untouched, and firms cannot see each other. If the existing site is redeployed and Traefik is recreated, those attachments are lost, so a one-minute systemd timer re-attaches Traefik to every `ns-*-edge` network.

**Console.** The same app image runs in console mode (`NS_ROLE=console`). It has its own small PocketBase holding:
- `ns_firms`: subdomain, name, server, version, previous version, license, features, status, usage snapshot;
- `ns_events`: provisioning, upgrade and backup history.

It reuses the existing `/platform` screens (onboarding form, firm list, usage, suspend), rewired so that a firm means an instance.

**Provisioner.** A small container on the console's private network with the Docker socket mounted. It is not reachable from the internet and accepts only requests signed with a key shared with the console. Its jobs are provision, upgrade, roll back, back up, restore, suspend and destroy. Each job is a script under `deploy/nyayasetu/` that can also be run by hand on the server (`ns provision medhaslaw`, `ns backup medhaslaw`, `ns restore medhaslaw <file>`).

**Console to instance.** The console talks to each instance through that instance's internal platform API. Each instance has its own console key, and the console reaches the instance over the private Docker network, never the internet. Through it the console:
- creates the firm and its first admin (reusing the existing one-pass onboarding);
- pushes the license (seats, expiry, budget, features);
- reads usage every 10 minutes.

Inside an instance, `/platform` is switched off: the console is the only super admin.

**Budget in rupees.** The engine already stops model work when a firm's month of spend reaches its AI budget. The console converts rupees to US dollars at a rate set in the console (default 84) and sends the dollar figure.

## Experience (the lawyer's day)

Most of this already exists on the India site; the work is to switch it on by default, word it for Nyaya Setu and fill the gaps.

- **6:30 morning summary.** The morning brief (`engine/src/workflow/brief.ts`) already lists today's hearings with court, hall, item and bench. Every new person gets a `brief_morning` schedule at 06:30 IST with channels app and email. Cause lists are read in the evening and again at 07:00. If the 07:00 read changes a listing, the existing "changed" notice goes out by email too.
- **Evening follow-up.** The hearing-update notice at 18:30 IST and the next-morning reminder already exist as phone pushes. On the web they become an email with a link to the case's hearing update page, plus a card on Today. The lawyer enters the result, the next date, or that the case is finished. Finishing a case starts the existing closing flow.
- **Calendar.** One firm calendar shows hearings (from cause lists and the journey), limitation and other deadlines, and due dates. Any gap found while checking is fixed.
- **UI pass.** Use the `impeccable` skill on sign-in, Today, Cases, the case Court tab, Calendar and the chat panel. Rename to Nyaya Setu, remove anything that only makes sense on the shared site (the US site, connectors that cannot work here, the phone line), and fix what looks unfinished.

## Rename approach

`v5-India` is a dedicated branch, so user-facing text changes from "Lisa" to "Nyaya Setu" in place (UI copy, emails, prompts, voice). Code names (components, files, database fields such as `lisa_state`) stay as they are, to keep the diff small. Copy that calls Lisa "she" is reworded rather than given a pronoun swap. The product name changes from "CouncilGPT" to "Nyaya Setu" wherever a lawyer sees it, with "by CouncilGPT" on sign-in and in email footers. The logo is a typographic wordmark for now.

## Order of work and what "done" means

1. Rename, the console's firm and instance model, provisioner scripts, per-firm compose file. Tests: the existing app, engine and voice suites still pass, and new unit tests cover license enforcement and the provisioner's argument handling.
2. Local run: console plus one firm, through the whole flow (onboard, invite, sign in, open a case, cause list, brief email to a test inbox).
3. Server: build the images, start the console, provision Medha's Law, confirm the certificates are issued and the invitation email arrives, then run a backup, a restore drill on a scratch firm and an upgrade.
4. Experience pass, redeploy, upgrade Medha's Law through the console.

It is done when the console is live at `nyayasetu.councilgpt.com`, Medha's Law is live at its subdomain with an invitation sent, the nightly backup has run once and a restore has been proven, and the existing `app.in.councilgpt.com` is still healthy and unchanged.

## Removing the experiment

`ns destroy-all` stops and removes every `ns-*` project, detaches Traefik from the `ns-*-edge` networks, removes them and deletes `/opt/nyayasetu`; backups stay in S3. After that, delete the two DNS records and the `v5-India` branch.

## Copying Medha's Law (decided by the owner: copy, nothing changes on the live site)

- **Read only.** The copy reads from the live site and never writes to it. Records are read through the live PocketBase API with the existing superuser credentials, filtered to Medha's Law's firm id. Files are read from the `councilgpt-in-files` bucket with the existing read credentials. No backup is created on the live PocketBase, because that would write to its disk and trigger its trimming.
- **What is copied:** the firm's cases with their documents and files, parties, issues, deadlines and hearings, journey events, notes, tasks, cause-list names and matches, and client and contact records. Each record gets a new id in the new instance, and every link between records is remapped.
- **What is not copied:** mailbox and calendar connections and their tokens, synced email, chat history with Lisa, audit history (the copy starts its own trail, opening with a "copied from the shared India site on <date>" event), push devices and sign-in codes.
- **People.** Medha's Law's people are copied as deactivated accounts, so their names show on cases and in history but they cannot sign in and get no email, briefs or cause-list notices. themanth2012@gmail.com is the only active person and is added to every case's team. The firm's lawyers are not told about the instance until you choose to invite them from the console.
- **No duplicate notices.** Because the copied people are deactivated, the firm's lawyers hear only from the live site, as now.
- **Repeatable.** The copy is a script, `ns import-shared medhaslaw <firm id>`. It is run into a scratch instance first and checked (case count and file count match the live site), then into Medha's Law. It can be run again before a real switch-over, but tonight it runs once.
- The copied data is backed up with everything else under `nyayasetu/medhaslaw/`. `ns destroy medhaslaw` removes the copy from the server but leaves those backups in S3, so they must be deleted separately if the experiment is dropped.

## Decided after the design review (builder's calls; check these)

- **Images are built for any host.** The app image is built with a relative `/pb` address and a content security policy that names no host, so one image serves the console and every firm. Service names on each firm's private network are unique to that network. The console's private network is separate from every firm's.
- **Traefik names are firm-specific.** Every router, service and middleware label is prefixed `ns-<sub>-` (console: `ns-console-`), each firm defines its own security headers, and every container carries a `traefik.docker.network` label. No label reuses a name from the live site (`app`, `pb`, `voice`, `sec-headers`, `pb-strip`), so the live site's routers are never redefined.
- **Console key API is new work.** Each instance gets new internal routes (`/api/ns/*`) that accept only that instance's console key. They are reachable only on the private network: no Traefik router points at them, and the app also refuses requests to them that arrive through Traefik. The routes:
  - create the firm and its first admin (reusing the onboarding code behind `/platform`);
  - set the license;
  - add or deactivate people;
  - report usage;
  - report health.

  `/platform` returns 404 on instances.
- **License enforcement is new work.**
  - A new firm state, `license_hold`, stops all AI work but leaves sign-in, reading and export working. It is checked in:
    - the engine's budget check;
    - the app routes that start model, voice or transcription work;
    - the voice ticket.
  - The budget counts engine model calls, plus voice and transcription cost from `usage_daily`.
  - The budget month runs on IST.
  - Seats are checked when a person is added.
  - The existing `suspended` state (signs everyone out) is used only when you click Suspend.
- **Feature switches are new work.** `voice` and `causelists` become firm switches, and the cause-list reader skips firms that have `causelists` off.
- **One shared cause-list reader for all Nyaya Setu firms.** Without it, the live site plus four firms would mean five readers hitting the Telangana and AP High Court sites from one IP. A block caused by the firms would also stop the live site's lists. So one `ns-causelist` container reads each court list once, using the existing fetchers with their rate gate and cache, and serves it to the firm engines over the private network. Engines on firm instances read from it instead of the courts. Nyaya Setu plus the live site makes two readers in total.
- **Files stay on each firm's disk volume, not in S3.** PocketBase backups then include the files. Disk is watched: the console shows free disk and refuses to provision a firm when less than 8 GB is free.
- **Backups are custom, not PocketBase's built-in S3 backups.**
  - Firm PocketBases have no `BACKUP_S3_*` settings, so they never touch the live site's backup bucket root or its trimming.
  - The provisioner asks each PocketBase for a backup over its API, uploads it to `s3://<backup bucket>/nyayasetu/<sub>/`, keeps the 14 newest, and deletes the local copy.
  - The backup key lives only in the provisioner, never in a firm container.
  - Recommended later: an IAM key limited to the `nyayasetu/` prefix. Creating one needs your AWS console, so it is not done tonight.
- **Building on the server.** Images are built with `nice`, one at a time, never while a live-site deploy is running (the build checks for one first). Memory is checked first (live server: 11 GB total, about 8 GB free).
- **Your console sign-in.** The console creates your super admin account from the existing platform email and password. You enrol the authenticator on your first sign-in in the morning. Overnight testing uses the `ns` command on the server, never your account.
- **Invitation email.** It is sent to themanth2012@gmail.com. The builder confirms SES accepted it (from the logs). Whether it reached your inbox is for you to check in the morning.

## Left to the builder

- Exact console screens and copy beyond the fields above.
- Whether usage is pulled or pushed, as long as the console shows it within about 10 minutes.
- Resource limits per container, as long as four firms fit beside the existing site.
