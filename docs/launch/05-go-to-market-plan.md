# CouncilGPT go-to-market and sales plan (US and India)

Status: draft for the founder, 2026-10-15. Branch `v5-matter-os`.
Inputs: `PRODUCT.md`, `docs/V5.md`, `docs/v5/story.md`, `docs/v5/competitive-research.md`, `docs/v5/BILLING.md`, `docs/v5/DEMO.md`, `docs/v5/LAWYER-WORKFLOW-PLAN.md`, `docs/v5/PHONE-LINE.md`, `docs/india/LISA_India_Replication_Plan.xlsx`, plus web research done on 2026-10-15 (sources inline).

How to read the evidence labels:
- **[V]** verified from a primary source or reputable trade press.
- **[EST]** third-party estimate. Many legal AI "pricing" pages are written by competitors (Vaquill, Spellbook, Haqq, Bind), so treat them as directional.
- **[UNVERIFIED]** single weak source, conflicting sources, or not found. Do not put these numbers in customer-facing material.
- **[Inference]** our judgement, not a reported fact.

Ground rules this plan follows:
- No customer logos, testimonials, case studies or measured customer results exist. None are invented here. Every proof point in this plan is either the product itself, the synthetic demo firm (Ashford Keane LLP, built from public SEC filings), our published benchmarks (CUAD, Meridian) or third-party data with a source.
- Benchmarks we can cite publicly, because we ran them and can rerun them (`docs/V5.md` section 4): CUAD F1 0.936 on 40 contracts, 98.4% of quotes verified verbatim, 74 of 74 quotations verified on the Meridian data room. Always present them as "our evaluation on public data", never as customer results.

---

## 1. Where we stand (honest starting point)

What a buyer can see working today:
- Matter workspace: objective, typed plan approved before it runs, review grid, issue register, judgment cards with two readings, "what changed" re-review, consent matrix, memo and review pack, Word/PDF/PowerPoint/Excel export.
- Verified quotes: every quote resolves to an exact span in the source or is excluded from work product.
- Approvals with named approver and payload hash; hash-chained audit trail exportable per matter; ethical walls; client AI policy and residency recorded per matter and enforced.
- Intake from a recorded call or dropped files; Lisa voice (English, Hindi, Telugu); US phone line (+1 435 266 6669) with PIN lock; per-matter browser agent (US, firm switch off by default); Word and Outlook add-ins; email triage, calendar, daily brief and closure workflow behind per-firm flags (off by default); MCP connector for Claude and ChatGPT.
- US and India sites from one code base (`COUNTRY_CODE`), India data region fixed, Indian law rule on every model call, A4 exports.
- Super admin onboarding, seats, monthly AI budget per firm, Stripe and manual (UPI/wire) billing.

Gaps that will come up in sales and must be on the 90-day plan (section 8):
- **No SOC 2 report yet.** v4 had a Type 1 effort on a branch only (`docs/V4.md`). Security reviews at 50+ lawyer firms will ask for it.
- **SSO**: Entra configuration still needs the owner's sign-in (`LAWYER-WORKFLOW-PLAN.md`); no SAML/SCIM.
- **DMS connectors** (iManage, NetDocuments, SharePoint) are "Planned".
- **India case law** depends on the Indian Kanoon API key, not yet provided. Without it Lisa attaches no Indian authority (by design). This must be fixed before any India launch demo of research.
- **Legal research depth** is not Westlaw or Lexis and should not be sold as such.
- **Model cost**: the India pilot runs Opus 5.5 for every role. That will not hold at the India price points below (section 6.4).

---

## 2. Ideal customer profiles

### 2.1 United States

**ICP-US-1 (primary): transactional and commercial boutiques, 10 to 75 lawyers.**
- Work: M&A, financing, commercial contracts, real estate, employment agreements. Data rooms, diligence, disclosure schedules, consent matrices.
- Why us: the Sarah story (`docs/v5/story.md`) is exactly this buyer. Big-firm deals, small bench. The review grid, consent matrix, verified quotes and "what changed" are differentiated on exactly this work.
- Why now: Harvey's reported floor is around $360K a year (20 to 25 seats at about $1,200) **[EST]**, so these firms are priced out; most use ChatGPT or Copilot without matter structure. ILTA 2026: firms under 50 lawyers use Copilot 59%, Claude 42%, CoCounsel 40%, Harvey 22% [V] ([LawNext](https://www.lawnext.com/2026/09/which-ai-product-is-most-popular-among-law-firms-findings-of-iltas-tech-survey-may-surprise-you.html)).
- Signer: managing partner, with the firm administrator or COO. **[Inference]**
- Trigger events: a deal with a large data room; an associate leaving; a client asking about AI in outside counsel guidelines.

**ICP-US-2 (primary, beachhead via pilot): immigration firms, 5 to 50 lawyers.**
- Work: H-1B, O-1, EB-1/EB-2 NIW, PERM, family petitions, RFE responses, high intake volume, heavy email and calendar load, multilingual clients.
- Why us: the pilot firm is immigration heavy; intake from calls, email triage, deadlines, daily brief, voice and phone line, and multilingual voice map well to the work. AI-native competitors that take clients (Alma, Casium, Boundless) give the pitch an urgency: "compete with AI-native immigration firms without becoming one" **[Inference]**.
- Competition: Docketwise ($80 to $140 per user per month, IQ AI on Pro) [V] ([Docketwise](https://www.docketwise.com/pricing)), Visalaw.ai Gen co-developed with AILA (launched at $220 per user per month) [V] ([AILA PDF](https://www.aila.org/aila-files/9436D1DD-D8AB-4C6B-AC6F-9B92C62FE0FD/24011600.pdf)). We position as the matter layer on top of their forms tool, not a replacement for form filling.
- Gap to close: immigration-specific playbooks (RFE response pack, evidence index for O-1/EB-1 criteria, policy-change monitoring). These are content, not new engine work.
- Signer: founding or managing attorney.

**ICP-US-3 (secondary): litigation boutiques, 10 to 100 lawyers** (commercial, employment defense, insurance defense).
- Why: chronology and issue registers, document review, hearing prep, verified citations against the sanctions wave (section 9).
- Caution: plaintiff PI is crowded and well funded (EvenUp $2B+, Eve $1B, Supio, Filevine) [V]. Do not target plaintiff PI in the first 90 days.

**ICP-US-4 (opportunistic): 100 to 300 lawyer regional firms.**
- Longer cycle (we estimate 4 to 9 months **[Inference]**), needs SOC 2, SSO, DMS. Take inbound only; do not prospect until those exist.

**Solo and very small firms (1 to 9 lawyers):** serve through self-serve trial only (section 7). They are numerous and price sensitive, and Clio, MyCase, Paxton and CoCounsel self-serve already sell to them. Only 8% of solos and 4% of small firms have adopted AI widely [V] ([Clio](https://www.clio.com/blog/solo-small-law-firms-highlights-2025-legal-trends-2025)). Good for volume and word of mouth, not for founder time.

### 2.2 India

**ICP-IN-1 (primary): litigation-heavy firms and senior chambers, 5 to 60 lawyers, in Delhi NCR, Mumbai, Bengaluru, Hyderabad.**
- Work: High Court writ petitions, commercial suits, arbitration, IBC/NCLT, criminal (BNS/BNSS), daily cause lists, hearing prep, client WhatsApp and email volume.
- Why us: the lawyer workflow brief was written for "India litigation first" (`LAWYER-WORKFLOW-PLAN.md`): daily brief, hearing capture, email triage, closure, voice in Hindi and Telugu, A4 exports, Indian law rule.
- Why now: the Supreme Court in Pooja Ramesh Singh v J&K Bank (2 Jul 2026) declared "zero tolerance" for fake AI citations and called citing unverified AI material misconduct [V] ([Bar & Bench](https://www.barandbench.com/news/litigation/supreme-court-declares-zero-tolerance-to-citing-fake-ai-generated-judgments-asks-bci-to-frame-norms), [LiveLaw](https://livelaw.in/top-stories/use-of-ai-generated-fake-judgments-supreme-court-urges-bci-to-form-expert-panel-to-examine-issue-533023)). Verified quotes are the answer to that judgment.
- Signer: managing partner or senior advocate personally; very often one person. **[Inference; no survey found]**

**ICP-IN-2 (primary): mid-size corporate and transactional firms, 20 to 300 lawyers** (tier 2 below CAM, SAM, AZB, Khaitan, Trilegal).
- Why: the tier 1 firms are taken: SAM and AZB on Harvey, CAM, Chandhiok & Mahajan and Veritas on Legora, Trilegal and S&R on Lucio, Khaitan built its own KAI [V] (sources in section 4). Tier 2 firms watch tier 1 and want the same capability at Indian prices.
- Why us: diligence grid, consent matrix, verified quotes, India data region, DPDP readiness.
- Signer: managing partner, with a knowledge or IT head at 100+ lawyers.

**Not a target in 90 days:** individual advocates at the district court level (price point too low for frontier model costs), in-house legal teams (SpotDraft and others own CLM there).

---

## 3. Positioning

**Category:** a matter OS for law firms. Not a chat window, not a research database, not a workflow builder.

**One-line pitch (both markets):** "Lisa does the work. The lawyer makes the call."

**US version:** "CouncilGPT gives a 40-lawyer firm the bench of a 400-lawyer firm: Lisa reads every document in the matter, proves every quote against its source, and stops for a named lawyer before anything consequential happens."

**India version:** "CouncilGPT gives your chambers a junior who never cites a judgment it cannot show you: Lisa prepares the matter, keeps your hearings and mail in order, and every quote is checked against the source before it reaches you. Your data stays in India."

**Three proof pillars (in this order):**
1. **Verified, not just cited.** Quotes are machine-checked against an exact span in the source; anything unproven is excluded. Answers the number one concern in every survey (accuracy, 75% in the ABA survey [V], [LawNext](https://lawnext.com/2025/03/aba-tech-survey-finds-growing-adoption-of-ai-in-legal-practice-with-efficiency-gains-as-primary-driver.html)) and the sanctions wave.
2. **The lawyer keeps control.** Plan approval before work starts, judgment calls with both readings, approval gate with payload hash, audit trail nobody can edit. Maps directly to ABA Formal Opinion 512 supervision and verification duties [V] ([ABA](https://www.americanbar.org/news/abanews/aba-news-archives/2024/07/aba-issues-guidance-lawyers-use-ai-tools/)).
3. **It lives in the matter and the day.** Matters, documents, issues, deadlines, email, calendar, voice, phone, Word, Outlook. Lisa keeps the matter current when new documents arrive.

**What we do not claim:** best legal research database; autonomous lawyering; "no hallucinations ever" (we claim unverified quotes are excluded and flagged, which is true and testable); any customer results.

**Important competitive warning (from `competitive-research.md`):** Harvey II, Legora aOS and next-generation CoCounsel Legal (rebuilt on the Claude Agent SDK with Workspaces) all now claim matter spaces and plan preview [V] ([LawNext](https://www.lawnext.com/2026/06/thomson-reuters-opens-early-access-to-the-next-generation-of-cocounsel-legal-saying-beta-users-fing-loved-the-product.html)). "We have a matter and a plan" is not a differentiator. We win on depth of verification, consequence-aware approvals, the lawyer's whole day (email, calendar, voice, phone), price, and India.

---

## 4. Competitive landscape

Prices are per user (seat) unless stated. USD to INR at about 88 for rough comparison **[UNVERIFIED rate; check on the day]**.

### 4.1 United States

| Competitor | Segment and motion | Price (reported) | Where we win | Where we lose |
|---|---|---|---|---|
| **Harvey** | BigLaw, in-house, moving to mid-size; top-down enterprise, no trial; $550M at $15.5B (Sep 2026) [V] ([Harvey](https://www.harvey.ai/blog/harvey-raises-dollar550m-at-a-dollar155b-valuation-to-help-legal-teams-own-their-intelligence)) | Not public. About $1,200/mo, 20 to 25 seat minimum, 12-month term [EST] ([Vaquill](https://www.vaquill.ai/blog/harvey-ai-price-increase-per-seat)); smaller-firm tier near $399 rumored [UNVERIFIED] | Price and minimums; span-level verification; phone, voice and email in the matter; self-serve trial; 10-seat firms | Brand, Lexis content alliance [V] ([LexisNexis](https://www.lexisnexis.com/community/pressroom/b/news/posts/lexisnexis-and-harvey-announce-strategic-alliance-to-integrate-trusted-high-quality-ai-technology-and-legal-content-and-develop-advanced-workflows)), DMS integrations, SOC 2, scale of Vault (10k files) |
| **Legora** | BigLaw and international, US expansion; sales-led; $550M Series D at $5.55B (Mar 2026) [V] ([TechCrunch](https://techcrunch.com/2026/03/10/legora-reaches-5-55-billion-valuation-as-ai-legaltech-boom-endures/)) | Launched about $250/mo, 10-seat minimum, now 5-seat and 6-month deals; enterprise $5K to $8K/yr [EST] ([Sacra](https://sacra.com/research/100m-year-harvey-for-the-rest-of-the-world/)) | Verification depth, consequence display, lawyer's day features, India site with Indian law rule | Tabular review maturity, Monitors, Portal, ISO 42001, sales team size, Manupatra deal in India |
| **CoCounsel Legal** (Thomson Reuters) | All segments; bundled with Westlaw; self-serve up to 10 attorneys | About $784/mo (1 yr), $637 (3 yr) [EST] ([Spellbook](https://spellbook.com/learn/cocounsel-pricing)); Westlaw Advantage with CoCounsel Essentials about $639/mo solo [EST] | Price; not tied to a research contract; email, calendar, voice, phone; India | Westlaw and Practical Law content; installed base; free to 120,000+ law students [V] ([TR](https://www.thomsonreuters.com/en/press-releases/2026/january/thomson-reuters-brings-agentic-ai-to-over-200-law-schools)); Workspaces now similar to our matter model |
| **Lexis+ with Protege** | All segments; bundled research | Bundles $128 to $494/mo, AI layer $125 to $275 on top [EST] ([Vaquill](https://www.vaquill.ai/blog/lexis-plus-ai-pricing)) | Matter execution and work product beyond research; verification of quotes from the firm's own documents | Shepard's, content, research depth |
| **Clio** (Manage AI / Duo, Clio Work, Vincent) | Solo to mid-size; PLG plus cross-sell; $5B valuation, vLex acquired [V] ([Clio](https://www.clio.com/about/press/clio-completes-landmark-1b-vlex-acquisition-series-g-5b-valuation/)) | EasyStart from $49; Clio Work about $199 [UNVERIFIED]; higher tiers quote-only in 2026 [EST] | Deeper matter execution, verification, approvals, data room diligence | Distribution (hundreds of thousands of users), billing and trust accounting, bar association reach, ClioCon. **Partner, do not fight** (section 7.4) |
| **Spellbook** | Transactional drafting in Word; PLG trial and heavy SEO | Not published; about $89 to $99 entry [UNVERIFIED]; 7-day trial [V] ([Spellbook](https://www.spellbook.com/pricing)) | Whole matter, diligence, litigation, India | Word-native redlining polish; SEO machine |
| **Paxton** | Solo and small; pure PLG | $499/mo or $2,999/yr, 7-day trial [V] ([Paxton](https://www.paxton.ai/pricing)) | Matter workspace, approvals, team features, India | Simple research-and-draft for a solo |
| **Eve, EvenUp, Supio, Filevine** | Plaintiff PI and litigation ops; well funded | Not public (Filevine includes metered AI per seat) [EST] | Not competing in 90 days | Domain depth in PI demands and medical records |
| **MyCase / 8am, Smokeball** | Small-firm practice management with AI add-ons | MyCase $50 to $130/mo after Q2 2026 increase [EST] ([PricingSaaS](https://pricingsaas.com/companies/mycase/diffs/2026Q2)); Smokeball Archie price not found | Real matter execution vs AI add-on | Owns billing, trust accounting and daily habit. Partner targets |
| **Hebbia** | Finance-first, some BigLaw diligence | Not public | Lawyer-specific controls, price | Large-scale matrix analysis |
| **Docketwise, Visalaw.ai Gen** (immigration) | Immigration firms | Docketwise $80 to $140; Gen launched at $220 [V] | Matter OS, email triage, voice and phone, verification | Forms, USCIS e-filing, AILA co-branding (Gen) |
| **ChatGPT / Copilot / Claude** (generic) | Everyone; 52% of lawyers use ChatGPT [V] (ABA via LawNext above) | $20 to $60 | Matter boundary, walls, approvals, audit, verified quotes, client AI policy: the governance a firm cannot get from a chat window | Price, familiarity. This is the real competitor for 10 to 50 lawyer firms |

### 4.2 India

| Competitor | Segment and motion | Price (reported) | Where we win | Where we lose |
|---|---|---|---|---|
| **Harvey** (Bengaluru office announced Jul 2025) | Tier 1 firms (SAM, AZB) [V] ([Bar & Bench](https://www.barandbench.com/news/corporate/harvey-ai-announces-opening-of-bengaluru-office)); SCC Online content partnership (Jan 2026) [V] ([Harvey](https://www.harvey.ai/blog/harvey-partners-with-scc-online)) | Not public | Price, India data region, Indian law rule, Hindi and Telugu voice, litigation day features | Tier 1 brand, SCC content |
| **Legora** | CAM (380-lawyer pilot of 3 platforms), Chandhiok & Mahajan, Veritas [V] ([CAM](https://www.cyrilshroff.com/wp-content/uploads/2025/07/CAM-Announcement-Legora.pdf)); exclusive Manupatra data deal [V] ([Artificial Lawyer](https://www.artificiallawyer.com/2026/01/20/legora-partners-with-indian-legal-data-company-manupatra/)) | Not public | Same as above | Manupatra content, tier 1 references |
| **Lucio** | Firms and in-house; sales-led; $5M seed [V] ([Business Wire](https://www.businesswire.com/news/home/20251006027921/en/Lucio-Raises-%245M-to-Build-AI-Native-Workspace-for-Lawyers)) | Not public | Matter execution, approvals, voice and phone, audit | Trilegal and S&R references, local team, "cost advantage of Indian tools" narrative |
| **SCC Online (EBC)** | Research incumbent with AI add-on | AI Pro add-on about INR 48,500/user/yr + 18% GST [UNVERIFIED, competitor page] ([Vaquill](https://vaquill.ai/alternative/scc-online)) | Work product and matter management, not research | Every litigator already pays for it |
| **Manupatra** | Research incumbent with AI search | Official plans INR 14,250 to 55,460/yr + taxes [V] ([Manupatra](https://www.manupatra.ai/subscription-plans/premium-plan.pdf)) | Same | Same; plus Legora partnership |
| **Jhana** | Research and drafting, freemium; $1.6M seed [V] ([Entrackr](https://entrackr.com/2024/09/ai-paralegal-startup-jhana-raises-1-6-mn-in-seed-round)) | About INR 3,300/mo basic [UNVERIFIED] | Matter execution, firm governance | Price, 10,000+ users claimed |
| **CaseMine (AMIE)** | Research | About INR 3,999/mo [UNVERIFIED] | Same | Price, research corpus |
| **LegitQuest** | Research, sales-led | Personal about INR 40,000/yr, enterprise from INR 5 lakh/yr [UNVERIFIED] | Same | Research |
| **SpotDraft** | In-house CLM; $54M Series B [V] | Quote-only; $500 to $1,200/user/yr [UNVERIFIED] | Not competing (law firms vs in-house) | n/a |
| **Provakil** | Practice management, cause list tracking | Not public | AI matter execution | Cause list tracking across Indian courts (we should integrate or match) |
| **Adalat AI** | Nonprofit court transcription, in Kerala courts and 9 states [V] ([YourStory](https://yourstory.com/socialstory/2026/01/adalat-ai-india-overburdened-justice-system-technology)) | Free to courts | Not competing | Possible partner for hearing transcripts |
| **Lawrbit** | Compliance management | n/a | Not competing | n/a |
| **NyayGPT** | Not found under that name **[UNVERIFIED: no results]** | n/a | n/a | n/a |
| **Khaitan KAI (in-house build)** | Tier 1 build-your-own [V] | n/a | Mid-size firms cannot build | n/a |

**[Inference] summary:** in India, the research databases (SCC Online, Manupatra) have chosen sides (Harvey and Legora). Do not compete on research. Position as the layer that does the matter work on top of whatever research subscription the firm already has, and integrate Indian Kanoon for verified authority.

---

## 5. Buyer, procurement and rules

### 5.1 Who signs

| Firm size | US | India |
|---|---|---|
| 1 to 9 | Owner, card or self-serve | Senior advocate or owner, UPI or bank transfer |
| 10 to 50 | Managing partner, firm administrator | Managing partner (often alone) |
| 50 to 150 | Managing partner plus COO or IT director; practice group leaders influence | Managing partner plus a committee of partners; IT head for security |
| 150 to 300 | CIO or IT director, KM or innovation lead, management committee | Managing partner, knowledge management head, IT, structured multi-vendor pilot (CAM piloted 3 platforms with 380 lawyers [V]) |

Sources: vendor commentary only for the US committee view ([SaaSHero](https://www.saashero.net/strategy/legal-tech-sales-marketing-alignment/)); the table is **[Inference]** beyond that. No survey of signers was found for either country.

### 5.2 Procurement and security review (what to have ready)

US 50+ lawyer firms expect: the SOC 2 Type II report itself (not a badge), ISO 27001 or 42001 if available, written no-training commitment, zero-data-retention terms with every model provider, a subprocessor list, data residency, privilege and subpoena handling, a security questionnaire (often SIG Lite or the firm's own) **[SIG Lite use UNVERIFIED]** ([DraftWise](https://www.draftwise.com/blog/what-to-ask-before-deploying-legal-ai-a-security-guide-for-law-firms), vendor source). GenAI is now the second biggest security challenge for firms in the ILTA 2026 survey [V].

India: DPDP Rules notified 14 Nov 2025, most obligations phase in by about May 2027 (sources disagree on the exact day) [V] ([AZB](https://www.azbpartners.com/bank/indias-digital-personal-data-protection-act-phased-rollout-and-key-compliance-milestones/)). Cross-border transfer is a negative-list model, so data localisation is not a general legal requirement [V] ([Mondaq](https://www.mondaq.com/india/data-protection/1764976/from-localisation-debates-to-a-negative-list-making-cross-border-data-transfers-work-under-indias-dpdp-act)), but firms and their clients still ask for "data stays in India" as a confidentiality comfort (Trilegal's own pitch for Lucio was that data never leaves its cloud [V]). Our India site with India region fixed is a sales asset, but say "your data is stored and processed in India" only after confirming every subprocessor path (Gemini transcription runs on Google's `global` endpoint, not asia-south1, per the pilot notes). **Fix or disclose this before claiming India-only processing.**

Sales cycle: under 30 days for solos and small firms, 60 to 180 days or longer for larger firms ([SaaSHero](https://www.saashero.net/strategy/legal-tech-sales-marketing-alignment/), [DevCommX](https://www.devcommx.com/fractional-revops/st-paul/legaltech), both vendor sources) **[EST]**.

### 5.3 AI ethics rules (product and messaging must map to these)

US:
- **ABA Formal Opinion 512** (29 Jul 2024): competence, confidentiality (informed consent before self-learning tools; boilerplate not enough), communication, candor, supervision, fees (bill actual time, not time saved) [V] ([ABA](https://www.americanbar.org/news/abanews/aba-news-archives/2024/07/aba-issues-guidance-lawyers-use-ai-tools/)).
- **Florida Advisory Opinion 24-1** (Jan 2024), **California practical guidance** (Nov 2023), **Texas Opinion 705** (Feb 2025), **New Jersey** preliminary guidelines (Jan 2024), **Pennsylvania** Joint Formal Opinion 2024-200 [V] ([LawNext](https://www.lawnext.com/2024/01/florida-bar-ethics-opinion-oks-lawyers-use-of-generative-ai-but-with-cautions.html), [NJ Courts](https://www.njcourts.gov/sites/default/files/notices/2024/01/n240125a.pdf), [PA opinion](https://lawnext.com/wp-content/uploads/2024/06/Joint-Formal-Opinion-2024-200.pdf)). New York specifics **[UNVERIFIED]**.
- Court standing orders: 39 federal judges counted by Bloomberg Law **[count may be stale]** ([Bloomberg Law](https://news.bloomberglaw.com/daily-tax-report-state/which-federal-courts-have-ai-judicial-standing-orders)).
- Sanctions: Charlotin database lists 2,190 decisions worldwide, 1,492 in the US, as of 15 Oct 2026 [V] ([Charlotin](https://www.damiencharlotin.com/hallucinations/)); at least $145,000 in US sanctions in Q1 2026 [EST] ([ComplexDiscovery](https://complexdiscovery.com/the-ai-sanction-wave-145k-in-q1-penalties-signals-courts-have-lost-patience-with-genai-filing-failures)). In Wadsworth v. Walmart the firm itself avoided sanctions because it had verification steps in place [V] ([Bloomberg Law](https://news.bloomberglaw.com/us-law-week/morgan-morgan-lawyers-fined-for-hallucinated-ai-citations)). That is the strongest single argument for verified quotes plus an audit trail.

India:
- Supreme Court, Pooja Ramesh Singh v J&K Bank (2 Jul 2026): zero tolerance, citing unverified AI material is misconduct, BCI asked to frame norms [V].
- Supreme Court draft AI Regulations for Courts (3 Jun 2026) would require lawyers to disclose AI use in pleadings [V] ([SCC Online](https://www.scconline.com/blog/post/2026/06/05/sc-issues-draft-ai-regulations-for-courts/)); final adoption **[UNVERIFIED]**.
- Kerala High Court AI policy for district judiciary (19 Jul 2025) [V] ([LiveLaw](https://www.livelaw.in/amp/articles/responsible-integration-artificial-intelligence-keralas-district-judiciary-300495)); Delhi High Court Greenopolis plea withdrawn over fabricated extracts (Sep 2025) [V] ([LawBeat](https://lawbeat.in/news-updates/delhi-high-court-allows-withdrawal-of-plea-citing-non-existent-judgments-and-ai-generated-content-1532103)).
- BCI has no AI-specific rule yet (as of Jun 2026) [V] ([Bar & Bench](https://www.barandbench.com/amp/story/news/can-lawyers-face-action-for-ai-generated-fake-citations-heres-what-bci-told-parliament)).
- **Product implication:** add an "AI use disclosure" export per filing (what Lisa did, which quotes were verified, who approved) for both countries. This is cheap to build on the existing audit trail and directly answers the SC draft regulation and US standing orders. **[Inference]**

### 5.4 Advertising and referral rules (constrain our marketing)

US:
- Model Rule 7.2(b) bars lawyers giving anything of value for recommending *the lawyer's services*. A software referral program that pays a lawyer for referring *another firm to buy software* is not on its face that, but it raises disclosure and conflicts questions if the lawyer recommends the tool to clients **[Inference, not sourced]**. Safest design: account credits or discounts on the referrer's own subscription, no cash per referral, no routing of clients to lawyers ([NYSBA 1294 summary](https://ezel.ai/ethics-opinions/nysba/1294-solicitation-advertisement-lead-generators), [Colorado 106](https://Www.Cobar.org/Portals/COBAR/repository/ethicsOpinions/FormalEthicsOpinion_106_2011.pdf)).
- Testimonials: a lawyer endorsing a vendor is promoting the vendor, not the lawyer, but state rules vary **[UNVERIFIED by state]**. We have none anyway; when we do, get written consent and avoid any statement about case outcomes.

India:
- BCI Rule 36 bars solicitation and advertising by advocates; a 2008 amendment permits websites with limited particulars only [V] ([itatonline](https://itatonline.org/info/advertisement-by-advocates/)). The Bar Council of Delhi warns against indirect solicitation [V] ([Bar & Bench](https://www.barandbench.com/news/refrain-from-soliciting-work-either-directly-or-indirectly-bar-council-of-delhi-cautions-advocates)).
- What firms do in practice: firm-level press releases announcing a vendor are common (CAM, AZB, SAM, C&M all did) [V].
- **Rules for us in India [Inference]:** (1) no case studies that showcase an advocate's wins, clients or matters; (2) no cash referral fees to advocates; offer subscription credits to the firm instead, and keep even that modest; (3) a firm's own announcement that it has adopted CouncilGPT is acceptable practice, drafted by the firm; (4) any quote from a lawyer speaks about the product, never about the lawyer's practice, and is used only with written consent. Get a one-page opinion from Indian counsel before launching any referral program.

---

## 6. Pricing and packaging

### 6.1 Principles

1. Price per lawyer (seat), annual by default, monthly available at about 20% more.
2. Every plan includes a **pooled monthly AI allowance** per firm (already enforced: the engine stops model work at the firm's monthly AI budget; `docs/V5.md`). Overage is opt-in, never a surprise; a firm admin sets the cap.
3. Non-lawyer staff (paralegals, assistants) at a lower price or free view-only, to drive adoption across the matter team.
4. INR and USD are separate price books (billing already keeps them apart). India prices are shown **plus 18% GST**, the way SCC Online and Manupatra show them. Many chambers are not GST registered and cannot recover the GST, so show the GST-inclusive total too.
5. Position between generic AI ($20 to $60) and research incumbents ($500 to $800), well below Harvey.

### 6.2 United States (USD per lawyer per month)

| Plan | Who | Annual | Monthly | Included | AI allowance (pooled) |
|---|---|---|---|---|---|
| **Solo / Practice** | 1 to 9 lawyers, self-serve | $149 | $179 | Matters, review grid (up to 200 docs per matter), issues, drafts and exports, intake from calls, Word and Outlook add-ins, Lisa voice | $40 of model usage per seat (about 1 matter-scale review a month plus daily drafting) |
| **Firm** | 10 to 300 lawyers | $299 | $359 | Everything in Practice plus email triage, calendar and daily brief, phone line, per-matter browser agent (opt-in), approvals and audit export, ethical walls, firm playbooks, admin and model governance, 10-seat minimum | $100 per seat, pooled across the firm |
| **Firm Plus / Governed** | 100+ lawyers or regulated clients | from $449, quoted | n/a | Firm plus SSO (when shipped), dedicated region, bring-your-own model keys (Bedrock), custom DPA, security review support, priority support | Custom, or BYO keys at cost |
| **Staff seat** | Paralegals, assistants | $49 | $59 | Full matter access, no approval rights | Draws from firm pool |

Overage: model usage above the pool billed at cost plus 20%, only if the admin raises the cap. Phone line minutes count against the same pool (already metered as `model.call`, `docs/v5/PHONE-LINE.md`).

Rationale: Practice at $149 sits under Clio Work's reported $199 [UNVERIFIED] and well under Paxton's $499 [V]; Firm at $299 is under half of CoCounsel Legal's reported $637 to $784 [EST] and about a quarter of Harvey's reported $1,200 [EST]. A 20-lawyer firm on Firm pays about $72K a year, against a reported Harvey floor of about $360K.

### 6.3 India (INR per lawyer per month, plus 18% GST)

| Plan | Who | Annual (ex GST) | Incl. 18% GST | Monthly (ex GST) | AI allowance (pooled) |
|---|---|---|---|---|---|
| **Chambers** | 1 to 9 lawyers | ₹3,999 | ₹4,719 | ₹4,799 | ₹1,500 of model usage per seat |
| **Firm** | 10 to 300 lawyers, 5-seat minimum | ₹7,999 | ₹9,439 | ₹9,599 | ₹3,500 per seat, pooled |
| **Firm Plus** | 100+ lawyers | from ₹11,999, quoted | from ₹14,159 | n/a | Custom |
| **Junior / staff seat** | Juniors, clerks, paralegals | ₹1,499 | ₹1,769 | ₹1,799 | Draws from pool |

Rationale: Chambers at ₹3,999 sits near Jhana and CaseMine [UNVERIFIED] and about the monthly equivalent of SCC Online's AI Pro add-on (about ₹48,500 a year [UNVERIFIED]), while doing matter work they do not. Firm at ₹7,999 (about $91) is cheaper than any foreign tool but makes the 10-seat firm a ₹9.6 lakh a year contract plus GST.

Payment: invoice by email with UPI, NEFT/RTGS or card (manual billing already supports UPI and UTR references). Avoid stored-card recurring in INR until RBI e-mandate rules are confirmed with Stripe or Razorpay (`docs/v5/BILLING.md`). Annual prepay with a 2 month discount is the default ask.

### 6.4 AI cost guardrails (must do before public pricing goes live)

- The India pilot uses Opus 5.5 for every role. At ₹1,500 to ₹3,500 of allowance per seat that will run out quickly for heavy users. **Default to a tiered model mix** (fast model for classification and triage, frontier model for judgment, drafting and the Council), as in the v3 tiering decisions. Keep "frontier for everything" as a Firm Plus option.
- Measure real cost per active lawyer per month during the design partner phase before fixing the allowance numbers above. Every allowance figure above is a **proposal to validate, not a measured number**.
- Voice and phone have their own guards (20 minute session cap, idle end, per-hour phone cost cap). Keep them.
- Target gross margin after model cost: 70%+ on Firm plans. Track it per firm on `/platform` (spend is already metered).

### 6.5 Trial and design partner offers

**Design partner program (first 90 days, both countries, by invitation):**
- Up to 8 US firms and 6 India firms.
- 50% off the first 12 months, price locked for 24 months, unlimited onboarding help, their playbooks and templates loaded by us.
- They give: a named champion, a 30 minute weekly feedback call for 8 weeks, permission to measure anonymised usage, and (US only, optional, later) a reference call. No public testimonial is required, ever. India: no reference or testimonial ask at all beyond a private call between firms.
- Exit any time in the first 60 days with a full refund.

**Self-serve trial (from week 7, section 8):**
- 14 days, no card. Starts in the synthetic demo firm (Ashford Keane LLP) so the lawyer sees a finished matter in the first minute, then lets them open up to 3 real matters.
- Hard AI cap during trial: $25 (US) or ₹1,500 (India) of model usage per trial firm. Phone line and browser agent off in trial; voice on.
- Trial ends with a 20 minute "matter review" call offer, not an auto-charge.

---

## 7. Sales motion and channels

### 7.1 Motion by phase

1. **Weeks 1 to 6: founder-led design partners.** Founder sells personally. Targets come from warm networks, the pilot firm's network (with their permission), AILA chapter relationships, and Indian bar and law school alumni networks. Every demo uses the synthetic demo firm, never a partner's data.
2. **Weeks 7 to 12: open the trial plus demo motion.** Website trial signup, a "book a 20 minute matter demo" path, and content that pulls both. Founder still closes every Firm deal.
3. **After day 90:** hire or contract one US account executive with legal tech experience and one India business development lead (Delhi or Mumbai), only when 5+ paying firms exist in that country.

Founder demo-to-close math to plan against **[Inference, no benchmark]**: 60 qualified conversations, 25 demos, 10 design partners, 6 converting to paid by day 90.

### 7.2 US channels (named, with dates where found)

| Channel | What to do | When |
|---|---|---|
| **ClioCon 2026**, Hynes Convention Center, Boston | Attend (not exhibit); meet Clio App Directory team and small-firm consultants | 26 to 27 Oct 2026 [V] ([Clio community](https://community.clio.com/events/cliocon-2026-142)) |
| **AILA CA Chapters Conference**, San Francisco | Attend; meet immigration firm owners; immigration-specific demo | 5 to 7 Nov 2026 [V] ([AILA](https://www.aila.org/conferences)) |
| **Legal Innovators New York** | Attend if tickets free for vendors are not available, else skip | Nov 2026 [V, date not exact] ([Artificial Lawyer](https://www.artificiallawyer.com/legal-innovators-conferences-us-uk)) |
| **AILA New York Chapter Symposium** | Attend | 7 Dec 2026 [V] |
| **AILA Midwinter**, St. Thomas USVI | Skip unless a design partner attends | 15 Jan 2027 [V] |
| **AILA Topics and H-1B/PERM Topics**, Las Vegas | Small exhibit or sponsor if budget allows; strongest immigration audience in Q1 | 25 to 26 Feb 2027 [V] |
| **Legalweek 2027**, Javits Center, New York | Attend, book meetings in advance; do not exhibit in year one | 1 to 3 Mar 2027 [V] ([Legalweek](https://www.event.law.com/legalweek/venue)) |
| **ABA TECHSHOW 2027**, Chicago | Best small-firm audience; apply for the startup alley or a small booth | 3 to 6 Mar 2027, expo 3 to 5 Mar [V] ([TECHSHOW](https://techshow.com/conference/)) |
| **AILA Annual 2027**, National Harbor MD | Exhibit if immigration traction | 23 to 26 Jun 2027 [V] |
| **AALL 2027**, Philadelphia | Low priority (law librarians, larger firms) | 17 to 20 Jul 2027 [V] ([IALL](https://iall.org/?p=12383)) |
| **ILTACON 2027**, Gaylord Opryland, Nashville | Target for year two, when SOC 2 and SSO exist | 8 to 12 Aug 2027 [V] ([ILTACON](https://www.iltacon.org/)) |
| **State bar member benefits** | Apply to 2 to 3 mid-size bars as a member discount (Florida Bar lists 60+ discounted products [V] ([Florida Bar](https://www.floridabar.org/MemberBenefits)); Dallas Bar vendor program from $2,500/yr [V] ([Dallas Bar form](https://form.jotform.com/252025941770051))). Texas, Georgia and NYSBA processes **[UNVERIFIED]** | Applications in weeks 4 to 8; live in Q1 2027 |
| **CLE webinars** | "AI ethics after Opinion 512: verification, supervision and billing" co-hosted with a bar section or accredited provider; no product pitch in the accredited portion (some states deny credit to vendor promotions, e.g. Idaho [V] ([Idaho rule](https://www.courtrules.net/idaho/idaho-bar-commission/rule-403))) | One per month from week 6 |
| **AILA** | Member discounts page lists LawPay, RingCentral and others, no AI vendor [V] ([AILA discounts](https://www.aila.org/join/discounts)); Visalaw.ai Gen is the precedent for an AILA AI partnership [V]. Approach chapter chairs for practice-management sessions, not national partnership in year one | Weeks 3 to 12 |
| **Clio App Directory** | Build a Clio integration (matters and contacts sync), apply via developer account, security questionnaire, demo [V] ([Clio developers](https://docs.developers.clio.com/handbook/launch-your-app/)) | Build weeks 5 to 10, apply week 10 |
| **MyCase integrations** | Partner inquiry form, Open API [V] ([MyCase](https://www.mycase.com/integrations/)) | After Clio |
| **Docketwise** | Explore an integration so immigration firms keep forms in Docketwise and matter work in CouncilGPT **[Inference]** | Week 8 outreach |
| **LinkedIn** | Founder posts 3 times a week: product clips from the demo firm, sanction-case explainers, Opinion 512 checklists. No paid ads until trial conversion is measured | From week 1 |
| **Podcasts and influencers** | Legal Talk Network, Lawyerist and practice-growth creators **[not researched; UNVERIFIED]**. Pitch as guest on "verification and supervision of AI" | Weeks 6 to 12 |
| **Law school clinics** | Free accounts for immigration and transactional clinics (CoCounsel gives free access to 120,000+ students [V]); low priority, long-term funnel | Post day 90 |

### 7.3 India channels

| Channel | What to do | When |
|---|---|---|
| **Legal Era India Conclave 2026** (six cities) | Remaining edition: Ahmedabad 9 Oct 2026 has passed; Mumbai 21 Aug, Bengaluru 28 Aug, Hyderabad 11 Sep, New Delhi 18 Sep, Chennai 25 Sep also passed [V per search result; individual dates partly from a single listing] ([Telangana Today](https://telanganatoday.com/legal-era-india-conclave-2026-explores-impact-of-ai-and-technology-on-law)). Plan for the 2027 series and apply to speak | Speaker applications Q1 2027 |
| **Legal Era Indian Legal Awards 2027** | Attend for networking; 2026 edition was 25 Apr in Mumbai [V] ([Raj Bhavan](https://rajbhavan-maharashtra.gov.in/?p=65363)) | About Apr 2027 [Inference] |
| **INBA Constitution Day conference**, New Delhi | Attend | About 25 to 26 Nov 2026 **[UNVERIFIED for 2026]** ([LiveLaw, prior year](https://livelaw.in/inbas-68th-constitution-day-conference-nov-25-new-delhi)) |
| **IBA India Technology Law Symposium**, Bengaluru | Sold out in 2026 (28 Jan); watch for 2027 | Jan 2027 [Inference] ([IBA](https://www.ibanet.org/conference-details/CONF2611)) |
| **SILF (Society of Indian Law Firms)** | Seek a session at a SILF event; its president is publicly cautious on AI, so lead with verification and lawyer control | Ongoing |
| **ET Legal World, Bar & Bench, LexTalk events** | ET Legal World 2026/2027 dates **[not found; UNVERIFIED]**. LexTalk World Bengaluru published an India Legal Tech and AI report [V] ([Tribune](https://www.tribuneindia.com/news/business/bengaluru-hosts-global-legal-leaders-at-13th-lextalk-world-conference-exhibition-apac/)) | Research dates in week 2 |
| **High Court bar associations** (Delhi HC Bar Association, Bombay Bar Association, Telangana and Karnataka HC associations) | Offer free "verifying AI citations after the Supreme Court's July 2026 judgment" sessions in bar libraries. Strictly educational; no solicitation | Weeks 4 to 12 |
| **Law school networks** (NLSIU, NALSAR, NLU Delhi alumni) | Founder network for warm introductions to young partners | From week 1 |
| **LinkedIn India** | Founder posts on SC zero tolerance, DPDP readiness, Hindi and Telugu voice clips from the demo | From week 1 |
| **Indian Kanoon** | Commercial API relationship (needed anyway); explore co-marketing | Week 1 |
| **Adalat AI** | Explore hearing-transcript partnership | Week 6 |

### 7.4 Partnerships stance

- **Clio, MyCase, Smokeball, Docketwise:** integrate and partner. They own billing and trust accounting; we do the matter work. Never pitch "replace your practice management system" in year one.
- **Westlaw and Lexis:** complement. "Keep Westlaw for research; Lisa does the matter work and checks every quote against your documents."
- **Indian Kanoon:** core data partner. SCC Online and Manupatra are aligned with Harvey and Legora; do not depend on them.

---

## 8. 90-day launch plan (week by week)

Week 1 starts Monday 19 Oct 2026. Week 13 ends Sunday 17 Jan 2027.

| Week | Dates | Product and trust | Sales | Marketing and content |
|---|---|---|---|---|
| 1 | 19 to 25 Oct | Get the Indian Kanoon API key in production. Decide model tiering for India price points. Start SOC 2 Type I readiness (pick a compliance automation vendor) | Build the target list: 40 US (transactional boutiques, immigration firms) and 30 India (litigation chambers, tier 2 firms). Founder writes personal notes to the first 15 warm contacts | Trust page v1 (section 12). Record the 3 minute demo video from the demo firm |
| 2 | 26 Oct to 1 Nov | Fix or disclose the transcription path for the India site (global endpoint). Write the subprocessor list | Attend ClioCon (26 to 27 Oct). 5 discovery calls | Landing page copy check with the owner (the landing page is owner-curated; propose, do not change). Publish "How Lisa verifies a quote" explainer |
| 3 | 2 to 8 Nov | AI-use disclosure export (per filing) spec | Attend AILA CA Chapters (5 to 7 Nov). Book 6 demos | First LinkedIn series: "the sanctions wave in numbers" (Charlotin, Q1 2026 sanctions) |
| 4 | 9 to 15 Nov | Immigration playbook pack v1 (RFE response, O-1/EB-1 evidence index) | First 3 design partner agreements signed (target 2 US, 1 India). India bar library session 1 (Delhi or Hyderabad) | Opinion 512 checklist PDF (gated) |
| 5 | 16 to 22 Nov | Onboard design partners: load playbooks and templates, set AI budgets, flags per firm (respect Claude-only firms) | 8 demos. Apply to 2 state bar member benefit programs | India: "after Pooja Ramesh Singh: a verification checklist for advocates" |
| 6 | 23 to 29 Nov | Measure cost per active lawyer per week across partners. Fix the top 5 onboarding issues | 6 design partners total. Attend INBA if confirmed | First CLE webinar (ethics of AI, co-hosted) |
| 7 | 30 Nov to 6 Dec | Self-serve trial on (14 days, demo firm first, AI cap) for US Practice and India Chambers | Trial follow-up playbook live | Pricing page published (after cost data from week 6). Product Hunt style launch is not recommended for this audience |
| 8 | 7 to 13 Dec | SOC 2 Type I policies done, controls in monitoring | Attend AILA NY Symposium (7 Dec). Outreach to Docketwise partnerships | Comparison pages (section 10) |
| 9 | 14 to 20 Dec | Clio integration build (matters, contacts) | 8 design partners (5 US, 3 India) | Year-end piece: "what we learned from N weeks of lawyers using Lisa" using only anonymised aggregate usage that partners agreed to |
| 10 | 21 to 27 Dec | Holiday slowdown in the US; India continues. Bug bash | India focus: 4 demos | Light |
| 11 | 28 Dec to 3 Jan | DPA template final, security questionnaire answers library | Convert first design partners to paid (contract for months 1 to 12 at partner price) | Plan 2027 events: TECHSHOW and AILA Topics applications |
| 12 | 4 to 10 Jan | Apply to Clio App Directory. SOC 2 Type I audit scheduled | Target 6 paying firms (design partner price counts). Second India bar session | Second CLE webinar |
| 13 | 11 to 17 Jan | 90-day review: metrics in section 11 against targets | Hiring decision for US AE and India BD | Publish the AI-use disclosure export as a feature with a short explainer |

Dependencies that can move the plan: Indian Kanoon key (week 1), Entra and SSO (owner sign-in), SOC 2 vendor budget, model tiering decision.

---

## 9. Content and SEO plan

**Principles:** every asset uses the real product with the synthetic demo firm; no fabricated outcomes; plain lawyer language; no em dashes.

**Pillar pages (evergreen, SEO):**
1. "How to verify AI citations and quotes" (US) and "Verifying AI-generated citations after the Supreme Court's 2026 zero-tolerance judgment" (India).
2. "ABA Formal Opinion 512: a practical checklist for firms" with state-by-state links (California, Florida 24-1, Texas 705, New Jersey, Pennsylvania).
3. "AI for immigration lawyers: RFE responses, evidence indexes and intake."
4. "AI due diligence for small M&A teams: review grids and consent matrices."
5. "Legal AI for Indian law firms: DPDP, data in India, and Indian Kanoon citations."
6. "AI for advocates: hearing prep, cause lists and daily briefs" (India).

**Comparison pages (high intent):** "Harvey alternative for mid-size firms", "CoCounsel vs CouncilGPT", "Legora alternatives", "Lucio vs CouncilGPT" (India). Keep them factual, cite sources, date them, and never state a competitor price as fact unless it is published.

**Keyword clusters to target [Inference, not measured with a keyword tool]:** "AI legal assistant for small law firms", "AI for immigration lawyers", "RFE response AI", "change of control clause review", "legal AI hallucination", "AI citation checker", "legal AI India", "AI for advocates India", "DPDP law firm compliance". Validate volumes with a keyword tool in week 2.

**Free tools (lead magnets):**
- Quote checker: paste a quote and upload a document, see whether it appears verbatim (runs the same span check). Strong for both countries.
- AI policy generator for firms based on Opinion 512 (US) and the SC judgment (India).

**Cadence:** 1 pillar or comparison page per week from week 2; 3 LinkedIn posts a week from the founder; 1 short product clip a week (30 to 60 seconds, real product, demo firm); 1 webinar a month.

**Languages:** India pages in English; voice clips in Hindi and Telugu to show the voice feature.

---

## 10. Demo script outline (20 minutes, from `docs/v5/DEMO.md` and `story.md`)

Before every demo: verify voice, graph, phone and every firm toggle are on for the demo firm (respect Claude-only firms). Sign in as the demo partner. Use only Ashford Keane LLP data.

1. **Two minutes, the story.** Sarah's week today versus with CouncilGPT (the 60-second version in `story.md`). Say clearly: "Sarah is an illustration, not a customer."
2. **Two minutes, intake.** New matter from a call recording: form filled, every field shows the words it came from, nothing created until the lawyer confirms.
3. **Three minutes, objective and plan.** One sentence objective, typed plan with risk classes, approve.
4. **Four minutes, the work.** Review grid ("71 of 72 answers verified against source"), open a cell, Evidence Drawer with the green span and "verified against source". Issue register, client playbook versus contract language.
5. **Two minutes, judgment.** Today page, "Needs your judgment", two readings side by side, the Council.
6. **Two minutes, what changed.** Drop a new document, show the delta.
7. **Two minutes, approvals and audit.** Approval gate showing what goes to whom on what basis; activity tab "Chain verified"; export.
8. **Two minutes, the lawyer's day.** Daily brief, email triage, calendar; Lisa voice (US: English; India: Hindi or Telugu); for US, the phone line with PIN.
9. **One minute, close.** Pricing for their size, design partner offer, next step (a 30 minute session with their own playbook on a public or dummy document set).

Variants: immigration (intake call, RFE evidence index, deadlines, email triage); India litigation (hearing capture, Indian Kanoon citations, A4 export with privilege legend, Hindi voice).

---

## 11. Objection handling

| Objection | Answer (short) | Proof to show |
|---|---|---|
| **"Is our data secure?"** | Matter-level access and ethical walls, append-only audit trail, firm-approved models only, zero-data-retention routing for third-party reviewers, files in object storage never in the database. SOC 2 is in progress (say the actual status and date; never imply we have a report we do not have) | Trust page, subprocessor list, audit export, walls demo (walled associate gets 403) |
| **"AI hallucinates. We cannot risk sanctions."** | Every quote is checked against the exact source span by code, not by the model; anything unproven is excluded and flagged. Lisa attaches only authority returned by CourtListener or Indian Kanoon, never from memory. The audit trail shows who verified and approved what | Evidence Drawer, our CUAD and Meridian numbers (98.4% verbatim, 74 of 74), Charlotin count and the Wadsworth firm-level outcome |
| **"Client confidentiality and privilege."** | Client AI policy recorded per matter and enforced; residency fails closed; no training on firm data by our model providers (confirm per provider contract); approvals before anything leaves the firm; Opinion 512 consent guidance built into onboarding | Matter AI policy screen, DPA, residency settings |
| **"We already have Harvey" (or Legora)** | Keep it for the firm-wide use cases. Many firms run two tools and move seats [EST] ([Sacra](https://sacra.com/research/100m-year-harvey-for-the-rest-of-the-world/)). Use CouncilGPT where the matter team needs verified diligence, the consent matrix, the lawyer's day (email, calendar, voice, phone) at a fraction of the seat price | Side by side on a public data room; price per seat |
| **"We already have Westlaw / Lexis / SCC / Manupatra"** | Keep them for research. Lisa does the matter work: reads your documents, builds the register, drafts the memo, keeps the matter current | Review grid, memo export |
| **"We use ChatGPT / Copilot already"** | A chat window has no matter boundary, no walls, no approvals, no audit trail and no quote verification. Those are what Opinion 512 (and the SC judgment in India) expect a firm to supervise | Walls and approvals demo |
| **"Too expensive"** (India) | Compare to one junior's monthly cost and to SCC AI add-on pricing; Chambers plan; annual prepay discount | Price table |
| **"Our lawyers will not adopt it"** | Onboarding done for them: playbooks loaded, first matter set up with them, daily brief arrives without effort; we measure weekly active lawyers and tell the partner | Usage view on admin |
| **"You are a small company; what if you disappear?"** | Full export of matters, documents, work product (Word, PDF, Excel) and audit trail at any time; data deletion on exit per DPA | Export demo |
| **"Bar rules on AI"** | Product maps to ABA 512 duties (verification, supervision, confidentiality, fees) and India's SC judgment; AI-use disclosure export per filing | Checklist PDF |

---

## 12. Metrics

Definitions (computed from data the platform already records; super admin sees counts and usage, never matter content):

| Metric | Definition | 90-day target [Inference] |
|---|---|---|
| **Activation** | A new firm where at least one lawyer approves a plan and opens verified work product (grid, register or draft) within 7 days of first sign-in | 70% of design partners, 30% of trials |
| **Time to first verified work product** | Minutes from first sign-in to first export or verified issue | Under 60 minutes |
| **Weekly active lawyers (WAL)** | Lawyers who did at least one of: approve a plan, resolve a judgment, export work product, approve an action, use voice or phone with a matter tool, in a calendar week | 50% of paid seats |
| **WAL / seats** | Seat utilisation, the number Harvey's CEO answered critics with (77% claimed [EST]) | 50% by day 90, 70% by month 6 |
| **Matters per active lawyer** | Matters with Lisa activity in the last 30 days per WAL | 3+ |
| **Approvals per WAL per week** | Proxy for real delegated work | 2+ |
| **Trial to paid conversion** | Paid within 30 days of trial start | 10% (Practice / Chambers) |
| **Demo to design partner** | Signed design partner per demo | 30% |
| **Gross margin after model cost** | (Revenue minus model, transcription and telephony cost) / revenue, per firm | 70%+ on Firm plans |
| **AI pool use** | Share of the pooled allowance used per month | 40 to 90% (under 40% means low adoption; over 90% means repricing) |
| **NRR** | Net revenue retention over 12 months; measured from month 12, track seat expansion monthly now | 110%+ year one target |
| **Logo churn** | Firms cancelled per month | 0 in the design partner cohort |

Report USD and INR separately (billing already keeps them apart).

---

## 13. Sales collateral list

| Item | Status | Owner and notes |
|---|---|---|
| **Trust page** (public): data handling, residency per site, model providers and ZDR, no-training statement, walls, audit, encryption, subprocessors, incident contact, SOC 2 status with honest date | To write, week 1 | Must match reality; legal review |
| **Security one-pager** (PDF): architecture, controls table from `docs/V5.md` section 3 in plain language | Week 2 | |
| **Security questionnaire answers library** (SIG Lite style) | Week 11 | Reuse for every review |
| **DPA** (US) and **DPA plus DPDP addendum** (India) | Week 11 | Outside counsel review; India addendum covers Data Fiduciary / Processor roles |
| **Subprocessor list** | Week 2 | Include Anthropic or Bedrock, Google Vertex (voice and transcription), Plivo (phone), Stripe, hosting, OpenRouter if enabled |
| **Master subscription agreement and order form** | Week 4 | Include AI pool and overage terms, data export on exit |
| **AI governance brief**: how CouncilGPT maps to ABA 512 and state opinions; India version for the SC judgment and draft court regulations | Week 4 | Also used as content |
| **Benchmarks note**: CUAD and Meridian method and results, how to rerun | Week 3 | From `docs/V5.md` section 4; label as our evaluation on public data |
| **Demo video** (3 minutes) and **clip library** | Week 1 onward | Real product, demo firm only |
| **Pricing sheet** USD and INR (with GST) | Week 7 | |
| **Design partner agreement** | Week 3 | Discount, feedback cadence, no testimonial obligation |
| **Onboarding checklist** for firms (playbooks, templates, walls, AI policy, flags, Word/Outlook deployment) | Week 4 | From `docs/v5/OFFICE.md` and pilot runbook |
| **Battle cards**: Harvey, Legora, CoCounsel, ChatGPT/Copilot (US); Lucio, SCC/Manupatra AI, Jhana (India) | Week 5 | Internal only |
| **ROI calculator** | Week 8 | Inputs from the firm; never show invented customer results |
| **AI-use disclosure export sample** | Week 13 | From the demo firm |

---

## 14. Open decisions for the founder

1. Approve the price points (or ranges) above, subject to cost data from week 6.
2. Model tiering for India (and US Practice): frontier for judgment and drafting only.
3. SOC 2 vendor and budget.
4. Whether immigration is the first US vertical (recommended, given the pilot) alongside transactional boutiques.
5. Whether to attend ClioCon (26 to 27 Oct) on short notice.
6. India legal opinion on Rule 36 before any India referral or reference program.

## 15. Numbers flagged as not verified

Do not use these externally until confirmed: Harvey seat price and minimum; Legora seat price; CoCounsel and Lexis prices; Clio Work and Manage AI prices; Spellbook entry price; SCC Online AI Pro price; Jhana, CaseMine, LegitQuest and SpotDraft prices; NyayGPT existence; ET Legal World event dates; INBA 2026 dates; state-by-state testimonial rules; Texas, Georgia and NYSBA member benefit processes; SIG Lite norms; podcast and influencer channels; the Oregon $110,000 sanction; final status of the Supreme Court draft AI regulations; the USD to INR rate used for comparison; all AI allowance figures in section 6 (proposals pending cost measurement).
