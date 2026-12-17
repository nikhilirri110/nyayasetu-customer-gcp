# 06. Feature gaps and the daily habit plan

Status: draft for the owner, 2026-10-15, branch `v5-matter-os`. Research only: no code was changed.

The goal: a lawyer should not be able to work without Lisa, the way coding agents became part of every developer's day. Lisa should be with the lawyer from the first look at the phone in the morning to the last check before sleep, and every touch should save time, not demand it. Target: US and India firms of 10 to 300 lawyers, plus small firms and solos.

How to read this: section 1 is what exists today (checked in the code), section 2 is what lawyers actually do all day, section 3 is the day with Lisa for three lawyers, section 4 is the ranked gap list, section 5 is the browser and voice ideas, section 6 is the habit loops and the ethics guardrails, section 7 is the roadmap. Sources are at the end of each section.

---

## 1. What exists today (inventory, checked against the code)

### 1.1 Surfaces

| Surface | Where | What it does | Gate |
|---|---|---|---|
| Today | `app/(os)/today`, `components/os/today/*` | "What needs my judgment": approvals, Lisa's running work, finished work, due dates, what changed. Adds the day at a glance (calendar strip), the daily brief card ("Brief me now") and tasks when their switches are on | Brief, calendar, tasks parts: `daily_brief`, `calendar`, `hearing_capture` |
| Inbox | `app/(os)/inbox`, `components/os/inbox/*`, `engine/src/workflow/{mail,triage,triage-rules,sync}.ts` | Gmail/Outlook sync every 3 min, rules-first triage (CNR, case numbers, US dockets, known contacts), decision model only when needed, queues New leads / For matters / Quarantine / Other, summarise, draft to mailbox (never sent), import to matter, lead to new matter | `email_triage` |
| Calendar | `app/(os)/calendar`, `components/os/calendar/*`, `engine/src/workflow/calendar.ts` | Day/week/month/agenda, mine and firm view (colleagues busy-only), clash detection, matter-link proposals, "Add to my calendar", private ICS feed with redaction | `calendar` |
| Approvals | `app/(os)/approvals`, `components/os/approvals/*` | Plan-step approvals (hash-bound payload) and a second tab "Proposed updates" (`proposals`: deadlines, events, tasks, links, knowledge) | always on |
| Matters list and new matter | `app/(os)/matters`, `components/os/new-matter/*` | Wizard: identity, team and ethical walls, data room, client AI policy and residency, risk-class execution policy, objective. Intake from a live recorded call or dropped files fills fields with source quotes. Conflict check is only a hint against the `clients` list. Similar past lessons shown (approved knowledge cards) | always on; lessons need `knowledge_cards` |
| Matter cockpit | `app/(os)/matters/[id]`, tabs in `components/os/matter/nav.ts` | 11 tabs: overview, court, plan, issues, documents, graph, review, work, lisa, browser, activity | Court tab parts by switch; browser tab by `web_browser` |
| Court tab | `components/os/matter/court-tab.tsx` | Hearings and dates (confirm what Lisa found), hearing notes (typed or dictated) that become proposals, tasks, hearing bundle, closure checklist | `hearing_capture`, `closure_workflow` |
| Work product | `app/(os)/work` | Memos, review packs, closure reports, hearing bundles, Word/PDF/PPT/Excel exports | always on |
| Library | `app/(os)/library`, `components/os/library/*` | Documents, playbooks with positions, clause library, firm memory, knowledge cards (curator publishes), search | knowledge cards: `knowledge_cards` |
| Lisa's browser | `browser/` (Playwright Chrome under Xvfb), `engine/src/browse.ts`, `browse-policy.ts`, `app/(os)/browser`, matter Browser tab | One browser per matter (shared team profile) plus one per lawyer; live view with takeover; Lisa never types passwords, OTPs or card numbers, never solves CAPTCHAs; submit/pay/file/send/sign/agree clicks wait for an on-screen yes | US site only (`BROWSER_ENABLED`), firm switch `web_browser`, off by default |
| Lisa voice (the pet/orb) | `components/os/voice/*`, `voice/` gateway, `lib/os/voice-tools.ts` | Gemini Live voice in English, Hindi, Telugu; 23 tools: navigate, open_document, open/fill/step/submit new matter, request_documents, list_matters, get_matter, list_issues, ask_lisa, build_graph, start_objective, pending_approvals, schedule_call, browse_web, call_when_ready, my_calendar, next_hearing, my_tasks, get_brief, my_email, add_hearing_note, end_conversation. Cannot approve, send or delete | Firm switch "Lisa voice"; refused on no-AI or outside-US-only matters |
| Phone line | `app/api/phone/*`, Plivo, `docs/v5/PHONE-LINE.md` | US number; verified mobile plus PIN; same tool set read-mostly, call-back when an answer is ready, "email me" (own address only) | Firm voice switch; Plivo keys; US number only today |
| Command palette | `components/os/shell/command.tsx` | Cmd/Ctrl+K: jump anywhere, ask Lisa about a matter, give a new objective, connect prompts | always on |
| Word add-in | `app/addin/word`, `components/os/addin/word/*` | Review (playbook, verified-quote mark, Word comments), Redline (presets, tracked changes), Ask, Draft with clause library insert, Save to matter | pairing code |
| Outlook add-in | `app/addin/outlook` | Read: matter suggestion, summary with prompt-injection warning, reply draft into Outlook's own form, file email plus attachments to the matter. Compose: improve draft | pairing code |
| MCP server | `app/api/mcp`, `docs/v5/INTEGRATIONS.md` | Lisa from Claude Code, Claude.ai and ChatGPT with OAuth 2.1; 13 tools, no approve/send | personal token or OAuth |
| Settings | `components/os/settings/*` | Profile, connected apps, mail and calendar connections, brief settings, phone line (number proof by voice code), Claude Code token, add-in pairing | |
| Admin | `components/os/admin/*` | People, policies, model governance (all firm switches, ZDR check, spend by purpose), compliance, audit export, evaluations, intake, billing (SaaS invoices) | firm admin |
| Platform | `/platform`, `components/os/platform/*` | Super admin with TOTP: onboard firms, seats, AI budget, usage, suspend, Stripe or manual billing | platform owner |

### 1.2 Engine (what Lisa can do in the background)

- 19 registered capabilities (`engine/src/registry.ts`): source.ingest, matter.brief, document.classify, diligence.review, evidence.verify, council.review, research.authority, judgment.collect, consent.matrix, issue.register, deadlines.track, memo.draft, review_pack.prepare, workproduct.approve, email.draft, email.send_external (class 3, always approval), change.report, tabular.review, matter.monitor.
- Trust layer: span-verified quotes (`evidence.ts`), Jev/decision checks, Council second opinion (Opus 5.5 plus GPT-6.1 Sol), judgment triage, policy engine by risk class, hash-chained audit, untrusted-content scanning.
- Research: CourtListener (US) and Indian Kanoon (India, needs key). No citator (no KeyCite/Shepard's equivalent), no statutes/regulations corpus, no secondary sources.
- Workflow engine (`engine/src/workflow/*`): scheduler, leased jobs, mail and calendar sync, triage, daily brief (morning, evening, on demand; Today card and email), deadline reminders T-3 and T-1, notify by email only, ZDR relay.
- Memory (`engine/src/memory.ts`): firm standards (curator-set) and matter preferences Lisa learns in conversation. There is no per-lawyer memory (style, habits, preferred formats, working hours).
- Matter graph (`engine/src/graph/*`): timeline, entities, contradictions and gaps; feeds the hearing bundle.
- Country profiles (`COUNTRY_CODE=US|IN`): Indian statutes (BNS, BNSS, BSA), rupees, dates, A4 exports; India data region enforced.

### 1.3 Firm switches (all off by default)

`email_triage`, `calendar`, `daily_brief`, `hearing_capture`, `closure_workflow`, `knowledge_cards` (lib/os/workflow.ts), plus `web_browser`, "Lisa voice", decision checks (Jev/OpenRouter) and the Council reviewer in Admin, Model governance. Each firm must be switched on before a demo (see memory note "Demo: all features on").

### 1.4 What is explicitly not there (confirmed by search of the code)

- No time entries, timesheets, billable hours, pre-bills or client invoicing (BILLING.md is the SaaS bill to the firm).
- No WhatsApp or SMS channel in v5 (a `whatsapp` boolean exists only in the old v3 request form).
- No push notifications, PWA manifest or service worker for v5 (`public/firebase-messaging-sw.js` and `docs/MOBILE.md` are the retired v3/v4 Flutter chat).
- No cause list, case status (CNR) or docket monitoring; CNR numbers are stored and matched in triage only.
- No PACER/CM-ECF, NEF parsing, state e-filing or court rules deadline calculator.
- No conflicts database beyond the `clients` hint (no adverse parties, related parties, former clients, lateral hires).
- No client portal, no client-facing status updates, no e-signature in v5 (DocuSign code is only in the old `lib/connectors`).
- No meeting recorder for Zoom/Teams/Meet (intake recording and uploaded audio only).
- No translation or transliteration pipeline for Hindi or regional-language documents; voice in three languages only.
- No mentions, comments or @-assignment between lawyers inside a matter (tasks exist, issue assignee exists).
- No offline mode.
- No DMS connectors (iManage, NetDocuments, SharePoint) in v5; Google Drive picker exists for import.
- No matter budgets or fee estimates for clients.

---

## 2. What lawyers actually spend the day on

Research notes behind the plan. Items marked [unverified] come from background knowledge and could not be checked in this session (the web search budget ran out); check them before quoting externally.

### 2.1 Time and money

- **Only about 3 hours of an 8-hour day get billed.** Clio's 2025 Legal Trends benchmarks: utilization 38% (about 3.0 billable hours captured a day), realization 88% (2.6 hours invoiced), collection 93% (2.4 hours collected). The rest goes on admin, email, intake, chasing and time that is never recorded. ([Clio benchmarks](https://clio.com/resources/legal-trends/benchmarks/))
- **Lawyers expect AI to give back about 5 hours a week** (240 a year, about USD 19k of value each), up from 4 hours in 2024. Firms with an AI strategy are twice as likely to see AI-driven revenue growth. ([Thomson Reuters, Future of Professionals 2025](https://www.thomsonreuters.com/en/press-releases/2025/june/the-ai-adoption-reality-check-firms-with-ai-strategies-are-twice-as-likely-to-see-ai-driven-revenue-growth-those-without-risk-falling-behind))
- **Adoption is real but shallow.** ABA TechReport: law firm AI use went from 11% (2023) to 30% (2024). Firms of 100+ lawyers are at 46%, solos at 18% ([LawSites](https://lawnext.com/2025/03/aba-tech-survey-finds-growing-adoption-of-ai-in-legal-practice-with-efficiency-gains-as-primary-driver.html)). Clio reports 79% of legal professionals use some AI, but use of legal-specific AI fell to 40% from 58%, because free general tools are good enough for casual use ([2Civility summary of Clio 2025](https://www.2civility.org/2025-clio-legal-trends-report/)). Lesson: a legal product wins daily use only by owning workflows a general chatbot cannot touch (court data, matter records, time, approvals).
- **Shadow AI.** 34% of professionals use AI their firm has not approved ([TR Future of Professionals 2026](https://europe.thomsonreuters.com/guides/future-of-professionals)). Habit is already forming; the question is whether it forms on a governed tool.
- **Time capture is where AI meets revenue.** Smokeball AutoTime records activity in the background and produces draft entries; Smokeball claims users bill 10 to 30% more (vendor figure) ([Smokeball](https://www.smokeball.com/blog/smokeball-releases-the-first-automatic-time-recording-feature)). Laurel (formerly Ping) raised USD 100M in June 2025 with 100+ large firms including Freshfields; Ping earlier claimed 32 more billable minutes per lawyer per day ([LawSites](https://lawnext.com/2025/06/ai-timekeeping-platform-laurel-raises-100m-in-series-c-round.html), [Legal IT Insider](https://legaltechnology.com/ping-clocks-up-13-2m-series-a-funding-in-bid-to-automate-timekeeping/)). Intapp rebuilt Time and Compliance around agents in February 2026 ([Intapp Celeste](https://www.businesswire.com/news/home/20260225298423/en/intapp-announces-celeste-agentic-ai-for-professional-firms/)).

### 2.2 Courts and dates

**United States**
- PACER costs USD 0.10 a page, capped at USD 3.00 per document; USD 30 or less a quarter is waived ([PACER FAQ](https://pacer.uscourts.gov/help/faqs)). CM/ECF sends a Notice of Electronic Filing (NEF) email for every docket entry; the first view through that email is free to parties [unverified detail]. PacerPro is built on this ([LTH](https://www.legaltechnologyhub.com/vendors/pacerpro/)).
- CourtListener (Free Law Project) API v4 has docket alerts and search alerts with webhooks, and @recap.email auto-subscribes alerts as NEF emails arrive ([alerts API](https://wiki.free.law/c/courtlistener/help/api/rest/v4/alerts), [RECAP API](https://wiki.free.law/c/courtlistener/help/api/rest/v4/recap), [RECAP search alerts](https://www.legaltechmonitor.com/2025/06/courtlistener-launches-recap-search-alerts-for-pacer-filings-google-alerts-for-federal-courts/)). Docket Alarm covers federal courts, state courts in 33 states and agencies through an API ([Docket Alarm API](https://www.docketalarm.com/api)).
- Court rules deadline engines are licensed content: CalendarRules covers federal, state, bankruptcy, appellate, local, judge and agency rules in all 50 states with Outlook and Google calendar integrations ([CalendarRules](https://www.calendarrules.com/)); LawToolBox calculates 80+ court-specific deadlines from one trigger date and lives inside Outlook and Teams ([LawToolBox](https://www.lawtoolbox.com/)). State e-filing (Tyler Odyssey eFileAndServe, File & ServeXpress) is portal based [unverified].
- Immigration: USCIS offers a developer portal (Torch) with a Case Status API: sandbox first, then a demo to USCIS for production keys ([USCIS developer portal](https://developer.uscis.gov/)). Docketwise fills forms from a multilingual intake questionnaire, tracks deadlines and passes along USCIS updates, and translates client messages ([Docketwise](https://www.docketwise.com/)).

**India**
- There is no official public API for eCourts case status or cause lists. Commercial wrappers and scrapers exist (Surepass CNR API, Meon eCourts API, the open-source `bharat-courts` SDK covering 25+ High Courts and 700+ district courts) ([Surepass](https://surepass.io/ecourt-cnr-search-api/), [Meon](https://meon.co.in/ecourts-api), [bharat-courts](https://pypi.org/project/bharat-courts/0.3.1/)). Scraping may breach portal terms, which is why LAWYER-WORKFLOW-PLAN.md section 4 postponed this until a licensed provider is chosen.
- The government's own eCourts Services app 4.0 (live 5 May 2026) searches by CNR, case number, party, advocate or FIR, keeps "My Cases" refreshed automatically and has a cause list calendar ([Calcutta HC notice](https://www.calcuttahighcourt.gov.in/index.php/Notice-Files/general-notice/16947), [Telangana HC manual](https://tshc.gov.in/documents/admin_2026_05_25T13_31_22.pdf)). That is the bar Lisa must clear: she must link the case status to the matter, the documents and the next action, not just show it.
- NJDG holds status for about 24.8 crore cases and 24.5 crore orders and judgments ([Lok Sabha answer](https://eparlib.nic.in/bitstream/123456789/2974134/1/AU1174.pdf)). eCourts Phase III has Rs 7,210 crore over four years ([Rajya Sabha answer](https://rsdebate.nic.in/bitstream/123456789/757497/1/PQ_267_13032025_U1717_p1191_p1194.pdf)).
- Supreme Court: eFiling 2.0 at efiling.sci.gov.in ([manual](https://efiling.sci.gov.in/uploaded_docs/user_manual/eFM_2.0_Manual.pdf)); Advocates-on-Record mark appearance slips online with an OTP from cause list publication until 11:30 am on the hearing day ([Verdictum](https://www.verdictum.in/court-updates/supreme-court/online-portal-for-filing-appearance-slips-jan-2-1455185)).
- **Courts are moving to WhatsApp themselves.** On 7 October 2026 the Gujarat High Court began sending each advocate their own daily cause list as a PDF on WhatsApp every evening, with case status, certified copies and fee receipts planned next ([LiveLaw](https://www.livelaw.in/news-updates/gujarat-high-court-launches-whatsapp-messaging-service-with-daily-cause-list-delivery-to-lawyers-553677)). The Supreme Court and Delhi HC run WhatsApp channels ([Verdictum](https://www.verdictum.in/court-updates/high-courts/rajasthan-high-court/vivek-firoda-v-the-rajasthan-high-court-whatsapp-1589760)). Delhi HC cause lists note that documents sent by email or WhatsApp are not accepted in court ([Delhi HC cause list](https://delhihighcourt.nic.in/files/causelistfiles_archive/CauseListFile_6IXYV11UKUY.PDF)).
- Provakil maps 80,000 to 90,000 cause lists to cases daily and alerts on orders, judgments, bench changes and listings; a Jaipur practice reports about 15 hours a week saved (vendor case study) ([Provakil](https://provakil.com/customer-stories/managing-causelists-clients-and-more-provakil-helps-the-law-desk-streamline-cases-across-120-forums/)).
- Court fees are paid as e-court fee through SHCIL (StockHolding) online or at court counters ([StockHolding](https://blog.stockholding.com/e-stamping-services-by-stockholding.html), [Allahabad HC](https://www.allahabadhighcourt.in/event/event_6827_26-11-2019.pdf)).
- The working pattern of an Indian litigator (checking the cause list the night before and early morning, tracking "next date" after each adjournment, munshis/clerks handling filing and fees, juniors and clients on WhatsApp, a paper or app diary) is widely known but not well documented in sources found this session [unverified]. The pilot firms should confirm it in interviews.

### 2.3 Languages (India)

- Sarvam AI API: speech to text Rs 30 per audio hour (Rs 45 with speaker labels), text to speech from Rs 15 per 10k characters, translation and transliteration Rs 20 per 10k characters ([Sarvam pricing](https://docs.sarvam.ai/api-reference-docs/pricing)).
- Bhashini: government platform, text translation across 22 languages ([UNICEF](https://www.unicef.org/digitalimpact/bhashini-ai-making-languages-more-accessible-digital-technology), [ULCA code](https://github.com/bhashini-dibd/ulca)). IndicTrans2 (AI4Bharat): open translation model for all 22 scheduled languages, can run on our own hardware for residency ([IndiaAI](https://aikosh.indiaai.gov.in/home/models/details/indic_trans2.html)); licence to be checked.
- The Supreme Court's SUVAS translation programme shows the demand and the difficulty: 2,283 judgments translated by January 2023, mostly into Hindi ([SC Observer](https://www.scobserver.in/journal/sc-releases-1268-judgment-translations-on-republic-day/)).
- Adalat AI's courtroom transcription is mandatory in Kerala trial courts from 1 November 2025 ([Onmanorama](https://www.onmanorama.com/news/kerala/2025/10/01/adalat-ai-kerala-high-court.amp.html)): Indian courts already accept speech AI.

### 2.4 Channels (India)

- WhatsApp Business Platform: per-message pricing since 1 July 2025; only delivered templates are charged; replies inside the 24-hour customer service window are free, and utility templates inside that window are free too ([Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)). India rates are around Rs 0.115 for a utility message and Rs 0.86 for marketing ([Zoko](https://www.zoko.io/post/messagebird-whatsapp-business-api-pricing)). INR billing is mandatory for eligible Indian accounts from 1 January 2027.
- **Policy risk:** from 15 January 2026 Meta bans general-purpose AI assistants on the Business API; AI that is ancillary to a business's own service (support, reminders, bookings) is allowed ([respond.io](https://respond.io/blog/whatsapp-general-purpose-chatbots-ban), [Business Standard](https://www.business-standard.com/technology/tech-news/meta-bans-ai-chatbots-from-whatsapp-business-api-chatgpt-to-shut-down-jan-2026-125102200335_1.html)). Lisa on WhatsApp must therefore be framed and built as the firm's practice-management notifications and capture channel (brief, cause list, reminders, notes in), not as an open chatbot.

### 2.5 What competitors ship (for the gap list)

| Product | What matters for daily use |
|---|---|
| Harvey | Harvey II (Aug 2026): matter Spaces, tasks shared by lawyers and agents, memory that follows the user across Harvey, Word and Outlook (viewable, editable, never trained on). Mobile app with voice prompting and document scanning (broad release March 2026). Outlook add-in, Word agents, agentic DMS search, Horizon Scanning. Harvey's own survey: 86% of legal professionals use a phone or tablet as their main device away from the desk, only 20% use AI on mobile. ([Harvey II](https://www.harvey.ai/blog/introducing-harvey-ii), [Harvey blog](https://www.harvey.ai/blog), [mobile and voice](https://www.harvey.ai/blog/mobile-voice-announcement), [mobile release notes](https://help.harvey.ai/release-notes/category/mobile)) |
| Legora | Tabular Review, Word add-in with playbooks and native tracked changes, agentic Workflows, client Portal (white-labelled), Intapp Walls and Time connections reported. ([Legora Portal](https://legora.com/product/portal), [Sacra](https://sacra.com/c/legora/)) |
| Clio | Manage AI (successor to Duo), Clio Work agentic workspace (standalone from April 2026), Vincent mobile app, vLex corpus of 110+ jurisdictions, plus the practice core: time, billing, payments, intake (Grow), client portal, conflicts [practice features unverified this session]. ([ClioCon 2025](https://www.clio.com/blog/cliocon-2025-highlights/), [LawSites on Clio Work](https://lawnext.com/2026/04/clio-work-clios-ai-workspace-is-now-available-to-solo-and-smaller-law-firms-as-a-standalone-product.html)) |
| CoCounsel (Thomson Reuters) | Deep Research grounded in Westlaw with KeyCite, a reviewable research plan, guided litigation workflows (complaints, discovery, depositions), hallucination checker, DMS search. ([LawSites](https://www.lawnext.com/2025/08/thomson-reuters-launches-cocounsel-legal-with-agentic-ai-and-deep-research-capabilities-along-with-a-new-and-final-version-of-westlaw.html)) |
| Lexis+ with Protege | 300+ workflows, Shepard's-backed citations, multiple frontier models (Feb 2026). ([LawSites](https://www.lawnext.com/2026/02/lexisnexis-launches-lexis-with-protege-replacing-lexis-ai-with-an-end-to-end-workflow-platform.html)) |
| Spellbook, Ironclad, Luminance, Definely | Word-native redlines under the lawyer's name, playbooks, multi-document agents; Luminance negotiates autonomously; Definely shows defined terms and cross-references in a side panel. ([Sacra Spellbook](https://sacra.com/c/spellbook/), [Ironclad Jurist](https://siliconangle.com/2024/11/14/ironclad-launches-jurist-ai-powered-legal-assistant-contract-work/), [Sifted Luminance](https://sifted.eu/articles/luminance-ai-agent-raise-news), [UKTN Definely](https://www.uktech.news/legal/definely-raises-30m-in-series-b-funding-round-20250609)) |
| Filevine LOIS, EvenUp, Eve, Supio | Litigation and plaintiff AI that writes back into the system of record; free tiers to seed habit. ([Filevine](https://filevine.com/news/filevine-launches-lois-console-ai-that-runs-the-firm/), [Fortune on EvenUp](https://fortune.com/2025/10/07/exclusive-evenup-raises-150-million-series-e-at-2-billion-valuation-as-ai-reshapes-personal-injury-law)) |
| Smokeball, Laurel, Intapp | Automatic time capture and agentic conflicts clearance (above). |
| Litera | Lito agent across Draft and Kira, Litera One iOS app, Foundation conflicts. ([Legal IT Insider](https://legaltechnology.com/litera-gets-into-the-agentic-ai-game-with-formal-lito-launch/)) |
| Granola | Meeting notes that augment the user's own notes, no meeting bot, pre-meeting briefs, Android and Apple Watch, connectors into Claude and ChatGPT. ([Granola blog](https://www.granola.ai/blog), [Series C](https://www.granola.ai/blog/series-c)) |
| Lucio (IN) | AI workspace for drafting, review, diligence, research and translation; claims 200+ organisations and 30 hours saved per lawyer per month. ([BusinessWire](https://www.businesswire.com/news/home/20251006027921/en/Lucio-Raises-%245M-to-Build-AI-Native-Workspace-for-Lawyers)) |
| Jhana (IN) | Research and drafting over about 16M documents with citation checking. ([Entrackr](https://entrackr.com/2024/09/ai-paralegal-startup-jhana-raises-1-6-mn-in-seed-round)) |
| SpotDraft (IN) | CLM; VerifAI contract review running fully on-device. ([BusinessWire](https://www.businesswire.com/news/home/20260126696119/en/SpotDraft-Secures-8M-from-Qualcomm-Ventures-Pioneering-On-Device-AI-for-Enterprise-Legal)) |
| CaseMine AMICUS, SCC Online AI, Manupatra (IN) | Research assistants grounded in proprietary Indian case law databases. ([Bar & Bench](https://www.barandbench.com/news/casemine-launches-amicus-ai-advanced-its-most-powerful-ai-model-for-legal-work), [SCC Online](https://www.scconline.com/blog/?p=373686)) |
| Provakil (IN) | Case and cause list tracking across 120+ forums, timesheets, invoicing. (above) |

**Notable absence:** none of the products found ship a WhatsApp or SMS channel for lawyers. Courts in India are now doing it themselves. That is open ground for Lisa in India.

---

## 3. A lawyer's day with Lisa

Each timeline shows the touchpoint, the channel, and whether it exists today (**Built**), is a small extension (**Extend**) or is new (**New**, with the gap number from section 4).

### 3.1 Maya, US commercial litigator, 120-lawyer firm, New York

| Time | Moment | What Lisa does | Channel | Status |
|---|---|---|---|---|
| 6:15 | Wakes, picks up phone | Lock-screen push: "3 overnight filings on 2 matters; opposition brief draft ready; 1 approval." Tap opens the PWA brief | Push (PWA) | New (G1) |
| 6:20 | Coffee | Morning brief: today's calendar, deadlines in 48h, overnight NEFs summarised with the new deadline each one triggers (proposed, unconfirmed), what Lisa did overnight | PWA, email | Brief Built; NEF and night shift New (G5, G8) |
| 7:30 | Commute | Calls the Lisa line: "Read me the new motion in Acme and what we must answer by when." Lisa reads the summary, proposes the response deadline from the court rules engine, asks to start an opposition plan | Phone line | Phone Built; rules New (G5) |
| 8:45 | Desk | Today page: approve the deadline proposals in one screen; the opposition plan is compiled, she approves it | Web | Built |
| 9:00 | Email | Inbox triage: court notices, opposing counsel, client mail sorted; Lisa drafted 4 replies in Outlook drafts | Web, Outlook | Built (`email_triage`) |
| 10:00 | Client call on Zoom | Lisa notes run from her laptop (no bot joins); after the call: summary, action items as task proposals, a client follow-up draft, and a 0.6h time entry draft | Desktop capture | New (G7, G4) |
| 11:30 | Drafting | Word add-in: Lisa redlines the settlement agreement against the firm playbook and Maya's own saved preferences ("never accept 'best efforts'") | Word | Built; preferences New (G6) |
| 13:00 | Lunch | Push: "Judge Ramos moved the hearing to Thursday 2 pm (docket entry 41). Clash with your deposition. Proposal: ask Ben to cover the deposition." | Push | New (G5) |
| 14:00 | Research | Asks Lisa for authority on spoliation sanctions in SDNY; answers carry verified quotes and a treatment check | Web | Research Built; citator New (G15) |
| 16:00 | Team | @mentions associate on an issue: "Check exhibit 14 against the timeline." Associate gets a push | Web | New (G18) |
| 18:30 | Leaving | Evening brief: what got done, what Lisa will work on overnight (she chooses: "draft the reply chronology, cite-check the brief, pull all docket entries since August"), 5.8h of draft time entries to review | PWA, email | Evening brief Built; night shift and time New (G8, G4) |
| 21:30 | Couch | Reviews and approves time entries on phone in 90 seconds, edits one narrative | PWA | New (G4) |
| 22:30 | Before sleep | Quiet hours begin; only court notices marked urgent get through, everything else waits for the morning brief | Push policy | New (G9) |

### 3.2 Luis, US immigration lawyer, 12-person firm, Houston

| Time | Moment | What Lisa does | Channel | Status |
|---|---|---|---|---|
| 6:30 | Wakes | Push: "USCIS: 2 receipts changed status overnight (1 approval, 1 RFE). Visa bulletin out today: 3 clients now current." | Push | New (G21) |
| 7:00 | Breakfast | Brief with the RFE: what is asked, response deadline, missing documents, draft client message in Spanish asking for those documents | PWA | New (G21, G11) |
| 8:00 | Drive | Lisa line: "Call me back when the RFE checklist is ready." | Phone | Built |
| 9:00 | Office | Approves the Spanish client message; client receives a secure upload link (client portal) | Web, portal | New (G13) |
| 10:00 | Consultations | New lead from the website intake form, conflicts run automatically against all parties, beneficiaries and petitioners; consult notes captured; engagement letter drafted and sent for e-signature after approval | Web, e-sign | Intake Built; conflicts, e-sign New (G10, G14) |
| 12:30 | Lunch | Per-matter browser checks the USCIS online account for a client (lawyer types the password, Lisa does the rest) and saves the notice PDF to the matter | Lisa's browser | Browser Built; recipes New (G20) |
| 14:00 | Forms | Lisa fills I-130 / I-485 data from the intake questionnaire and documents, each value with its source quote; Luis reviews | Web | New (forms pack, part of G21) |
| 17:00 | Client calls | Client WhatsApp/SMS in Spanish: Lisa translates in and drafts replies out, never sends without approval | SMS/WhatsApp | New (G2, G11) |
| 19:00 | Evening | Evening brief and time/fee log (flat-fee matters: no hours, but a task log the client portal can show) | PWA | Extend |
| 22:00 | Quiet hours | Nothing but true emergencies (detention-related matters flagged by the lawyer) | Push policy | New (G9) |

### 3.3 Arjun, advocate in the Delhi High Court, 25-lawyer chamber/firm

| Time | Moment | What Lisa does | Channel | Status |
|---|---|---|---|---|
| Previous evening 20:00 | Cause list published | Lisa reads the advance and daily cause lists, finds Arjun's matters (by advocate name, case number, CNR, party), maps each to the matter: court number, item number, bench, listing purpose; flags a matter listed before a new bench; sends one WhatsApp message (utility template) with the list and a link | WhatsApp, PWA | New (G2, G3) |
| 20:05 | At home | Taps "Prep me": hearing bundle for tomorrow's 2 matters builds (chronology, last order, pleadings, open issues) | WhatsApp link to PWA | Bundle Built (`hearing_capture`); trigger New |
| 6:00 | Wakes | WhatsApp: "Good morning. Court 34, item 12 and Court 7, item 41. Last order in Sharma v. Kapoor directed reply in 4 weeks: due today. Junior Priya confirmed." Plus a 60-second voice note version in Hindi or English | WhatsApp | New (G2, G12) |
| 7:00 | Commute (car with driver) | Speaks to Lisa in Hindi: "Kapoor matter mein last order kya tha?" Lisa answers in Hindi with the order date and operative lines | Voice (pet on phone) or phone line | Voice Built (Hindi); India number New |
| 9:45 | Court-day mode | PWA switches to court mode: big type, the two matters only, bundle offline, item tracking ("Court 34 is at item 8") where the court publishes a live display board [unverified per court], one-tap "note" | PWA court mode | New (G16) |
| 11:20 | After the hearing | Dictates a 40-second voice note on WhatsApp in Hinglish: "Adjourned, next date 14 November, opposite side to file counter in 2 weeks, we get rejoinder 1 week after." Lisa transcribes, extracts next date and directions with the quote, proposes updates | WhatsApp voice note in | Hearing notes Built; WhatsApp in New (G2) |
| 11:25 | Corridor | Approves the proposals with one tap; the junior and the clerk get tasks; the client gets a draft update in Hindi for Arjun's approval | WhatsApp link to PWA | Proposals Built; client update New (G13) |
| 14:00 | Chamber | Lisa translated the Hindi FIR and the Marathi agreement into English with a side-by-side view and transliterated names, every translated line tied to the original | Web | New (G11) |
| 16:00 | Drafting | Writ petition draft in Word in the court's format, with list of dates and synopsis built from the matter graph | Word | Draft Built; Indian pleading formats New (G17) |
| 18:00 | eCourts check | Lisa checked case status by CNR for all 140 active matters at 5 pm: 3 orders uploaded, summarised, next dates proposed | WhatsApp, PWA | New (G3) |
| 21:00 | Evening | Evening brief: tomorrow's listings (when published), appearance log for fee notes, what Lisa will do overnight | WhatsApp | Brief Built; channel New |
| 23:00 | Quiet hours | Nothing until the morning, unless a supplementary list adds a matter for tomorrow | Policy | New (G9) |

---

## 4. Gap list, ranked

Scoring: **Impact** on daily use (1 to 5: how many days, how many times a day, how much it saves) times **Reach** (share of target lawyers it touches, 1 to 3), divided by **Effort** (S = 1, M = 2, L = 3, XL = 4; effort assumes one senior engineer working with Claude Code; "ew" = engineer-weeks). Ties broken by how much the gap builds habit (a daily trigger beats a monthly one).

| # | Gap | Region | Impact | Reach | Effort | Score | Effort (ew) |
|---|---|---|---|---|---|---|---|
| G1 | Mobile PWA with push, quick capture and installable app | Both | 5 | 3 | M | 7.5 | 3 to 4 |
| G2 | WhatsApp channel (brief, cause list, voice notes in, approvals by link) | IN (SMS for US) | 5 | 3 | M | 7.5 | 3 to 4 |
| G3 | Cause list watch and case status by CNR (eCourts, SC, HCs) | IN | 5 | 3 | M | 7.5 | 4 to 6 |
| G4 | Automatic time capture and billing entries | Both | 5 | 3 | M | 7.5 | 4 |
| G5 | US docket tracking (NEF parsing, CourtListener/PACER) and court rules deadlines | US | 5 | 3 | L | 5 | 5 to 8 |
| G6 | Lisa's memory of the lawyer (preferences, style, habits) | Both | 4 | 3 | S | 12 (cheap) | 1 to 2 |
| G7 | Meeting notes (Zoom, Teams, Meet, phone, in person) without a bot | Both | 4 | 3 | M | 6 | 3 to 4 |
| G8 | Lisa's night shift (background multi-agent work overnight) and proactive suggestions | Both | 4 | 3 | M | 6 | 3 |
| G9 | Notification policy and digest (quiet hours, urgency, batching) | Both | 4 | 3 | S | 12 (cheap) | 1 |
| G10 | Conflicts check (parties, adverse parties, related entities, Indian name variants) | Both | 4 | 3 | M | 6 | 3 |
| G11 | Translation and transliteration for Indian languages (and Spanish for US immigration) | IN (+US) | 5 | 2 | M | 5 | 3 |
| G12 | Voice in more Indian languages and spoken briefs | IN | 4 | 2 | S | 8 | 1 to 2 |
| G13 | Client portal and client updates | Both | 3 | 3 | L | 3 | 6 to 8 |
| G14 | E-signature (DocuSign, Dropbox Sign; Aadhaar eSign in India) | Both | 3 | 3 | S | 9 | 1 to 2 |
| G15 | Legal research with a citator (treatment checks) | Both | 4 | 3 | L | 4 | 4 to 8 plus licence |
| G16 | Court-day mode (and offline) | Both, IN first | 4 | 2 | S | 8 | 2 |
| G17 | Word add-in depth (matter-aware drafting, Indian pleading formats, defined terms, cross-refs) | Both | 4 | 2 | M | 4 | 3 |
| G18 | Collaboration: comments, @mentions, assignments | Both | 3 | 3 | M | 4.5 | 2 to 3 |
| G19 | Firm-wide search (all matters you can see, mail, calendar, library) | Both | 4 | 3 | M | 6 | 2 to 3 |
| G20 | Per-matter browser: court portal recipes and filing assistant | Both | 4 | 2 | M | 4 | 4 |
| G21 | Immigration pack (USCIS case status, RFE tracking, visa bulletin, form fill) | US | 5 | 1 | M | 2.5 (vertical) | 4 |
| G22 | Playbook contract review depth (fallback ladders, negotiation history, counterparty memory) | Both | 3 | 2 | M | 3 | 2 to 3 |
| G23 | Templates, clause bank and knowledge reuse across matters | Both | 3 | 3 | M | 4.5 | 2 to 3 |
| G24 | Command palette as an action launcher (Superhuman-style) and keyboard coverage | Both | 3 | 2 | S | 6 | 1 |
| G25 | Matter budgets and fee estimates | US mostly | 2 | 2 | M | 2 | 2 |
| G26 | Intake front door (website form, booking link, missed-call capture) | Both | 3 | 2 | M | 3 | 2 |
| G27 | DMS connectors (iManage, NetDocuments, SharePoint, OneDrive) | US mid-size | 3 | 2 | L | 2 | 6+ |
| G28 | Clerk and junior roles (India munshi workflow), delegation and appearance log | IN | 3 | 2 | S | 6 | 1 to 2 |
| G29 | Gmail sidebar (Workspace add-on) to match the Outlook pane | Both | 2 | 2 | M | 2 | 2 (plus CASA) |
| G30 | Limitation and court-fee calculators (India) | IN | 3 | 2 | S | 6 | 1 to 2 |
| G31 | Weekly "Lisa saved you" review and firm usage insights | Both | 2 | 3 | S | 6 | 1 |
| G32 | SSO/SCIM, MDM-friendly mobile, enterprise table stakes | US mid-size | 2 | 2 | M | 2 | 3 |

The cheap high scorers (G6, G9, G24, G16, G12, G14, G28, G30, G31) should be built alongside the big ones because they make the big ones feel finished.

**Top 10 to build first** (score, then how strongly the gap creates a daily trigger): G1 PWA and push, G2 WhatsApp, G3 cause list and CNR watch, G4 time capture, G5 US docket and rules deadlines, G6 lawyer memory with G9 notification policy, G7 meeting notes, G8 night shift and proactive suggestions, G10 conflicts, G11 plus G12 Indian languages in text and voice.

### G1. Mobile PWA with push, quick capture and install

- **What:** installable Progressive Web App for the existing Next app (manifest, service worker, icons), Web Push (iOS 16.4+ supports push for installed web apps [unverified version detail]), a phone-first layout for Today, Approvals, Calendar, Inbox and a matter's Court tab, plus a share target ("share to Lisa" a PDF, photo or voice memo into a matter) and a big capture button (dictate, photo, note).
- **Why:** the morning and evening touchpoints happen on the phone. Harvey's own survey: 86% use a phone or tablet as the main device away from the desk, 20% use AI there ([Harvey](https://www.harvey.ai/blog/work-from-anywhere-with-harvey)). Without push, every other trigger in this plan is an email.
- **Competitors:** Harvey mobile, Clio's Vincent app, Litera One iOS.
- **Build:** `app/manifest.ts` and a service worker under `public/`; a `push_subscriptions` collection (firm-scoped rules per tenancy memory); `engine/src/workflow/notify.ts` gains a channel router (email, push, WhatsApp, SMS) with VAPID web push; phone-first variants of `components/os/today/*` and `components/os/approvals/*`; `app/(os)/capture` for the share target posting to `POST /api/os/matters/:id/sources`. The old Flutter work in `docs/MOBILE.md` is retired; a native wrapper (Capacitor) can come later only if push on iOS proves unreliable.
- **Region:** both.

### G2. WhatsApp channel (India), SMS fallback (US)

- **What:** each lawyer links their WhatsApp number (proved the same way as the phone line). Lisa sends utility templates: morning brief, cause list for tomorrow, deadline reminders, "approval waiting", "order uploaded". Lawyers send in voice notes (hearing notes, instructions), photos of orders or documents, and short text commands ("brief", "next date Kapoor"). Every reply that touches matter content is a short summary plus a signed deep link into the PWA; full documents never travel over WhatsApp by default. Approvals are never done inside WhatsApp; the link opens the approval screen.
- **Why:** WhatsApp is how Indian lawyers, juniors, clerks and clients already work; the Gujarat High Court now sends cause lists there. No legal AI competitor offers it. Cost is trivial (utility template about Rs 0.115; replies in the 24-hour window are free) ([Meta](https://developers.facebook.com/docs/whatsapp/pricing)).
- **Risks and rules:** Meta's January 2026 ban on general-purpose AI assistants means Lisa on WhatsApp must be the firm's practice notification and capture service, with fixed functions, not open chat ([respond.io](https://respond.io/blog/whatsapp-general-purpose-chatbots-ban)). Privilege and DPDP: minimise content in messages (matter codes, counts, dates; firm setting for "names in messages: off"), keep media for no longer than transcription, record consent per lawyer. Use the firm's verified business number when a firm wants client messaging (later), and a CouncilGPT number for lawyer-only messages.
- **Build:** a `channels` module next to `engine/src/workflow/notify.ts`; WhatsApp Cloud API directly or via a BSP (Plivo also offers WhatsApp [unverified], which would reuse the phone line account); webhook route `app/api/whatsapp/route.ts` with signature check; inbound voice notes go through `lib/os/transcribe.ts` (Gemini, or Sarvam for Indian languages, see G11) and then the existing `hearing.capture` extraction into `proposals`; templates in `engine/src/workflow/brief.ts`; firm switch `whatsapp` in `lib/os/workflow.ts`. US: the same router over SMS (Plivo) for reminders only.
- **Region:** India first; SMS for US.

### G3. Cause list watch and case status by CNR (India)

- **What:** for every matter with a CNR, case number or diary number, Lisa watches: (a) cause lists (advance, daily, supplementary) for the SC, the firm's High Courts and district courts; (b) case status and next date; (c) new orders and judgments, which are downloaded, read and summarised into the matter with "what changed". Listings become calendar items (unconfirmed until accepted). Bench changes, "not listed" surprises and mismatched next dates are flagged.
- **Why:** this is the first thing an Indian litigator checks every evening and morning. It is the strongest daily trigger available in India, and eCourts Services 4.0 already does the raw part for free, so Lisa must add the matter link, the order summary and the next action.
- **Competitors:** Provakil (cause list mapping, alerts), eCourts Services app, Legitquest, CaseMine.
- **Build:** a provider interface `engine/src/courts/provider.ts` with adapters: licensed API first (Surepass, Meon, or a data partner such as Provakil/Legitquest), court PDF cause lists parsed directly where published openly (Delhi HC publishes PDFs), and Lisa's browser for portals that need a person (CAPTCHA handed to a human, never solved). Store `court_cases` (CNR, court, case number, parties, advocates, last_fetched, next_date) and `cause_list_entries`; jobs on the existing scheduler (`engine/src/workflow/scheduler.ts`, `jobs.ts`) at publication times; matching reuses the CNR and case number rules in `engine/src/workflow/triage-rules.ts`; new orders enter as `sources` with origin `court`, triggering `change.report`. Legal review of each source's terms before turning it on, as the plan already requires.
- **Region:** India.

### G4. Automatic time capture and billing entries

- **What:** Lisa drafts time entries from what already passes through CouncilGPT: documents opened and edited, Word add-in sessions, emails read and drafted per matter (mail sync), calendar events and calls linked to matters, phone and voice sessions, hearings attended (court mode), browser sessions. Each evening the lawyer sees "6.2h across 5 matters" with narratives, edits and approves. Exports: LEDES 1998B with UTBMS codes and CSV for US billing systems; Clio and PracticePanther push later; India: an appearance and fee log (many Indian litigators bill per appearance or per stage), fee notes and GST-ready invoice drafts.
- **Why:** utilization is 38%; the missing hours are mostly unrecorded work. Time capture is the one AI feature that pays for itself in money every day, which also answers the "AI hurts the billable hour" objection.
- **Ethics:** ABA Formal Opinion 512: bill only the time actually spent, no billing for learning the tool ([ABA](https://www.americanbar.org/news/abanews/aba-news-archives/2024/07/aba-issues-guidance-lawyers-use-ai-tools/)). Lisa's own work is shown separately and never inflated into lawyer time; entries are drafts until the lawyer approves; no "you could bill more" nudges.
- **Competitors:** Smokeball AutoTime, Laurel, Intapp Time, Clio.
- **Build:** new `time_entries` collection (firm, user, matter, start, minutes, activity, narrative, evidence event ids, status draft/approved/exported); an engine job `engine/src/workflow/timecapture.ts` that sessionises the audit chain (`engine/src/audit.ts` events already carry actor, matter and time) plus mail and calendar rows; one cheap model call per day per lawyer for narratives; review screen on Today (evening) and PWA; export in `lib/os/billing-export.ts` (keep apart from SaaS `lib/os/billing*.ts`). Firm switch `time_capture`.
- **Region:** both.

### G5. US docket tracking and court rules deadlines

- **What:** (a) NEF emails from CM/ECF, already arriving in the connected mailbox, are recognised by rules, the free-look document is fetched once, saved to the matter and summarised; (b) CourtListener docket alerts for every federal case linked to a matter, with RECAP webhooks; state courts via Docket Alarm or the per-matter browser; (c) each new entry proposes deadlines from a licensed court rules engine (CalendarRules or LawToolBox), shown as unconfirmed until a lawyer accepts.
- **Why:** docket events are the litigator's equivalent of the cause list: daily, urgent and tied to malpractice risk. Today Lisa sees the NEF email but does not act on it.
- **Build:** NEF parser in `engine/src/workflow/triage-rules.ts` (sender `ecf*@*uscourts.gov` patterns, case number, document link) feeding a `court.fetch` job that uses the matter browser profile when a PACER login is needed (the lawyer types it once; Lisa never types passwords per `browse-policy.ts`); CourtListener client in `engine/src/courts/courtlistener.ts` (the research client already exists); rules engine adapter `engine/src/courts/rules.ts` behind an interface so CalendarRules/LawToolBox can be swapped; deadlines go through `proposals`. Budget PACER fees per firm (USD 0.10 a page, USD 3 cap).
- **Region:** US.

### G6. Lisa's memory of the lawyer

- **What:** per-lawyer memory alongside firm and matter memory: drafting style, words to avoid (and "never use em dashes" style rules), preferred brief time and length, clients they handle personally, courts and judges they appear before, how they like emails signed, which proposals they always reject. Learned from edits and rejections, always visible and editable in Settings, never shared with other lawyers, never used for training. Harvey II made memory its centrepiece ([Harvey II](https://www.harvey.ai/blog/introducing-harvey-ii)).
- **Why:** memory is the "investment" step of the habit loop: every correction makes tomorrow better, and switching away means losing it.
- **Build:** extend `engine/src/memory.ts` with `scope: 'user'` rows (rules: owner only); learning job that compares Lisa's drafts with what the lawyer sent or approved (Outlook/Gmail drafts, Word add-in edits, returned approvals in `runner.ts`) and proposes memories as `proposals` the lawyer accepts; `components/os/settings/` "What Lisa knows about me".
- **Region:** both.

### G7. Meeting notes without a bot

- **What:** a Granola-style recorder: the lawyer starts notes on laptop or phone; Lisa captures system and mic audio locally, transcribes, merges with the lawyer's own typed notes, links to the matter, and proposes tasks, dates and a follow-up draft. Works for Zoom, Teams, Meet, phone calls and in-person conferences. Pre-meeting brief 10 minutes before a calendar event that is linked to a matter.
- **Why:** client calls and internal meetings are daily; notes are the input for tasks, time entries and client updates. Bots joining calls are unpopular and raise consent questions.
- **Ethics:** recording consent differs by US state (all-party consent states) and by country; NYC Bar Formal Opinion 2025-6 asks lawyers to weigh AI recording and tell clients the downsides; class actions against Otter and Fireflies are pending ([ABA Journal](https://www.abajournal.com/news/article/use-humans-not-ai-to-take-meeting-notes-lawyers-say)). Default: consent prompt with a spoken or typed notice, audio discarded after transcription (as intake does today), transcript kept as a matter source only when the lawyer saves it.
- **Build:** reuse `components/os/new-matter/use-live-recorder.ts` and `lib/os/transcribe.ts`; a `meeting_notes` flow on the matter's Court/Lisa tab and in the PWA; desktop system-audio capture needs a small companion (Tauri or Electron) later, the PWA can record the mic and tab audio first; extraction reuses `hearing.capture` into `proposals` and `tasks`; pre-meeting brief job on the calendar sync.
- **Region:** both.

### G8. Lisa's night shift and proactive suggestions

- **What:** at the evening brief Lisa proposes three to five pieces of work to do overnight ("cite-check the brief", "build the chronology from yesterday's production", "compare the new draft with our last turn", "pull all orders in the 12 matters listed this week") and the lawyer ticks which to run; results are waiting in the morning brief. During the day, proactive cards: "Opposing counsel's email changes the indemnity cap: re-run the issue?" "Hearing in 3 days and no bundle yet: build it?" Everything runs inside existing plan approval rules.
- **Why:** this is the Claude Code background agent pattern: the lawyer delegates before leaving and comes back to finished work, a variable reward that is also genuine value.
- **Build:** `engine/src/workflow/jobs.ts` already gives leased jobs; add a `suggestions` generator in `engine/src/workflow/` from graph gaps (`engine/src/graph/*`), stale matters, upcoming hearings, unanswered mail; overnight queue with a per-firm token budget (`engine/src/budget.ts`) and quiet-hour scheduling; results summarised in `brief.ts`. Proposals UI already exists.
- **Region:** both.

### G9. Notification policy and digest

- **What:** one policy per lawyer: quiet hours (default 22:00 to 06:30 local), urgent-only exceptions (court notices, same-day listings, lawyer-marked matters), batching into the morning and evening brief, channel preferences (push, WhatsApp, email), weekend rules. "Why did I get this?" on every notification.
- **Why:** the habit must survive without burnout; lawyers already suffer from being always on. A noisy assistant gets muted in a week.
- **Build:** `users.notify_policy` JSON plus a router in `notify.ts` used by every sender (brief, reminders, tasks, proposals, court alerts); `components/os/settings/brief-settings.tsx` grows into "Notifications".
- **Region:** both.

### G10. Conflicts check

- **What:** search every party, adverse party, related company, director, counsel and witness across all matters (open and closed), leads and contacts, with fuzzy matching, corporate family links and Indian name handling (transliteration variants, initials, "s/o" patterns). Run automatically on every lead and new matter, and on new parties found in documents (Lisa's graph already extracts entities). Results go to a named partner who clears or declines; the decision is audited. Lateral hire import (CSV of prior matters).
- **Why:** required before every engagement; today v5 has only a hint against `clients`. Intapp and Litera sell this to large firms; small and mid-size firms do it in spreadsheets.
- **Build:** a `parties` index built from `matters`, `contacts`, `leads`, and graph entities (`engine/src/graph/build.ts`); matching in `lib/os/conflicts.ts` (trigram plus phonetic plus transliteration via G11); "Conflict check" step in `components/os/new-matter/steps.tsx` and on leads in the Inbox; results respect ethical walls (show only that a hit exists to walled users).
- **Region:** both.

### G11. Translation and transliteration (Indian languages; Spanish for US immigration)

- **What:** translate Hindi and regional-language documents (FIRs, revenue records, agreements, orders of lower courts) into English with a side-by-side view where each English sentence links to the source span (extend the existing span verification so a translation is traceable). Transliterate names consistently for search and conflicts. Translate outgoing client messages after lawyer approval.
- **Why:** a large share of trial court and police records are in regional languages; English-only tools cannot read the file. Lucio advertises translation; SUVAS shows the institutional demand.
- **Build:** a `translate` capability in `engine/src/capabilities/` using a provider interface: IndicTrans2 self-hosted for residency, Sarvam or Bhashini APIs as options, Claude for review of legal terms; store translations as derived `sources` with `origin: 'translation'` and a mapping table for spans; OCR already reads scans natively.
- **Region:** India, plus Spanish and other languages for US immigration.

### G12. Voice in more Indian languages and spoken briefs

- **What:** add Tamil, Kannada, Marathi, Bengali, Gujarati and Malayalam to the voice pet; spoken morning brief as an audio file (WhatsApp voice note or podcast-style in the PWA); code-mixed Hinglish handling; an India phone number for the Lisa line.
- **Build:** `voice/` gateway language list and `lib/os/voice-tools.ts` prompts; TTS for the brief audio (Gemini TTS or Sarvam Bulbul) generated in `brief.ts`; India number through Plivo with Indian KYC [unverified requirements].
- **Region:** India.

### G13. Client portal and client updates

- **What:** a secure client space per matter: status in plain language, next date, documents requested and uploaded, invoices, messages. Lisa drafts weekly or post-hearing client updates; the lawyer approves; the client reads them in the portal (or gets a WhatsApp/email notice with a link). No AI chatting with clients in v1.
- **Why:** "what's happening in my case?" calls eat lawyer time; Legora and Clio both ship portals. In India, clients currently get this by calling the junior.
- **Ethics:** Bar Council of India Rule 36 bans solicitation; a portal for existing clients is fine, but nothing that markets or routes prospective clients to lawyers ([SCC Online](https://www.scconline.com/blog/post/2024/07/09/bci-bans-illegal-solicitation-of-legal-services-by-lawyers-on-online-portals-after-madras-hc-decision/)). Client updates are class-3 external communications and always need approval.
- **Build:** new `client` role and `client_access` collection scoped to one matter; `app/(portal)/` routes; uploads land in quarantine first (untrusted content); updates are `work_products` of kind `client_update` sent through the existing approval and outbox.
- **Region:** both.

### G14. E-signature

- **What:** send an approved engagement letter, settlement or vakalatnama-related document for signature; status flows back to the matter. US: DocuSign or Dropbox Sign. India: Aadhaar eSign through a licensed provider (for example Leegality or Digio) where the document type allows it [unverified provider details].
- **Build:** revive the DocuSign connector from the old `lib/connectors/docusign-*.ts` into `lib/os/esign/` with the v5 encrypted token pattern (`secret-box.ts`); sending is class 3 and goes through approvals.
- **Region:** both.

### G15. Legal research with a citator

- **What:** for every authority Lisa cites, show treatment: later cases citing it, whether it was overruled, distinguished or followed. US: CourtListener's citation graph gives "cited by" for free; a licensed citator (vLex/Fastcase, Docket Alarm parent; or a partnership) for negative treatment. India: Indian Kanoon "cited by" and "overruled" signals where available; partnership with CaseMine, SCC Online or Manupatra for depth.
- **Why:** research is the most common legal AI task and verification is the biggest fear (hallucination sanctions). Lisa's span verification is a differentiator but does not answer "is this still good law".
- **Build:** extend `engine/src/capabilities/research.ts` and the `LegalResearchProvider` interface with a `treatment(citation)` method; badge in the evidence drawer (`components/os/evidence-drawer.tsx`).
- **Region:** both.

### G16. Court-day mode and offline

- **What:** on a day with a hearing, the PWA opens to court mode: the day's matters only, item numbers, bench, the bundle cached offline, big type, one-tap voice note, "I'm out of court" button that triggers the post-hearing capture. Offline cache for the hearing bundle and today's list (Indian court buildings often have poor connectivity [unverified, confirm with pilot firms]).
- **Build:** service worker cache of `/today?court=1` and the bundle PDF; a `court_day` view in `components/os/today/`; listing position from G3 where a court publishes live boards.
- **Region:** both, India first.

### G17. Word add-in depth

- **What:** matter-aware drafting that pulls from the matter graph (list of dates, synopsis, facts with sources); Indian pleading formats (writ petition, SLP, plaint, written statement, affidavit, index and list of dates per HC rules); defined-terms and cross-reference checks (Definely-style); "apply my preferences" from G6; compare with last turn; Lisa agents run inside Word as Harvey now does.
- **Build:** `components/os/addin/word/*` new tabs; templates in the library (`clauses`, plus a `templates` collection); a `pleading.format` capability with per-court rules files under `engine/src/country/` profiles.
- **Region:** both.

### G18. Collaboration: comments, @mentions, assignments

- **What:** comments on issues, documents (span-anchored), work product and proposals; @mention a colleague (push, WhatsApp, email per their policy); assign with due date (tasks exist). Lisa can be @mentioned in a thread to act ("@Lisa draft the reply on this point").
- **Build:** `comments` collection (firm, matter, target type and id, span, author, mentions) with matter-boundary rules; UI in the issue panel and doc viewer; notifications through G9.
- **Region:** both.

### G19. Firm-wide search

- **What:** one search box (in the command palette) across every matter the lawyer can see, their mail and calendar, the library and knowledge cards, with ethical walls applied; answers can be "Ask Lisa across matters" with citations.
- **Build:** the MCP `search` tool already searches across matters (`app/api/mcp`); expose it in `components/os/shell/command.tsx`; add mail and calendar indexes; respect walls through `requireMatter` semantics.
- **Region:** both.

### G20. Per-matter browser: portal recipes and filing assistant

See section 5.1. Build on `browser/`, `engine/src/browse.ts`, `browse-policy.ts`.

### G21. Immigration pack (US)

- **What:** USCIS Case Status API watch for every receipt number (Torch developer portal, production keys after demo), RFE and NOID detection and deadline proposals, monthly Visa Bulletin check against clients' priority dates, multilingual intake questionnaires, form data filled from documents with sources, client document checklists.
- **Why:** immigration is a large, process-heavy US practice with many small firms, which fits Lisa's daily-trigger model perfectly; Docketwise and others show the demand.
- **Build:** `engine/src/courts/uscis.ts` adapter on the G3 provider interface; `receipt_numbers` on matters; forms mapping as a capability with span sources.
- **Region:** US.

### G22. Playbook contract review depth

- **What:** fallback ladder per position (standard, fallback 1, fallback 2, walk-away), negotiation history per counterparty ("they accepted a 12-month cap last time"), "what we conceded" summary after each turn.
- **Build:** extend playbook positions in `components/os/library/positions-table.tsx` and `engine/src/capabilities/review.ts`; counterparty memory as matter-linked `memories`.
- **Region:** both.

### G23. Templates, clause bank and knowledge reuse

- **What:** firm templates with fields filled from the matter; clause bank with usage stats and "used in 14 matters, last in March"; "similar past work" (approved knowledge cards already exist) surfaced while drafting, not only at matter creation.
- **Build:** `templates` collection; library UI; the Word add-in Draft tab; similarity search reuses library search.
- **Region:** both.

### G24. Command palette as an action launcher

- **What:** every action available from Cmd+K and single-key shortcuts on lists (approve, reject, snooze, assign, file under matter), Superhuman-style; response under 100 ms for navigation ([First Round on Superhuman](https://review.firstround.com/how-superhuman-built-an-engine-to-find-product-market-fit/)).
- **Build:** `components/os/shell/command.tsx` action registry; shortcuts in Inbox, Approvals, Calendar.
- **Region:** both.

### G25. Matter budgets and fee estimates

- **What:** budget per matter or phase, burn from approved time entries (G4), alerts at 50/80/100%, client-facing estimate drafts.
- **Build:** after G4; fields on `matters`, a panel on the overview tab.
- **Region:** US mostly (also Indian corporate firms).

### G26. Intake front door

- **What:** a firm intake form and booking link that create leads in the Inbox (the lead flow exists), missed-call capture on the firm number, prospective client conflict check (G10) before any detail is shared.
- **Ethics (India):** no marketplace or lawyer recommendation (Rule 36).
- **Region:** both.

### G27. DMS connectors

iManage, NetDocuments, SharePoint and OneDrive sync for mid-size US firms; the old connector code covers OneDrive/Drive. Large effort, needed for firms above about 50 lawyers.

### G28. Clerk and junior roles (India)

A `clerk` role that sees listings, filing tasks and fee payments but not privileged analysis; delegation of "check listing", "pay court fee", "collect certified copy" tasks over WhatsApp; an appearance log per lawyer for fee notes.

### G29. Gmail sidebar

A Google Workspace add-on matching the Outlook pane. Needs Google verification and CASA for Gmail scopes (see LAWYER-WORKFLOW-PLAN.md 9.1); lower priority than PWA and WhatsApp.

### G30. Limitation and court-fee calculators (India)

Limitation Act 1963 schedule periods with exclusions, court vacations and holiday calendars per court, court fee by state schedule. Deterministic code, proposals only, with the rule cited.

### G31. Weekly "what Lisa did for you"

A Friday summary: hours drafted and captured, deadlines caught, documents read, approvals made, with honest numbers from the audit chain. Firm admins get the same, aggregated, without content.

### G32. Enterprise table stakes

SSO (Entra, Google), SCIM, MDM-friendly PWA, data export. Needed to sell to firms above about 50 lawyers.

---

## 5. Ideas to make the per-matter browser and voice even better

### 5.1 Lisa's browser

1. **Portal recipes.** Record a successful run (eCourts case status by CNR, Delhi HC case status, SC appearance slip, PACER docket report, USCIS account status, a state e-filing portal) as a replayable recipe: the steps, selectors and checks. Replays run with a fast model and fall back to the full agent only when the page changed (this was already noted as "action caching/replay" in the browser memory). A firm-wide recipe library, curated like playbooks.
2. **Watch mode.** "Watch this page and tell me when it changes": case status pages, a regulator's notice board, a counterparty's filings page. Snapshot diffs on a schedule; only changes reach the lawyer.
3. **Filing assistant with a dry run.** For e-filing: Lisa assembles the documents from the matter, checks page limits, bookmarks, index and paper-book rules, fills the portal form from matter facts with a field-by-field "value and source" panel, and stops at the final submit for the lawyer's yes (already enforced in `browse-policy.ts`). Court fee payment is always the lawyer's hand.
4. **Everything downloaded goes to the matter.** PDFs fetched by the browser land as `sources` with origin `court` or `web`, the URL and a timestamp, so they are evidence, not files in a downloads folder.
5. **Credential handover, never storage.** Lisa never types passwords (current rule). Keep it, and add a clear "Lisa needs you to sign in to PACER" push with a one-tap live view on the phone, so takeover works from court or the car.
6. **Session recordings as audit.** Keep a step log with screenshots for every browser task, attached to the matter's activity, so a partner can see exactly what was done on a portal.
7. **Parallel browsers for batch work.** At night, check case status for 140 matters across portals in parallel under a firm budget; morning brief shows only the changes.
8. **India site.** The browser is US only today. Courts in India are the biggest reason to have it; plan an India deployment (residency: the browser runs in India) once recipes exist.

### 5.2 Lisa's voice

1. **The brief as audio.** A 60 to 90 second spoken brief in the lawyer's language, sent as a WhatsApp voice note or played in the PWA; tapping a line opens the record.
2. **Voice notes in, from anywhere.** WhatsApp voice notes and the phone line both feed hearing notes, instructions to juniors and objectives; all become proposals.
3. **Hands-free car mode.** On the phone line, "continue where we left off" (session memory of the last call), and call-back when long work finishes (exists: `call_when_ready`).
4. **Moot me.** Before a hearing, Lisa asks the questions the bench is likely to ask, from the bundle and the last order, and scores answers against the record (private practice, not stored unless the lawyer saves notes).
5. **Read it to me.** Read a clause, an order or an email aloud with the option to answer or draft a reply by voice (draft only).
6. **Whisper mode.** In court or a meeting, the voice panel switches to text with the same tools, so the lawyer can ask silently.
7. **More languages and code-mixing.** Tamil, Kannada, Marathi, Bengali, Gujarati, Malayalam; Hinglish and Tenglish understood natively; replies in the language asked.
8. **Voice identity.** Keep the PIN; consider speaker verification later only with explicit consent (biometric laws such as Illinois BIPA apply in the US).
9. **Latency budget.** Answers from cached matter facts first (dates, parties, last order) in under a second, with `ask_lisa` reserved for analysis.

---

## 6. Habit loops for lawyers, and the guardrails

Frameworks: Hooked (trigger, action, variable reward, investment) ([Nir Eyal](https://www.nirandfar.com/how-to-manufacture-desire/)); Fogg's B=MAP: behaviour happens when motivation, ability and a prompt meet at the same moment ([Fogg](https://behaviormodel.org/)). Superhuman found product-market fit by focusing on speed and the users who would be very disappointed without it (58% after segmenting) ([First Round](https://review.firstround.com/how-superhuman-built-an-engine-to-find-product-market-fit/)). Coding agents became daily habits through many small instant rewards (tab completion) and background agents you check back on ([Claude Code on the web](https://claude.com/blog/claude-code-on-the-web), [Cursor](https://cursor.com/blog/series-d)). Granola spread by improving the user's own notes rather than replacing them ([Granola](https://www.granola.ai/blog/series-c)).

The rule for CouncilGPT: **anchor Lisa to moments lawyers already have** (cause list at night, the morning check, leaving court, the commute, the evening timesheet) instead of inventing new ones. Lawyers will not adopt a ritual; they will adopt something that removes one.

### 6.1 The loops

| Loop | Trigger (external, then internal) | Action (smallest possible) | Reward (real, varies by day) | Investment (makes the next loop better) |
|---|---|---|---|---|
| Morning check | Push or WhatsApp at the chosen time; later the internal itch "what's on today?" | Open the brief (one tap) or listen to it | Overnight work done, new filings already read, conflicts caught; different every day because the docket is | Accept or reject proposals; Lisa's memory learns what matters to this lawyer |
| Cause list / docket | Cause list published (IN) or NEF arrives (US) | Glance at the mapped list or the summary | No missed listing, the last order already summarised | Confirm next dates; add CNR or case numbers to more matters |
| After court | Leaving the courtroom (court mode "I'm out" button or a calendar end time) | 30-second voice note | Next date, tasks for juniors and a client update draft appear in a minute | Approve; juniors' tasks build the firm's record |
| Commute | In the car or the cab | Call Lisa or open voice | Answers about any matter, "call me back when ready" | Objectives started by voice become plans |
| Meetings | Calendar event with a matter | Start notes | Notes, tasks, follow-up email and time entry with no typing | Saved notes enrich the matter graph |
| Evening wrap | Evening brief | Approve time entries; pick night work | Hours captured that would have been lost; tomorrow prepared | Time history improves future narratives; night-shift choices teach Lisa what to propose |
| Drafting | Opening a document in Word | Review or redline in the pane | Playbook issues and the lawyer's own preferences applied | Every edit refines user memory |
| Weekly | Friday summary | Read | Honest tally of time saved and captured | Adjust notification and brief settings |

### 6.2 Concrete features that make the loops work

- One-tap everything: approve from the push (opens the approval screen with Face ID or passcode, never approves inside a notification), reply by voice, "remind me after court".
- Speed: Today and the brief render from data without a model call (already the design of `brief.ts`); navigation under 100 ms; quick facts in voice from cache.
- Visible progress: "Lisa is reading 214 pages", "done overnight: 3 tasks". Background work makes coming back rewarding.
- Personal memory (G6) and playbooks are the switching cost that comes from value, not lock-in: export is always available.
- Trust as the reward: every line links to its source, every quote is verified. For lawyers, the most powerful reward is certainty, not novelty.

### 6.3 Ethics guardrails (no dark patterns)

1. **No streaks, badges, points or guilt messages.** Duolingo-style streaks raise retention ([Duolingo](https://blog.duolingo.com/how-duolingo-streak-builds-habit/)) but they turn into loss-aversion; lawyers already have high rates of anxiety and burnout [ALM and ABA/Hazelden figures unverified this session]. Rewards are real outcomes only.
2. **Quiet hours on by default** (G9), easy to change, honoured by every channel. Urgent overrides are narrow and explainable. In the spirit of right-to-disconnect laws (Australia, 2024 and 2025) [unverified this session].
3. **No manipulative design** per the FTC dark patterns report: no fake urgency, no hard-to-cancel, no buried settings, no tricking users into sharing data ([FTC 2022](https://www.ftc.gov/news-events/news/press-releases/2022/09/ftc-report-shows-rise-sophisticated-dark-patterns-designed-trick-trap-consumers)). Turning off any channel is one tap; disconnecting a mailbox revokes the token (already built).
4. **Privilege and confidentiality first.** WhatsApp, SMS and push carry minimum content (matter codes, counts, dates) with a firm setting for names; full content only behind sign-in. Voice and audio are not stored (current rule for phone and intake). ABA Opinion 512 on confidentiality and informed consent; Rule 1.6. India: DPDP Act and Rules 2025 (consent, notice, 72-hour breach report; core duties from about May 2027) ([Hogan Lovells](https://www.hoganlovells.com/en/publications/indias-digital-personal-data-protection-act-2023-brought-into-force-)).
5. **Supervision, not autonomy.** Everything external stays an approval (class 3), proposals stay proposals, and the lawyer sees what Lisa did (ABA Model Rules 5.1 and 5.3 as applied to AI in Opinion 512).
6. **Honest billing.** Time capture drafts only what the lawyer did; Lisa's own work is labelled; never suggest padding; no billing for learning the tool (Opinion 512, Rule 1.5).
7. **Recording consent.** Meeting notes ask for consent and record that it was given; all-party consent states and Indian norms respected; no hidden bots.
8. **Bar rules on solicitation (India).** No client marketplace, no routing prospective clients to lawyers, no advertising inside the client portal (BCI Rule 36, P.N. Vignesh) ([Bar & Bench](https://www.barandbench.com/columns/lawyers-not-vendors-why-rule-36-still-matters-in-a-digital-india)).
9. **Measure value, not engagement.** Track hours captured, deadlines caught, time to triage, proposals approved; never optimise for minutes in the app or notification opens.
10. **Model and channel policy follow the client.** Client AI policy and residency already block voice and models per matter; the same rules apply to WhatsApp, push content and translation providers.

---

## 7. Roadmap

Effort is in engineer-weeks (ew) for one senior engineer working with Claude Code; parallel work shortens calendar time. Every item ships behind a firm switch, off by default, consistent with LAWYER-WORKFLOW-PLAN.md guardrails, and keeps the existing test suites green.

### Now (next 6 weeks): make the day start and end with Lisa

| Item | Gaps | Effort | Notes |
|---|---|---|---|
| PWA install, web push, phone-first Today/Approvals/Court, share-to-Lisa capture | G1 | 3 to 4 ew | Unlocks every trigger |
| Notification policy, quiet hours, digest router | G9 | 1 ew | Build with G1 |
| WhatsApp channel v1 (India): brief, reminders, cause list delivery, voice notes in to hearing capture, links for approvals | G2 | 3 to 4 ew | Meta policy framing; content minimisation; BSP choice |
| Cause list watch and CNR status v1: one licensed provider plus Delhi HC PDFs; orders into matters | G3 | 4 to 6 ew | Legal review of provider terms first |
| Lisa memory of the lawyer | G6 | 1 to 2 ew | Investment loop |
| Court-day mode with offline bundle | G16 | 2 ew | |
| Voice languages plus spoken brief | G12 | 1 to 2 ew | |
| Owner actions | | | Turn all switches on for demo firms (memory note), confirm workflow with pilot advocates, pick a cause list provider |

### Next (weeks 7 to 16): capture the work and catch the dates

| Item | Gaps | Effort | Notes |
|---|---|---|---|
| Automatic time capture, review on Today and PWA, LEDES/CSV export, India appearance log | G4, G28 | 4 to 5 ew | Biggest money proof point |
| US docket tracking: NEF parsing, CourtListener alerts, rules engine licence | G5 | 5 to 8 ew | Start licence talks now |
| Meeting notes without a bot, pre-meeting brief | G7 | 3 to 4 ew | Consent flow |
| Night shift and proactive suggestions | G8 | 3 ew | Uses budgets |
| Conflicts check | G10 | 3 ew | Needs G11 transliteration for Indian names |
| Translation and transliteration | G11 | 3 ew | Self-hosted IndicTrans2 option |
| Firm-wide search and command palette actions | G19, G24 | 3 ew | |
| E-signature | G14 | 1 to 2 ew | Reuse old connector |
| Limitation and court-fee calculators, weekly summary | G30, G31 | 2 ew | |

### Later (months 4 to 9): widen the firm and the client

| Item | Gaps | Effort | Notes |
|---|---|---|---|
| Client portal and approved client updates | G13 | 6 to 8 ew | Rule 36 review for India |
| Browser portal recipes, watch mode, filing assistant, India browser | G20 | 4 to 6 ew | |
| Citator and research depth (partnership) | G15 | 4 to 8 ew plus licence | |
| Word add-in depth and Indian pleading formats | G17 | 3 ew | |
| Collaboration: comments and mentions | G18 | 2 to 3 ew | |
| Immigration pack | G21 | 4 ew | US vertical launch |
| Templates, clause bank, playbook depth | G22, G23 | 4 to 5 ew | |
| Matter budgets, intake front door | G25, G26 | 4 ew | |
| DMS connectors, SSO/SCIM, Gmail sidebar | G27, G29, G32 | 10+ ew | Needed above about 50 lawyers |

### How we will know it worked

- Daily active lawyers / seats above 70% by the end of "Next"; morning brief opened on 4 of 5 working days.
- Median time from cause list publication (or NEF) to the lawyer seeing a mapped, summarised item: under 15 minutes.
- Zero missed listings or deadlines among tracked matters in the pilot.
- Captured and approved time per lawyer per day compared with the firm's prior average (target: +30 minutes, honest entries only).
- Proposals approved without edit above 70% (memory working).
- Superhuman-style survey: share of lawyers "very disappointed" without Lisa, target 40% or more.
- Cost per lawyer per day under the existing target (USD 0.50 for triage and brief, plus channel costs).

## Backlog (added 2026-10-19, India pilot)

- Move India-site model processing (transcription, live voice, reasoning) to India-region endpoints (Vertex asia-south1; Anthropic/Bedrock India where available). The pilot uses the existing global/US endpoints.
- Retention controls for recorded conversations and client calls (the pilot keeps all audio and transcripts).
- District court cause lists and case status (eCourts): captcha, no public API; browser-assisted flow.
- Telugu and Hindi UI labels (pilot UI is English; content works in any language).
