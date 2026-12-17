# Production go-live checklist: app.us.councilgpt.com and app.in.councilgpt.com

Status as of 2026-10-15, branch `v5-matter-os`. Each item has a status, evidence and a suggested owner.

- **DONE**: in code or docs and looks complete for launch.
- **PARTIAL**: started, or only on one site, or documented but not proven.
- **MISSING**: no evidence in the repo.
- **UNKNOWN**: lives outside the repo (DNS, cloud consoles, contracts, servers). Check it by hand.

Owners: **eng** (engineering), **founder** (business, vendors, money), **legal** (counsel, policies, contracts).

How this was checked: by reading the repo only. No database queries, no server access, no `.env` files. Example env files were checked only for variable names. Regulatory items cite primary or reputable sources where they could be fetched. The web search budget for this session ran out early. Items marked *(verify with counsel)* rely on prior knowledge of the text and should be confirmed before you rely on them.

---

## Launch blockers

Do not take paying firms on the public sites until each of these is closed.

1. **Public legal documents.** Publish Terms of Service, a Privacy Policy (US, plus an India notice that meets DPDP and names a grievance contact), an Acceptable Use Policy, a standard DPA and a subprocessor list. Today `/security` says they are "provided with evaluation and pilot agreements" and links Terms and Privacy to anchors on that page (`app/(marketing)/security/page.tsx`, `components/marketing/footer.tsx`). **legal**
2. **LLM and voice data terms in place before real client data.**
   - Anthropic: ZDR is requested through sales and enabled per organization. Even under ZDR, flagged content may be kept up to 2 years.
   - Vertex: the in-memory cache is still on ("Must be set before real client data") and the abuse-monitoring exemption is not filed.
   - Bedrock: account data retention is still `inherit`.
   - Evidence: `docs/v5/VOICE-AND-BEDROCK-PLAN.md` sections 0 and 5.
   - Owners: **founder** (contracts), **eng** (switches).
3. **Backups that can actually be restored.**
   - PocketBase nightly backups go to an S3 bucket (`infra/v5/pocketbase/pb_hooks/backups.pb.js`). With `S3_BUCKET` set, uploaded files live in S3 and are *not* in the PocketBase backup, so the files bucket needs versioning, deletion protection and an offsite copy. Backups are plain zips.
   - No restore drill is recorded.
   - No RPO or RTO is stated. The US PocketBase takes about 5 minutes just to open (`docker-compose.prod.yml` healthcheck comment).
   - **eng**
4. **Monitoring and alerting.** There is no error tracking, no external uptime check, no alert on backup failure or disk usage, and no on-call path. The only health check runs during a deploy (`deploy/server-deploy.sh`). **eng**
5. **India: CERT-In directions.** These require:
   - incident reports within 6 hours;
   - ICT logs kept for a rolling 180 days within Indian jurisdiction;
   - NTP sync to NIC or NPL;
   - a named point of contact.
   - Today logs are Docker defaults with no retention policy, nothing is shipped off the server, and no NTP or CERT-In contact setup is documented. **eng + legal**
6. **Incident response and breach notification.** There is no written plan, no severity levels, no contact tree and no notification templates. You need commitments for:
   - firms (contract);
   - CERT-In (6 h);
   - the DPDP Board and affected people (once those DPDP rules are in force);
   - US state breach laws, as the firms' service provider.
   - **founder + legal**
7. **MFA for lawyers.** Only the super admin has TOTP (`lib/os/totp.ts`, `app/api/os/platform/session/route.ts`). Lawyers sign in with a password or a one-time email code (`infra/v5/pocketbase/pb_migrations/1790001800_email_codes.js`). Firms, their insurers and ABA guidance on reasonable safeguards will expect MFA that a firm can enforce. **eng**
8. **Firm exit: export and deletion.**
   - There is no firm-wide export and no firm or matter delete. Cancelling a firm keeps all its data (`docs/v5/BILLING.md`, "data kept"). Archiving deletes nothing (`lib/os/matter-archive.ts`).
   - You need a firm export, a verified purge (PocketBase records, S3 objects, browser profiles, connector tokens, engine state) and a stated backup age-out window.
   - **eng**
9. **Billing and tax.**
   - Stripe is sandbox only. Stripe Tax is not switched on (`docs/v5/BILLING.md`, "Going live").
   - There is no Razorpay. There are no GST-compliant invoices.
   - The Stripe account is US-based (AequitasAI), so decide which entity invoices Indian firms and how GST applies.
   - **founder + legal**
10. **Independent penetration test.** No pen test is on record. Law firm security questionnaires will ask for one. Scope: app, `/pb/api`, `/api/mcp` with OAuth, `/voice/ws`, `/browser/ws`, phone webhooks and tenant isolation. **founder**
11. **Insurance.** Bind cyber cover and tech E&O (professional liability) before the first paid contract. **founder**

---

## 1. Infrastructure

- [ ] **High availability vs single VPS** (PARTIAL, **founder + eng**)
  - Evidence: one VPS per site runs every service (`docker-compose.prod.yml`, `docs/v5/PILOT-DEPLOY.md`). The phone gateway keeps tickets and nonces in memory and needs exactly one app and one gateway process (`docs/v5/PHONE-LINE.md`).
  - Action: accept single-node for launch, but say so in the SLA. Document RTO (rebuild from backup on a fresh VPS). Keep a pre-provisioned standby VPS image or script.
- [ ] **PocketBase backups: nightly, offsite** (PARTIAL, **eng**)
  - Evidence: `BACKUP_CRON` (default 03:00) and `BACKUP_KEEP=14` in `docker-compose.prod.yml`.
  - Evidence: the bucket per site is enforced by `deploy/env.schema` (`councilgpt-in-backups` in ap-south-1, `councilgpt-us-backups` in us-east-1).
  - Gap: the backups sit in the same AWS account (and probably the same region) as live files. Add a second copy in another account, or Object Lock or versioning, so one leaked key cannot wipe both.
- [ ] **S3 matter files bucket protected** (MISSING or UNKNOWN, **eng**)
  - Evidence: `S3_BUCKET` is required (`councilgpt-in-files`, `councilgpt-us-files`). PocketBase backups do not include S3-stored files.
  - Action: turn on versioning, deletion protection or MFA delete, lifecycle rules for old versions, and replication to a second bucket. The India copy stays in India (for example a second India region or a separate account in ap-south-1).
- [ ] **Backup encryption** (PARTIAL, **eng**)
  - Evidence: PocketBase writes plain zips. AWS S3 applies SSE-S3 by default to new objects since January 2023 ([AWS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/default-encryption-faq.html)).
  - Action: confirm SSE-KMS with a key you control on both the backups and files buckets. Block public access. Use a bucket policy that denies non-TLS access.
- [ ] **Restore drill** (MISSING, **eng**)
  - Evidence: `docs/v5/PILOT-DEPLOY.md` describes restoring from the admin UI, but no drill is recorded.
  - Action: restore the latest backup plus S3 files to a throwaway VPS. Time it. Run 20 spot checks of documents opening. Repeat every quarter and write down the date.
- [ ] **Disaster recovery RPO and RTO stated** (MISSING, **founder**)
  - Evidence: the implied RPO is 24 h (nightly backup). Nothing states an RTO.
  - Action: publish targets, for example RPO 24 h and RTO 8 h. Consider more frequent PocketBase backups (every 6 h) once the DB size allows.
- [ ] **Unbacked volumes reviewed** (MISSING, **eng**)
  - `engine_state`, `browser_profiles` and `letsencrypt` volumes are not in any backup (`docker-compose.prod.yml`).
  - Decide what must survive. Browser profiles hold lawyers' signed-in third-party sessions: treat them as sensitive. Encrypt them or make them disposable.
- [ ] **TLS** (DONE, **eng**)
  - Traefik with Let's Encrypt, HTTP to HTTPS redirect, HSTS 1 year (`docker-compose.prod.yml` `sec-headers`).
  - Follow-ups: CAA records for letsencrypt.org (UNKNOWN). There is no Content-Security-Policy header. Office add-ins need framing, so use `frame-ancestors` with the Office domains rather than no policy.
- [ ] **DNS** (UNKNOWN, **eng**)
  - The A records exist (sites are live).
  - Check registrar lock, DNSSEC, CAA, and two-person access to the DNS account.
- [ ] **CDN, WAF and DDoS (Cloudflare)** (MISSING, **eng**)
  - No Cloudflare config for the prod sites. Traefik uses the HTTP-01 challenge directly.
  - If you add Cloudflare:
    - Switch ACME to DNS-01 or allow `/.well-known/acme-challenge`.
    - Keep websockets (`/voice/ws`, `/voice/phone`, `/browser/ws`) and the 600 s upload timeout working.
    - Allow Plivo and Stripe webhooks through.
    - Lock the origin to Cloudflare IPs.
  - India: Cloudflare terminates TLS at its edge. Decide whether that is acceptable for residency, or use regional services.
- [ ] **Firewall** (PARTIAL, **eng**)
  - `docs/v5/PILOT-DEPLOY.md` sets ufw (SSH, 80, 443) and fail2ban for India. PocketBase admin is bound to `127.0.0.1:8090`.
  - Docker-published ports bypass ufw rules, so confirm only 80 and 443 are reachable with an external port scan.
  - There is no US server setup doc.
- [ ] **SSH hardening** (PARTIAL, **eng**)
  - The India doc turns off password auth and root login.
  - CI deploys as `ubuntu` with a per-site key and pinned known_hosts (`deploy/ci-deploy.sh`, `docs/v5/DEPLOY.md`), but `PILOT-DEPLOY.md` creates a `deploy` user. Reconcile these.
  - Note: membership of the docker group is root-equivalent.
  - Consider SSH only over Tailscale, Cloudflare Access or an IP allowlist.
- [ ] **OS patching** (PARTIAL, **eng**)
  - The India doc installs `unattended-upgrades`. Nothing covers the US server, reboot windows or kernel live patching.
  - Docker base images are only refreshed when a service is rebuilt.
- [ ] **Container image pinning and scanning** (PARTIAL, **eng**)
  - PocketBase is pinned to `0.40.4` (`infra/v5/pocketbase/Dockerfile`), but the download is not checksum-verified.
  - Floating tags: `traefik:v3.6`, `gotenberg/gotenberg:8`, `node:22-slim`, `alpine:3.20`.
  - Images are built on the prod server with no registry, no SBOM and no vulnerability scan. CI has no `npm audit` or Dependabot (`.github/` has no dependabot config).
  - Action: pin by digest, build in CI and push to a registry, scan (Trivy or Grype), turn on Dependabot.
  - Traefik mounts `docker.sock` (read-only, but still powerful). Consider a socket proxy.
- [ ] **Secrets management** (PARTIAL, **eng**)
  - Secrets are in each server's `.env.prod` (chmod 600) and `.secrets/gcp.json`.
  - GitHub holds only per-site deploy keys (`docs/v5/DEPLOY.md`). There is a schema check before deploy (`deploy/check-env.sh`, `deploy/env.schema`), and a pre-commit hook blocks keys and `.env` files (`.githooks/pre-commit`).
  - Gaps:
    - long-lived IAM user keys (S3, SES, Bedrock) and a GCP service-account JSON key;
    - no rotation schedule;
    - no escrow for `CONNECTOR_ENC_KEY` (losing it forces every lawyer to reconnect) or `PLATFORM_SECRET`.
  - Action: write a rotation runbook. Use a password manager vault with two holders. Plan a move to instance roles or workload identity (already a backlog item in `VOICE-AND-BEDROCK-PLAN.md` section 5).
- [ ] **Status page** (MISSING, **founder**)
  - No status page. Add a hosted one (Better Stack, Instatus or Atlassian Statuspage) with separate US and IN components.
- [ ] **Deploy pipeline** (DONE, **eng**)
  - Merging into `matter-os-in` or `matter-os-us` deploys that site, with an env check, a health check and automatic rollback (`.github/workflows/deploy-sites.yml`, `deploy/server-deploy.sh`).
  - Gaps:
    - CI has no required reviewer (the merge is the approval);
    - no database migration backout plan (a rollback rebuilds old code over a migrated DB);
    - no pre-deploy backup.
  - Action: take a PocketBase snapshot before any deploy that touches `infra/v5/pocketbase/pb_migrations`.
- [ ] **Legacy infrastructure** (UNKNOWN, **eng**)
  - `.github/workflows/deploy-agent-worker.yml` still deploys the v3 Cloud Run worker from `dev`. `docs/INFRASTRUCTURE.md` describes Firebase App Hosting and a PocketBase at `us.councilgpt.com`.
  - Confirm what is still running, which data it holds, and decommission it or bring it in scope.

## 2. Observability

- [ ] **Error tracking** (MISSING, **eng**)
  - No Sentry or similar. The app, engine and voice log to stdout only (`instrumentation.ts`).
  - Add Sentry (or a self-hosted GlitchTip) with PII scrubbing: no prompts, documents or transcripts. The phone line already promises to log no content (`docs/v5/PHONE-LINE.md`).
  - Host the India events in a region you have disclosed.
- [ ] **Uptime monitoring** (MISSING, **eng**)
  - Run external checks every minute on:
    - `/login`
    - `/pb/api/health`
    - `/api/version`
    - a voice socket handshake
    - TLS expiry
  - Monitor from outside both countries.
- [ ] **Host metrics** (MISSING, **eng**)
  - Alert on disk, RAM, CPU, container restarts and the age of the latest object in the backups bucket.
  - The US PocketBase is large (5-minute open), so disk headroom matters.
- [ ] **Log retention** (MISSING, **eng**)
  - Docker's default `json-file` driver has no `max-size` in `docker-compose.prod.yml`, so the disk can fill up, and logs are lost when a container is recreated.
  - Ship logs off the box with retention of at least 180 days. For India, store them in India (CERT-In); a year matches DPDP Rules security safeguards *(verify with counsel)*.
  - Include Traefik access logs (`--accesslog=true` is on) and SSH auth logs.
- [ ] **Alerting and on-call** (MISSING, **founder**)
  - Define who gets paged (phone push via Better Stack, PagerDuty or Opsgenie), escalation, and quiet hours across IST and US time zones.
- [ ] **LLM cost monitoring** (PARTIAL, **eng**)
  - Per-call cost goes on `model.call` events.
  - Each firm has a monthly AI budget (`engine/src/budget.ts`, `ai_budget_usd` in `lib/os/platform-schemas.ts`), and phone cost is charged to it (`docs/v5/PHONE-LINE.md`).
  - OpenRouter has a hard cap (`OPENROUTER_BUDGET_USD`).
  - Gaps: provider-side spend alerts in the Anthropic Console, AWS Budgets and GCP budget alerts (UNKNOWN); a daily cost anomaly alert.
- [ ] **Per-firm usage** (DONE, **eng**)
  - `lib/os/platform-usage.ts` (AI USD, model calls, metered phone seconds) on `/platform`.
  - Revenue analytics: `lib/os/billing-analytics.ts`.

## 3. Security and compliance

### United States

- [ ] **ABA Model Rule 1.1, Comment 8 (technology competence)** (PARTIAL, **founder + legal**)
  - Firms must understand the benefits and risks of the tools they use ([ABA Rule 1.1 comment](https://www.americanbar.org/groups/professional_responsibility/publications/model_rules_of_professional_conduct/rule_1_1_competence/comment_on_rule_1_1/)).
  - Evidence: the Model governance page shows where models run (`components/os/admin/model-governance.tsx`), and `/security` has a Responsible AI section.
  - Action: write a short "How Lisa works and fails" guide for firms (limits, verification, what is sent where).
- [ ] **Rule 1.6(c) (reasonable efforts to prevent unauthorized disclosure)** (PARTIAL, **eng + legal**)
  - Rule: [ABA Rule 1.6](https://www.americanbar.org/groups/professional_responsibility/publications/model_rules_of_professional_conduct/rule_1_6_confidentiality_of_information/).
  - Evidence: tenant walls and ethical walls (`docs/v5/PILOT-DEPLOY.md` "Walls between firms", `docs/v5/INTEGRATIONS.md` security model); the super admin never sees matter content.
  - Gaps: MFA, ZDR and pen test (see blockers).
  - Related: ABA Formal Op. 477R on securing communications and Op. 483 on lawyers' duties after a data breach ([ABA ethics opinions index](https://www.americanbar.org/groups/professional_responsibility/publications/ethics_opinions/)).
- [ ] **ABA Formal Opinion 512 (generative AI, July 2024)** (PARTIAL, **legal**)
  - Covers competence, confidentiality (informed client consent before inputting client information into self-learning tools), communication with clients, supervision, candor and verification of output, and reasonable fees ([Opinion 512 PDF](https://www.americanbar.org/content/dam/aba/administrative/professional_responsibility/ethics-opinions/aba-formal-opinion-512.pdf)).
  - Evidence:
    - onboarding records a consent or engagement-letter reference and cites Op. 512 (`components/os/onboarding/steps.tsx`);
    - client AI policy blocks AI on a matter (`engine/src/policy.ts`);
    - human approvals (`engine/src/policy.ts` risk classes);
    - output verification (`engine/src/verify.ts`).
  - Action: provide firms with model engagement-letter language and a client disclosure template. Make sure contracts say no training on firm data (and that this holds through every subprocessor).
- [ ] **State bar guidance** (PARTIAL, **legal**)
  - Map product controls to the main state guidance *(verify each with counsel; URLs to confirm)*:
    - California State Bar Practical Guidance (Nov 2023);
    - Florida Bar Ethics Op. 24-1 (Jan 2024);
    - New York State Bar Task Force on AI report (Apr 2024);
    - New Jersey Supreme Court preliminary guidelines (Jan 2024);
    - Pennsylvania joint Formal Op. 2024-200;
    - D.C. Bar Op. 388;
    - Texas Opinion 705 (2025).
  - Common themes are confidentiality diligence on vendors, client consent, supervision, verification, and billing honesty.
  - Also track court standing orders on AI disclosure in filings: the product could include a filing checklist.
- [ ] **Not practising law (UPL disclaimer)** (DONE, **legal**)
  - `/security`: "CouncilGPT does not provide legal advice". Repeat this in the ToS.
- [ ] **SOC 2 path** (PARTIAL, **founder**)
  - `/security` shows "SOC 2: In preparation" and "ISO 27001: Planned" and correctly shows no badges.
  - Action: choose a compliance platform (Vanta, Drata or Secureframe) and an auditor. Do a Type I first, then a Type II over a 3 to 12 month observation window ([AICPA SOC 2](https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2)).
  - Many blockers above (monitoring, IR plan, access reviews, change management) are SOC 2 controls anyway.
  - Note: a per-firm `compliance_controls` tracker exists (`app/api/os/compliance/[id]/route.ts`). It is for firms, not for CouncilGPT itself.
- [ ] **Penetration test** (MISSING, **founder**)
  - See blockers. Repeat it yearly and after major surface changes (browser, phone, MCP).
- [ ] **HIPAA** (not needed, **legal**)
  - CouncilGPT is not a covered entity. Firms may upload PHI in personal injury or medical malpractice matters.
  - State in the ToS and AUP that CouncilGPT does not sign BAAs at launch. Anthropic offers HIPAA readiness separately if that changes ([Anthropic data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)).
- [ ] **US state privacy and breach laws** (PARTIAL, **legal**)
  - CouncilGPT acts mostly as a service provider or processor to firms.
  - The DPA should cover CCPA/CPRA service-provider terms and breach notice to the firm without undue delay.

### India

- [ ] **DPDP Act 2023 and DPDP Rules 2025** (PARTIAL, **legal + eng**)
  - The Rules were notified 13 November 2025 and commence in phases:
    - Board provisions immediately;
    - consent manager provisions after 12 months (13 Nov 2026);
    - most data fiduciary obligations after 18 months (13 May 2027).
  - Sources: [commencement notification](https://egazette.gov.in/WriteReadData/2025/267647.pdf), [MeitY Board notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf), [Act text](https://egazette.gov.in/WriteReadData/2023/248045.pdf). Summary of dates: [Wikipedia](https://en.wikipedia.org/wiki/Digital_Personal_Data_Protection_Act,_2023).
  - **Role mapping.** CouncilGPT is a Data Processor for firms' client data and a Data Fiduciary for its own users, billing contacts and demo leads (`components/marketing/demo-form.tsx`). Write this into the DPA and the privacy notice.
  - **Notice and consent.** Itemised notice in plain language, a consent record for marketing leads, and a contact for withdrawal *(verify with counsel)*.
  - **Security safeguards.** Encryption or obfuscation, access control, logging and monitoring with logs kept at least one year, backups for continuity *(verify with counsel)*. Overlaps blockers 3 to 5 and the log retention item.
  - **Breach.** Intimate affected Data Principals without delay. Tell the Board without delay and send a detailed report within 72 hours *(verify with counsel)*. The firm is usually the fiduciary, so CouncilGPT's contract must give the firm what it needs quickly.
  - **Erasure.** Delete data when its purpose is served or consent is withdrawn, and require processors to delete too. Blocked by the missing firm purge (blocker 8).
  - **Grievance redressal.** Publish a contact for Data Principal requests.
  - **Children's data.** Not expected. Say so in the AUP.
  - **Penalties.** Up to INR 250 crore for failing reasonable security safeguards (Act Schedule).
  - Evidence: onboarding mentions DPDP consent (`components/os/onboarding/steps.tsx`, `components/os/onboarding/draft.ts`) and `engine/__tests__/trust.test.ts` has DPDP references.
- [ ] **Data localisation** (PARTIAL, **founder + legal**)
  - The DPDP Act allows cross-border transfer unless the government restricts the destination (Act section 16).
  - Today India matter data is stored in India (Contabo India, S3 ap-south-1), but processing leaves India:
    - inference: Anthropic API in the US, or Bedrock `global.` routing;
    - transcription: Google global endpoint;
    - voice: `us-central1`.
  - Evidence: `docs/v5/PILOT-DEPLOY.md` "Where data is processed", `docs/v5/VOICE-AND-BEDROCK-PLAN.md` section 1.
  - The policy engine fails closed for matters marked single-region (`engine/src/policy.ts`).
  - Action: disclose this in the DPA and subprocessor list. Get firm consent for cross-border processing. Turn voice off for single-region matters (planned in `VOICE-AND-BEDROCK-PLAN.md` section 5). Watch for sectoral rules (for example RBI or SEBI-regulated clients) that firms may pass down.
- [ ] **CERT-In Directions of 28 April 2022 (section 70B(6), IT Act)** (MISSING, **eng + legal**)
  - Verified from the primary text ([CERT-In Directions PDF](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf)):
    - (i) connect to NTP servers of NIC or NPL, or servers traceable to them;
    - (ii) report the incidents listed in Annexure I to CERT-In "within 6 hours of noticing such incidents";
    - (iv) keep logs of all ICT systems "for a rolling period of 180 days", "maintained within the Indian jurisdiction";
    - designate a point of contact.
  - Secondary summaries: [ManageEngine](https://www.manageengine.com/log-management/cyber-security/cert-in-compliance-for-indian-enterprises.html), [PSA Legal](https://psalegal.com/?p=11644).
  - Evidence: none in the repo. The India server timezone is set to Asia/Kolkata in `PILOT-DEPLOY.md`, but the NTP source is not.
- [ ] **Bar Council of India Rules, Part VI, Chapter II, Rule 36 (no advertising or soliciting by advocates)** (PARTIAL, **legal + founder**)
  - Rule: [Bar Council of India Rules](https://www.barcouncilofindia.org/) *(verify with counsel)*.
  - Product: marketing must not feature named Indian advocates' testimonials or case wins in a way that could count as solicitation by them. Get written consent and legal review before any India case study.
  - Firm-facing features such as "new leads" triage (`docs/v5/LAWYER-WORKFLOW-PLAN.md`) must stay internal and must not send outbound solicitation.
  - Note: the landing page is curated by the owner (ask before you touch it).
- [ ] **GST and invoicing** (MISSING, **founder + legal**)
  - Decide which entity bills Indian firms.
  - If a US entity sells to GST-registered Indian firms, it is B2B import of services (reverse charge by the recipient). Sales to unregistered recipients may bring in OIDAR registration.
  - If an Indian entity bills, it needs GST registration, 18% GST on SaaS and GST-compliant tax invoices (e-invoicing above turnover thresholds) *(verify with a CA)*.
  - There is no Razorpay integration. Manual billing records UTR and cheque payments (`lib/os/billing-manual.ts`), but it does not issue GST invoices.

### Both sites

- [ ] **LLM provider zero data retention** (PARTIAL, blocker 2, **founder + eng**)
  - **Anthropic.** ZDR is by request through sales, per organization. Even under ZDR, inputs flagged by trust and safety may be kept up to 2 years. Some features are ineligible, such as code execution and the Files API ([Anthropic API and data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)). `ANTHROPIC_INFERENCE_GEO` is optional and unset unless the workspace default is US.
  - **Bedrock.** Retention is `inherit`, target `none`. GPT-6.1 Sol keeps flagged traffic 30 days without AWS-approved ZDR.
  - **Vertex.** Cache is still on and the abuse-logging exemption is not filed.
  - **OpenRouter.** The ZDR-only route with fallbacks off is in code (`engine/src/llm.ts`, around lines 293 to 383).
  - Evidence: `docs/v5/VOICE-AND-BEDROCK-PLAN.md` section 5.
- [ ] **DPA (customer-facing)** (PARTIAL, **legal**)
  - `/security` says "On request for evaluations". Publish a standard DPA with SCC-style terms for US, DPDP processor terms for India, breach notice SLA, subprocessor change notice and deletion on exit.
- [ ] **Subprocessor list** (MISSING, **legal**)
  - `/security#subprocessors` points to "documentation provided during evaluation", and that line contains an em dash, which goes against the house style.
  - Candidates, from compose and env:
    - Anthropic;
    - AWS: S3, SES, Bedrock, SNS;
    - Google Cloud: Vertex Gemini Live and transcription;
    - Plivo (US phone);
    - Stripe;
    - Contabo (India host);
    - the US VPS host (UNKNOWN);
    - OpenRouter (optional);
    - Indian Kanoon and CourtListener (search queries);
    - Google and Microsoft OAuth (customer-initiated);
    - Cloudflare, if added.
  - Give the region for each.
- [ ] **Privacy policy, Terms of Service, Acceptable Use Policy, cookie notice** (MISSING, blocker 1, **legal**)
  - `/security` says the marketing site uses no third-party analytics or advertising cookies. Keep that true, or update the notice.
- [ ] **Data residency per site** (PARTIAL, **eng**)
  - Storage is pinned per site by `deploy/env.schema` (buckets, regions, SES region). `COUNTRY_CODE` picks the profile (`lib/os/country.ts`, `engine/src/country.ts`).
  - Processing is cross-border for India as above.
  - The US site's VPS location is UNKNOWN from the repo.
- [ ] **Encryption at rest** (PARTIAL, **eng**)
  - Connector OAuth tokens: AES-256-GCM (`lib/os/secret-box.ts`).
  - Super admin TOTP secret: encrypted with `PLATFORM_SECRET` (`.env.prod.example` comment).
  - S3: default SSE.
  - PocketBase SQLite and the VPS disks are not encrypted (Contabo offers no managed disk encryption). Consider LUKS on the data volume, or accept and disclose it.
- [ ] **Data export and deletion on firm exit** (MISSING, blocker 8, **eng**)
  - Present: per-matter audit export (`app/api/os/matters/[id]/audit/route.ts`) and single-source delete (`app/api/os/matters/[id]/sources/[sourceId]/route.ts`, `lib/os/source-delete.ts`).
  - Missing: a full firm export and a firm purge.
- [ ] **Audit log** (DONE, **eng**)
  - Hash-chained per-firm events (`engine/src/audit.ts`, `lib/os/server.ts` `chainHash`), integrity check (`app/api/os/audit-verify/route.ts`), CSV and JSON export with per-event verification, MCP calls audited (`docs/v5/INTEGRATIONS.md`).
  - Follow-up: platform admin actions should be audited the same way (billing actions are, per `docs/v5/BILLING.md`).
- [ ] **Access control and tenant isolation tests** (PARTIAL, **eng**)
  - Rules are documented. Add an automated cross-tenant test suite (firm A token against every firm B id) to CI, and include it in the pen test scope.
- [ ] **Authentication hardening** (PARTIAL, **eng**)
  - Email OTP is limited to 5 codes in 15 minutes per address (`infra/v5/pocketbase/pb_hooks/auth_codes.pb.js`). PocketBase throttles OTP guessing.
  - Unknown: whether PocketBase's own `rateLimits` settings are on in prod (nothing in the repo sets them).
  - Lawyer MFA is missing (blocker 7).

## 4. Product readiness

- [ ] **Onboarding** (PARTIAL, **founder**)
  - The super admin onboards each firm at `/platform`. People are invite-only, and firm admins cannot add people (`docs/v5/PILOT-DEPLOY.md`). There is no self-serve sign-up.
  - Decide whether public launch means sales-led (fine) or self-serve. If self-serve, you need sign-up, email verification, a trial, abuse controls and payment up front.
- [ ] **Billing: Stripe (US)** (PARTIAL, blocker 9, **founder**)
  - Code is complete and tested against the sandbox: webhooks, portal, suspension mapping, manual mode (`docs/v5/BILLING.md`, `lib/os/billing*.ts`).
  - To go live: switch to live mode, set `STRIPE_LIVE=1`, register the live webhook, set dashboard settings, and decide on Stripe Tax (`automatic_tax`).
- [ ] **US sales tax on SaaS** (MISSING, **founder + legal**)
  - SaaS is taxable in a number of states, and economic nexus thresholds apply.
  - Turn on Stripe Tax, register where nexus arises, and keep law firm exemption certificates where they apply *(verify with a tax adviser)*.
- [ ] **Billing: Razorpay or GST invoices (India)** (MISSING, **founder**)
  - Manual billing covers bank transfer, UPI and cheque, but does not issue GST tax invoices.
  - Stripe INR recurring cards fall under RBI e-mandate rules, and the docs already flag this.
- [ ] **Email deliverability** (PARTIAL, **eng**)
  - SES per region, sending from `notify.councilgpt.com`. Bounce and complaint suppression run through SNS (`infra/v5/pocketbase/pb_hooks/ses_feedback.pb.js`, migration `1790001100_email_suppressions.js`).
  - UNKNOWN:
    - SPF and custom MAIL FROM;
    - DKIM (Easy DKIM);
    - a DMARC policy (move to at least `p=quarantine` after monitoring);
    - whether the SES account is out of the sandbox in both regions.
  - Check all of these in DNS and the SES console.
- [ ] **Support channel** (MISSING, **founder**)
  - Only a demo request form (`components/marketing/demo-form.tsx`).
  - Add support@ with a shared inbox, response times per plan, and a way to reach support from inside the app.
- [ ] **Docs and help center** (MISSING, **founder**)
  - `docs/user-guide.md` is a 33-line legacy stub. There are no in-app help pages.
  - WCAG 2.2 SC 3.2.6 (Consistent Help) also expects help to be in the same place on every page.
- [ ] **In-app feedback** (MISSING, **eng**)
  - None found. Add a "Report a problem" control on Lisa answers and work product: thumbs plus a comment, written to the audit trail, with no auto-sharing of content.
- [ ] **Product analytics, privacy-safe** (MISSING by design, **founder**)
  - No analytics in the app. Per-firm usage exists server side.
  - If you add analytics, self-host (Plausible or PostHog in-region) with no content capture, and keep India data in India.
- [ ] **Feature flags per firm** (DONE, **eng**)
  - Firm features are set at onboarding and on the firm page (`components/os/platform/onboard.tsx`, `components/os/platform/firm-detail.tsx`). The lawyer workflow switches are off by default. Lisa's browser is off by default and on the US site only (`deploy/env.schema`).
- [ ] **Rate limits per firm** (PARTIAL, **eng**)
  - In place:
    - AI budget per firm;
    - phone caps (`PHONE_MAX_CALLS`, `PHONE_MAX_CALL_MIN`, `PHONE_HOURLY_USD`);
    - engine `LLM_CONCURRENCY`;
    - OAuth register and token endpoints at 20 per minute per IP, in memory (`app/api/oauth/_lib/oauth.ts`).
  - Missing: request-rate limits on `/api/os/*`, `/api/mcp` and `/pb/api/*`. Add Traefik rate-limit middleware, or an edge WAF.
- [ ] **Abuse prevention** (PARTIAL, **eng**)
  - Accounts are invite-only. The phone line admits only verified numbers with a PIN (`docs/v5/PHONE-LINE.md`). The browser sits on an isolated network.
  - Gaps: upload malware scanning (ClamAV sidecar), and an AUP enforcement path.
- [ ] **Phone line production** (PARTIAL, **founder**)
  - The Plivo trial reaches only verified caller IDs ("Recharge before anyone else uses the line", `docs/v5/PHONE-LINE.md`). Move to a paid account.
  - Add an AI disclosure at call start. US state call-recording consent laws matter less because nothing is recorded, but say so in the privacy notice.
- [ ] **Accessibility (WCAG 2.2 AA)** (PARTIAL, **eng**)
  - The UI contract asks for keyboard access and responsive layouts down to 390 px (`docs/v5/UI-CONTRACT.md`). ARIA is widely used.
  - There are no automated checks (no axe or Playwright a11y tests) and no VPAT or ACR.
  - The new AA criteria in 2.2 are Focus Not Obscured, Dragging Movements, Target Size (Minimum) and Accessible Authentication; Consistent Help and Redundant Entry were added at level A ([WCAG 2.2](https://www.w3.org/TR/WCAG22/)). The voice panel "stays on top" (recent commit dd079e1), so check it against Focus Not Obscured.
- [ ] **Browser support** (UNKNOWN, **eng**)
  - No browserslist and no stated matrix. Publish one (last 2 versions of Chrome, Edge, Safari and Firefox) and test voice (getUserMedia and WebSocket) on each.
  - The Office add-in needs a supported Word and Outlook matrix (`docs/v5/OFFICE.md`).
- [ ] **Mobile** (PARTIAL, **eng**)
  - Responsive web is in the UI contract.
  - `docs/MOBILE.md` describes the older v3 `/api/mobile/*` API and does not cover v5. Say whether mobile is web-only at launch.
- [ ] **Demo mode off in production** (PARTIAL, **eng**)
  - `NEXT_PUBLIC_DEMO_MODE` should be 0 per `.env.prod.example`, but `deploy/env.schema` allows 1. Make it `^0?$` on both sites.

## 5. AI safety

- [ ] **Hallucination guardrails: verified quotes** (DONE, **eng**)
  - Each quote is resolved against the source text, with a locator and an "unverified" outcome (`engine/src/evidence.ts`).
  - Issues carry verified quotes and a match status (`docs/v5/INTEGRATIONS.md` `get_evidence`).
- [ ] **Claim-by-claim answer verification** (DONE, **eng**)
  - A second model checks each claim against the cited passages, recomputes arithmetic, revises once, and shows anything still unsupported to the lawyer as not verified (`engine/src/verify.ts`).
- [ ] **Case law citation checking** (PARTIAL, **eng**)
  - Case law comes from Indian Kanoon or CourtListener. Without a key, Lisa attaches no case law rather than citing from memory (`.env.prod.example` comment).
  - Confirm that every case citation in work product resolves to a fetched opinion and that pin cites are checked. Add a test.
- [ ] **Human approval classes** (DONE, **eng**)
  - Risk classes with blocked, approval and auto rules. Unknown capabilities are blocked. Final work product needs partner sign-off (`engine/src/policy.ts`).
  - No MCP, voice or phone tool can approve or send (`docs/v5/INTEGRATIONS.md`, `docs/v5/PHONE-LINE.md`).
- [ ] **Prompt injection defenses** (PARTIAL, **eng**)
  - A rule treats untrusted content as data in every prompt (`engine/src/llm.ts` `UNTRUSTED_CONTENT_RULE`). Documents are scanned for injection patterns (`engine/src/extract.ts` `scanUntrusted`). The browser treats page text as untrusted (`engine/src/browse.ts`). Email is untrusted input (`docs/v5/LAWYER-WORKFLOW-PLAN.md`).
  - Gap: no red-team regression suite (injected emails, PDFs and web pages that try to exfiltrate data through draft, email-me, the browser or MCP). Add one to CI.
- [ ] **Model fallback** (PARTIAL, by design, **eng**)
  - Retries on validation errors (`engine/src/llm.ts`). Capacity errors are surfaced, not hidden. No silent cross-provider fallback, which is deliberate for residency and ZDR.
  - Voice fallback (Nova 2 Sonic) is planned, not live (`VOICE-AND-BEDROCK-PLAN.md`).
  - Action: write a runbook for an Anthropic outage. Decide on a pre-approved switch (for example `LLM_PROVIDER=bedrock` in the same geography) and test it, since the Bedrock quota case is still open.
- [ ] **Eval suite before each model change** (PARTIAL, **eng**)
  - `benchmarking/graph-bench` (14 questions on a public NTSB docket, judge-graded, with a history file) and `engine/__tests__/trust.test.ts`.
  - Not gated: model ids are env values (`MODEL_*`, `ALLOWED_MODELS`) and can change without a run.
  - Action: require a recorded eval run in the PR that changes a model, with thresholds for score, citation validity and cost. Add an India set (Indian Kanoon) and a drafting set.
- [ ] **Model allowlist fails closed** (DONE, **eng**)
  - `ALLOWED_MODELS` is required. The engine fails closed for unlisted models. The US profile refuses `global.` routing (`.env.prod.example`, `VOICE-AND-BEDROCK-PLAN.md` section 1).

## 6. Operational

- [ ] **Runbooks** (PARTIAL, **eng**)
  - Deploy, rollback, env changes: `docs/v5/DEPLOY.md`. Server setup and restore: `docs/v5/PILOT-DEPLOY.md`. Phone: `docs/v5/PHONE-LINE.md`. Billing: `docs/v5/BILLING.md`.
  - Missing runbooks:
    - restore to a new server;
    - key rotation;
    - LLM provider outage;
    - disk full;
    - certificate failure;
    - suspected tenant data leak;
    - lost `CONNECTOR_ENC_KEY`;
    - super admin lockout (recovery codes exist).
  - `docs/v5/PILOT-DEPLOY.md` still says to clone `v5-matter-os` and run compose by hand. Mark it as superseded by the branch-based deploy.
- [ ] **Incident response plan** (MISSING, blocker 6, **founder + legal**)
  - Severity levels, roles, comms templates, evidence preservation, postmortems, and the regulator clocks: CERT-In 6 h; DPDP Board 72 h for the detailed report (verify); US state laws; and contractual notice to firms (for example 48 to 72 h).
- [ ] **On-call** (MISSING, **founder**)
  - With a small team, write down primary and backup and the hours they cover. Make sure the uptime monitor pages them.
- [ ] **SLA** (MISSING, **founder + legal**)
  - Publish an uptime target that fits single-VPS reality (for example 99.5%), maintenance windows (deploys rebuild in place and can take minutes, and the US PocketBase can take 5 minutes to start), support response times and service credits.
- [ ] **Customer data request process** (MISSING, **legal + eng**)
  - Intake, identity check and SLA for firm requests (export, deletion, audit copy). Route Data Principal requests to the firm as fiduciary. Handle law enforcement and legal process requests with notice to the firm where lawful.
- [ ] **Legal entity** (UNKNOWN, **founder**)
  - The Stripe account is named AequitasAI (`docs/v5/BILLING.md`).
  - Confirm the contracting entity for each country, its registered addresses (needed in the ToS, privacy notice and invoices), Indian presence for GST and CERT-In point-of-contact purposes, and DPDP grievance contact details.
- [ ] **Insurance** (MISSING, blocker 11, **founder**)
  - Cyber liability, including breach response costs and regulatory defence where insurable, plus tech E&O covering AI output errors.
  - Check exclusions for AI and for India operations. Law firm customers often ask for certificates.
- [ ] **Access reviews and offboarding of staff** (MISSING, **founder**)
  - Quarterly review of who holds SSH keys, AWS, GCP, Anthropic, Stripe, Plivo, GitHub admin and DNS access.
  - MFA on every vendor console. Remove deploy keys as described in `docs/v5/DEPLOY.md`.
- [ ] **No real client data outside production** (PARTIAL, **eng**)
  - Local and demo environments must not hold real privileged client data. Document where test data comes from, and use the tunnel or demo site only with synthetic matters.

---

## First 30 days after launch

**Week 1**
- Watch error tracking and uptime every day. Triage every 5xx.
- Check that the nightly backups landed in both buckets every morning, with an automated alert.
- Check the size and age of the latest backup.
- Confirm the AI budget alerts fired correctly for any firm that hit 80% and 100%.
- Read the Stripe webhook delivery log, and Razorpay's or the manual ledger.

**Week 2**
- Run the first restore drill from production backups to a scratch VPS, plus S3 objects. Record the RTO.
- Rotate any credential that was shared during setup.
- Review the SES bounce and complaint rate (keep complaints well under 0.1%).
- Review DMARC aggregate reports.

**Week 3**
- First cost review: LLM spend per firm against price, phone cost per minute, and Vertex voice minutes. Adjust budgets or prices.
- Run the eval suite on the live model settings as the baseline for later model changes.

**Week 4**
- Tabletop exercise of the incident plan (scenario: an injected email makes Lisa draft data from another matter; or an S3 key leaks). Time the CERT-In 6-hour path.
- Hold a customer feedback session with each launch firm.
- Fix the top 5 accessibility issues found by an axe scan.
- Publish the first status page uptime report.
- Review access to every vendor console. Remove anyone who no longer needs it.

**Ongoing from day 30**
- Start the SOC 2 Type I readiness work.
- Schedule the pen test retest after fixes.
- Move India inference in-region when Bedrock in ap-south-1 offers the models.
- Prepare for the DPDP 18-month obligations (13 May 2027).

---

## Sources

- CERT-In Directions under section 70B(6), 28 April 2022 (primary text read): https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf
- CERT-In summaries: https://www.manageengine.com/log-management/cyber-security/cert-in-compliance-for-indian-enterprises.html ; https://psalegal.com/?p=11644
- DPDP Act text: https://egazette.gov.in/WriteReadData/2023/248045.pdf
- DPDP commencement notification (13 Nov 2025; 12 and 18 month phases): https://egazette.gov.in/WriteReadData/2025/267647.pdf ; MeitY: https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf ; summary: https://en.wikipedia.org/wiki/Digital_Personal_Data_Protection_Act,_2023
- ABA Formal Opinion 512: https://www.americanbar.org/content/dam/aba/administrative/professional_responsibility/ethics-opinions/aba-formal-opinion-512.pdf
- ABA Model Rule 1.1 comment: https://www.americanbar.org/groups/professional_responsibility/publications/model_rules_of_professional_conduct/rule_1_1_competence/comment_on_rule_1_1/
- ABA Model Rule 1.6: https://www.americanbar.org/groups/professional_responsibility/publications/model_rules_of_professional_conduct/rule_1_6_confidentiality_of_information/
- Bar Council of India: https://www.barcouncilofindia.org/
- Anthropic API and data retention (ZDR, 2-year flagged retention, feature eligibility, inference_geo): https://platform.claude.com/docs/en/manage-claude/api-and-data-retention
- AWS S3 default encryption: https://docs.aws.amazon.com/AmazonS3/latest/userguide/default-encryption-faq.html
- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- AICPA SOC 2: https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2

Some American Bar Association and MeitY pages refused automated fetches (HTTP 403), so their content above comes from prior knowledge and is marked *(verify with counsel)* where details matter.
