# Go-live pack (15 Oct 2026)

Everything we need to decide before CouncilGPT goes public in the US and India. Read this page first, then the files below.

| File | What it is |
|---|---|
| 01-production-checklist.md | Every go-live item marked DONE / PARTIAL / MISSING, with launch blockers and the first 30 days |
| 02-code-review-security.md | Security and data isolation review: 2 Critical, 8 High, 12 Medium, 20 Low |
| 03-code-review-reliability.md | Reliability, correctness, performance, code health: 3 Critical, 13 High, 28 Medium, 17 Low |
| 04-ui-ux-plan.md | Information architecture, motion system, voice-drivable screen, phased redesign (about 36 engineer-days) |
| 05-go-to-market-plan.md | Customer profiles, competitors and pricing, our pricing, design partners, 90-day plan, channels, objections |
| 06-feature-gaps-and-roadmap.md | A lawyer's day with Lisa (6am to 11pm), 32 ranked gaps, habit loops with ethics rules, Now / Next / Later |

Caveat: the web search allowance ran out partway through the research. Unconfirmed facts (some competitor prices, some regulatory detail) are marked "[unverified]" or "verify with counsel" in each file.

## Status (15 Oct 2026, evening)

Fixed, tested (1,264 app + 128 engine + 35 voice + 8 browser tests, lint 0 errors) and deployed to both IN and US:

- Superuser API off the internet: `/pb` proxy allow-list, Traefik publishes only PB health, realtime, files (security C2, H1). Rate limits on. Local PB on loopback.
- Admin-only password reset and role change, link never returned (H2); token scopes (H3); disabled users and suspended firms refused, add-in exchange rate-limited (M5, M6); ethical walls in DB rules (P1).
- Phone line shares nothing before the PIN (H4); no-AI and region rules on voice, phone, MCP (H5); approver re-checked, unsent email not marked sent (M3, M4).
- CSP and security headers, docx link sanitizing (H7); browser: non-root sandboxed Chrome, per-firm profiles, IP-level guard (H6, H8).
- Mail sync gaps, Outlook delta recovery, stuck steps, cancel stops spend, restart sweeps, reconnect alerts, reminder retries, fair model lanes, graceful shutdown (C-3, H-1, H-3, H-6, H-7, H-13, M-2, M-9, M-22).
- US all-day dates, lawyer-local today, idempotent approvals, long filter chunking (H-2, M-10, H-4).
- Deploys: secrets fail closed, pre-migration backup, rollback with kept images, log rotation, image pruning, pinned images.
- Written, needs running on the servers (docs/v5/OPS.md): health/alert cron, S3 file backup setup, India CERT-In setup, browser egress firewall, all-day backfill (`scripts/allday-noon-backfill.mjs --apply`).

- Two-step sign-in for lawyers (firm can require it), matter and firm export, matter delete with 30-day restore and legal hold, firm offboarding (blockers 7 and 8). Tested end to end locally, live on both sites.
- Lisa's browser on US rebuilt: sandboxed Chrome as a normal user, private addresses refused (smoke tested live).

Still open: superuser MFA (needs a separate service credential), restore drill, and everything in "Founder and legal" below. US PocketBase request logs are 4.6 GB (auxiliary.db) and slow every backup: set a shorter log retention.

## Stage 0: this week (security, no new features)

1. Deploy the proxy fix to IN and US.
2. Local stack: set a strong PocketBase superuser password, bind 8091 and 3000 to 127.0.0.1, remove default-secret fallbacks (security C1).
3. Production: stop publishing PocketBase admin endpoints through Traefik, turn on PocketBase rate limits and superuser MFA (H1).
4. Password reset and role change: admins only, never return reset links (H2). Enforce token scopes (H3). No context on the phone line before the PIN (H4).
5. CSP header and sanitized Word previews (H7). Keep Lisa's browser off until it runs sandboxed and per firm (H6, H8).

## Stage 1: launch blockers (2 to 3 weeks)

Engineering:
- Back up uploaded files (S3 versioning plus offsite copy) and run one full restore drill.
- Error tracking, uptime checks, backup and disk alerts. Log rotation and image pruning.
- Two-factor sign-in for lawyers; firm can require it.
- Firm-wide export and delete (DPDP erasure, firm exit).
- Fix Gmail sync skipping mail, US all-day events on the wrong day, stuck plan steps, double approvals.
- India: 180-day log retention in India, NTP to NIC/NPL, CERT-In contact and 6-hour incident path.

Founder and legal:
- Terms, Privacy Policy (with India DPDP notice and grievance officer), DPA, subprocessor list.
- Zero data retention with Anthropic, Google (voice cache off) and Bedrock.
- Incident response plan, cyber and professional liability insurance, penetration test booked.
- Billing: Stripe live with tax, Razorpay with GST invoices, decide the invoicing entity for India.

## Stage 2: first 90 days (product and sales in parallel)

- UI Phase 1 (1 week): shared data cache, View Transitions, sidebar down to 5 items, Lisa highlights what she touches.
- Habit features, in order: phone app with push, WhatsApp (India) and SMS (US) channel, cause list and case status (India), automatic time capture, US docket tracking.
- Sales: design partner program (up to 8 US, 6 India firms), 14-day trial from week 7, ClioCon 26 to 27 Oct, AILA California 5 to 7 Nov.

## Decisions for you

1. Approve deploying the proxy fix to both sites now.
2. Launch Lisa's browser off by default until it is sandboxed? (recommended: yes)
3. Pricing: US $149 / $299 / from $449; India ₹3,999 / ₹7,999 / quoted, plus GST. Approve as a starting point?
4. Which company invoices Indian firms?
5. First habit feature to build: phone app with push (recommended, it unlocks the rest) or WhatsApp first for India?
6. UI: approve cutting matter tabs from 11 to 7 or 8 and replacing six side sheets with one Inspector panel?
7. Cheaper model for routine work so India pricing has margin?
