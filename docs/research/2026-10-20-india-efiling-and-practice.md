# E-filing, daily practice, and cloud browsers for AP and Telangana advocates

Date: 2026-10-20. Companion to `2026-10-20-india-case-closing.md` (closing, limitation, cause lists, case status, advocate identity numbers). Nothing there is repeated here.

How to read the labels:
- **[Verified]** read in a primary source during this research (court rules, gazette, circular, official manual, the portal's own HTML, the vendor's own docs, or a live store listing).
- **[Practice]** standard practice or a reasonable inference from professional knowledge, not checked against a rule text here.
- **[Unverified]** reported by a secondary source only, conflicting, or could not be checked. Confirm with a practising AP/TS advocate or the registry before the app relies on it.

Network note: during this research `services.tshc.gov.in`, `efiling.sci.gov.in` and `efiling3.sci.gov.in` refused connections both from the web-fetch service and from a local machine, while `tshc.gov.in`, `aphc.gov.in`, `csis.tshc.gov.in`, `filing.ecourts.gov.in` and `pay.ecourts.gov.in` loaded. The cause (downtime, firewall or geo-blocking) is unknown. [Verified as observed; cause Unverified]

Primary sources used most:
- eFiling Services 3.0 User Manual (e-Committee), attached to the Vizianagaram District Court circular of June 2026: https://cdnbbsr.s3waas.gov.in/s3ec031a04f965818a8533f5613003c7db/uploads/2026/06/2026060134.pdf
- eFiling 3.0 portal login page (HTML inspected): https://filing.ecourts.gov.in/pdedev/
- APHC e-Filing Rules (AP Gazette 26.12.2022; commenced 01.05.2024): https://aphc.gov.in/docs/e-Filing%20Rules_gazette.pdf
- APHC notification and e-filing guidelines dated 30.12.2021: https://aphc.gov.in/docs/efiling30.12.2021.pdf
- APHC e-filing page: https://aphc.gov.in/efiling.php
- APHC sitting roster from 30.08.2026 (e-filing fee accounts, help desk): https://aphc.gov.in/Hcdbs/upload/roster.pdf
- AP Rules for Online Electronic Filing for all Courts in the District Judiciary (AP Gazette 19.06.2026, listed 28.07.2026): https://aphc.gov.in/docs/notification_1785230726_0.pdf
- TSHC e-Filing Rules for the High Court and District Judiciary (Telangana Gazette 29.10.2020, commenced 02.11.2020): https://tshc.gov.in/documents/admin_2_2021_12_28_18_10_31.pdf
- TSHC amendments to those rules (Telangana Gazette 22.06.2026): https://tshc.gov.in/hcts/documents/2026_07_22T13_44_05_efiling_rules.pdf
- TSHC circular 29.09.2023 (e-Filing 3.0 pilot): https://tshc.gov.in/documents/admin_2_2023_09_29_20_10_32.pdf
- TSHC Registrar (IT) letter 07.11.2024 (e-Filing 3.0 at district headquarters): https://cdnbbsr.s3waas.gov.in/s3ec04797134c3e42371bb4979a462eb2f/uploads/2024/11/2024111265.pdf
- TSHC circular 28.05.2025 (welfare fund stamp Rs.250): https://tshc.gov.in/documents/admin_2025_05_28T15_35_07.pdf
- eCourts ePay court-fee page: https://pay.ecourts.gov.in/epay/court_fee.php
- Steel docs: https://docs.steel.dev/ (pages cited inline)

---

## A. Online filing (e-filing) as it works today

### A.0 The big picture

- **There is one national e-filing system, not separate AP/TS portals.** Both High Courts and the district courts of both states point advocates to the e-Committee's eFiling 3.0 portal, `https://filing.ecourts.gov.in/pdedev/`. The APHC e-filing page links "Portal" to that address plus a notification, guidelines, user manual, YouTube tutorials (`https://www.youtube.com/@ecommittee/videos`) and a helpline page. [Verified, aphc.gov.in/efiling.php; TSHC circular 29.09.2023]
- Older addresses still appear in the rules: AP rules of 2022 say `hc.ap.nic.in`; TSHC rules of 2020 say `https://efiling.ecourts.gov.in/ts`; APHC 2021 notification says `https://efiling.ecourts.gov.in/ap/`. These are eFiling 1.0 era URLs. eFiling 1.0 users do not re-register in 3.0 but the old user ID stops working (log in with mobile, email or bar number). [Verified for the rule texts; 1.0 to 3.0 login change per court notices quoted in search results: Unverified]
- **Court websites are not filing portals.** `services.tshc.gov.in/efiling.jsp` (TSHC e-filing info page) was unreachable. `aphc.gov.in/aboutus.php?abt=efiling` is descriptive only. [Verified as observed]
- **Hybrid is still normal.** Rules in both states require originals (signed vakalat, notarised affidavits, documents whose genuineness may be questioned) to be filed physically within seven working days, and AP's 2021 guidelines kept hard copy filing with listing only on the hard copy. [Verified, rules cited below] Whether AP or TS have since dispensed with hard copies for private advocates' fresh High Court filings could not be confirmed. [Unverified]

### A.1 Telangana High Court (TSHC)

Status and scope
- e-Filing Rules for the High Court and all district courts were notified and came into force on **2 November 2020**; they apply to "such categories of cases as would be notified". [Verified, Telangana Gazette 29.10.2020]
- **Pilot, 3 Oct to 31 Dec 2023:** e-filing on eFiling 3.0 was made **mandatory** for Government Pleaders and Standing Counsel (all matters) and for **Income Tax cases** by all advocates and parties-in-person. Filers give an undertaking to submit physical records if directed. Free scanning at the High Court's new eSewa Kendra. [Verified, TSHC circular 29.09.2023]
- From **1 November 2023** cases before the Chief Justice's court (Court 1) went "paperless" in a hybrid way: soft copy emailed to a designated address, then hard copy filed at the New Filing Section endorsed that the soft copy was sent. [Verified via LiveLaw, 25 Oct 2023: https://www.livelaw.in/high-court/telangana-high-court/telangana-high-court-introduces-paperless-mode-electronic-filing-cases-240898]
- Current position for private advocates' fresh writs/appeals in TSHC (mandatory, optional, still hybrid): not found in any 2025-2026 source. [Unverified]
- **June 2026 amendment** to the rules (Telangana Gazette 22.06.2026): font Arial or Calibri 13, line spacing 1.5, 20pt paragraph gap; built-in heading styles; no hyperlinks; alt text for images; plain-text transcript for illegible newspaper cuttings; no underlining; no ALL CAPS; left-aligned paragraphs; document language set in properties; simple tables only; run the Accessibility Checker; do not compress fonts; page numbers in footers; tagged PDF; title set; **no handwritten content in uploads**; physical stamps go on a separate white sheet, never on pleadings or judgment copies. [Verified]

Document rules (TSHC 2020 rules, as amended)
- Paper A4; OCR-searchable PDF or PDF/A (PDF/A preferred); scanned non-text documents at **300 DPI in OCR mode**. [Verified]
- File size "normally" not over **20 MB**; split into parts of up to 20 MB uploaded in sequence, or use a Designated Centre on the intranet. [Verified]
- Text and scanned documents merged into **one OCR-searchable PDF, bookmarked as per the Master Index** approved by the Registry. [Verified]
- File names: no `" # % & * : < > ? \ / { } | ~`, no consecutive dots, maximum 45 characters. Not watermarked or encrypted; no track changes or annotations. [Verified in AP text; TSHC text has the same list, partly OCR-garbled: Verified]
- Audio/video uploads get a hash value generated by the Administrator. [Verified]

Signing
- Digital signature (DSC) of party and/or advocate; otherwise **Aadhaar-based eSign**; if neither, sign a printout and scan it. [Verified]

Court fee and stamps
- Rules: pay online through the "authorised agency", at Designated Counters, or from any authorised court fee vendor; enter the **Transaction ID** when e-filing. [Verified, TSHC rules r.9]
- **Telangana is listed** on the eCourts ePay court-fee portal (`pay.ecourts.gov.in`): select State/District/Establishment, party, amount, mobile; **OTP** (valid 2 minutes); GRAS page; internet banking; a **GRN** and e-Challan are produced. [Verified, ePay page, state list read 2026-10-19] Whether the TSHC itself (as opposed to district establishments) accepts ePay GRNs: [Unverified]
- Physical court-fee stamps are evidently still in use (2026 amendment governs where to affix them). [Verified]
- **Advocates' Welfare Fund stamp: Rs.250** on every vakalat or memo of appearance from **9 June 2025** (was Rs.100); interim combination of Rs.50 + two Rs.100 stamps accepted. [Verified, TSHC circular 28.05.2025]
- SHCIL e-Court Fee does not list Telangana or Andhra Pradesh among its states. [Verified via search summary of shcilestamp.com/e-court-fees.html; Unverified on the live page]

Advocate identity
- Update Telangana Bar enrolment number, gender, DOB, mobile, email in the HC CIS; write the **Bar Council enrolment number and the HC Advocate Computer Code** on every case bundle (mandatory). [Verified, circular 29.09.2023]
- Old composite-state `AP/...` enrolment numbers are "not compatible" with the e-filing portal; Telangana advocates must update to `TS/.../...`. [Verified, Registrar (IT) letter 07.11.2024]

Defects and numbering
- Registry communicates objections by email/SMS/web hosting; after objections are cleared the case is processed for listing and the filer is informed. Once accepted, the filing or registration number is notified to the advocate. [Verified, TSHC rules r.18.3 and r.8]
- CSIS has "Search by Filing Number" (filing case type, number, year) and a "Filing Stage cases" search, each behind a CAPTCHA, so unnumbered cases are trackable by filing number. [Verified, csis.tshc.gov.in HTML]
- AP/TS usage: an unnumbered matter carries an "SR" (filing) number until scrutiny clears; it gets a regular number (e.g. W.P. No.) afterwards. [Practice; one secondary source agrees, Unverified]
- Time limit to re-present after return with objections in TSHC: not found. [Unverified]

Time
- 24x7 portal; Designated Counters until 16:00 on working days; filing on a holiday counts as next working day; **no limitation relief for portal failure**; date of e-filing is when received in the Registry, IST. [Verified, same scheme in AP and TS rules]

### A.2 Andhra Pradesh High Court (APHC)

Status and scope
- **From 1 Jan 2022**, fresh cases filed by the **State and Central Governments** (Government as petitioner/appellant) must be e-filed on the e-Committee portal; scanning/e-filing counter available in the HC. [Verified, APHC notification 30.12.2021]
- 2021 Guidelines: all petitions, applications, appeals, pleadings and documents in fresh, pending and disposed cases are to be e-filed, **but hard copy filing continues: the hard copy is filed within 7 days of e-filing and listing is done only on the hard copy**. The hard copy carries a note that if hard and soft copies differ, the hard copy prevails. [Verified]
- e-Filing Rules notified 26.12.2022, in force from **1 May 2024**, applying to categories notified by the HC. [Verified]
- The current sitting roster (from 30.08.2026) tells advocates to pay court fee and process fee "while filing the cases in e-filing" to the Registrar (Judicial)'s SBI account, and the advocate welfare fee to "High Court Advocates - online Stamp A/c" (SBI, Nelapadu branch), and runs an **e-filing help desk 10:30 to 17:30** on working days. [Verified] So e-filing is in active use by private advocates; whether hard copy is still the trigger for listing in 2026: [Unverified]

Document rules (AP rules 2022 and guidelines 2021)
- A4; margins top 1.5", bottom 1.5", left 1.75", right 1.0"; justified; Times New Roman 14; spacing 1.5; local language in Unicode 14 (trial courts). [Verified]
- Page numbering on all pages; each page after the first has a right-aligned header naming the document and filing party (e.g. "Counter in W.P. No. ... filed on behalf of XY"). [Verified, 2021 guidelines]
- OCR-searchable PDF or PDF/A, PDF/A preferred; scans at 300 dpi in OCR mode; illegible originals need an advocate-certified typed copy uploaded alongside. [Verified]
- **Max 20 MB per file**; split if larger; documents in other formats or over the limit are not accepted for e-filing. [Verified]
- Merged single OCR PDF **bookmarked as per the Master Index**. [Verified, r.17.1]
- File name rules as in A.1, max 45 characters, must not start with dot or underscore. [Verified]
- Notarised/sworn documents: handwritten signature scanned in; originals filed conventionally. Multiple signatories: "/sd/ AB by permission" or scanned all-signature copy. [Verified]

Signing
- Digital signature of advocate or party; or **Aadhaar number + OTP to the UIDAI-registered mobile**, which counts as valid authentication; security of Aadhaar and mobile is the filer's responsibility. [Verified]

Court fee
- Rules: online to the **CFMS of AP Treasury** or an HC-approved provider; enter the payment code in the e-filing form; write the paying party's name on the receipt and upload it. 2021 guidelines: also file the original challan/receipt with the hard copy. [Verified]
- **APHC e-Court Fee Portal** `https://aphc.gov.in/e-pay/`: "integrated with State Bank of India"; form asks for **Advocate Code** and **Party Name** plus a **CAPTCHA**; has Reprint and Report/search pages. [Verified, page content]
- **Andhra Pradesh is not in the pay.ecourts.gov.in state list.** [Verified, 2026-10-19]

Account and liability (important for any automation)
- Login ID, password and profile are the e-filer's electronic identity. The e-filer is liable for any conduct under the user ID **and for the conduct of anyone to whom they give access by sharing the ID and password**; misuse can lead to suspension, contempt or criminal proceedings. A valid email for notifications is the filer's responsibility. [Verified, 2021 guidelines para 2]

Defects and numbering
- On final submission an **e-filing number** is generated; write it on the hard copy cover page. Proof of e-filing is sent by **email and SMS**. [Verified, 2021 guidelines]
- Court staff create the case entry; on finding errors they notify the e-filer, who must **cure within 7 working days** or the filing is rejected (and limitation may be lost). **Acceptance is not "passed in scrutiny"; only the Stamp Reporter's report does that.** [Verified, 2021 guidelines para 10]
- After objections clear, the case is processed for listing and the filer told by email/SMS; once accepted, the filing or registration number is sent by **SMS**. [Verified, rules r.16.3 and r.17.3]

Caveats and other
- All caveats can be filed online. [Verified, r.14]
- APHC Online Certified Copy (v4) and Paperless Court app use one advocate login registered with Bar Council details. [Unverified; see the closing research note]

### A.3 District and subordinate courts in AP and TS (eFiling 3.0)

Rollout
- **Telangana:** pilot from 26 Jan 2024 at Hanumakonda, Warangal, Karimnagar, Jagitial; **all District Headquarters from 18 Nov 2024** after the move to CIS 4.0; advocates follow the TSHC e-filing rules; eSewa Kendra scanning **free** for registered advocates "till further orders"; weekly implementation reports to the HC. [Verified, letter 07.11.2024 and Jagtial communication]
- **Andhra Pradesh:** HC decision (ROC 505/2024-CPS, 25.05.2026) to make eFiling 3.0 **mandatory for Bail Petitions** on a pilot basis in all 13 district court complexes plus Kakinada, Vijayawada, Tirupati (16 complexes) **from 15 June 2026**. Bar associations to register advocates, litigants, Government Pleaders and **advocate clerks**; two staff per court help those without skills; eSewa Kendra in each complex. [Verified, Vizianagaram circular]
- **AP district judiciary e-filing rules** published in the AP Gazette 19.06.2026 (letter dated 20.05.2025), in force from publication: portal `aphc.gov.in/efiling.php` or `filing.ecourts.gov.in`; 20 MB per file; OCR PDF/PDF-A at 300 dpi; DSC or Aadhaar OTP eSign; fees via **CFMS of AP Treasury** or approved provider; originals, signed vakalat and notarised affidavits to the Filing Section/e-Seva centre **within 7 working days**; originals preserved for at least two years after disposal; objections by email/SMS; registration number by SMS. [Verified, OCR of gazette]

Exact eFiling 3.0 workflow (from the e-Committee eFiling Services 3.0 User Manual)

| # | Step | Human needed | Irreversible |
|---|---|---|---|
| 1 | Register: choose Advocate, select Bar Council state, enter bar registration number, click Verify (portal checks against Bar Council data and fetches contact details), add practice place, contact, password, Generate OTP, enter mobile OTP. Gets a "unique code". Unverified advocates can still register; the Bar Council verifies later. | Mobile OTP | No |
| 2 | Profile (blocks all other menus until done): photo; **verify email and mobile (compulsory)**; practice locations (HC/bench, districts); if not Bar-verified, upload Bar certificate, photo ID, address proof and authenticate via **Aadhaar eSign at C-DAC (needs a UIDAI Virtual ID)** or OTP, and **record an oath on video**. | OTPs, eSign, video | No |
| 3 | Log in: user type (Advocate, Clerk, Litigant, Govt. Pleader, Court Nominated Officials, Institutional Litigant, Govt. Authority), state, username (bar code/email/mobile/unique code) + password + **CAPTCHA**, or mobile + **OTP**. | CAPTCHA or OTP | No |
| 4 | My Partners: add juniors/colleagues (must be registered), they accept with OTP; revocation also by OTP. | OTP (both sides) | No |
| 5 | New case: Initial Inputs (district/establishment, case type, client) gives a **temporary eFiling number**; then Litigant, Legal Heir, Fact Details, Case Details (cause of action, prayer, valuation, acts, local-language plaint), MVC tab for motor accident claims. Litigants can fill party/fact/case tabs from their own login. | No | No (draft, editable, deletable) |
| 6 | e-File tab: review and click "e-File Case". Details **cannot be modified after**; "Case registration is Successful" with eFiling number. | Decision | **Yes** |
| 7 | Vakalat: advocate assigns self + partners to the case; **client must have a registered account**; client sends an "offer" from their login; advocate accepts with **OTP**. Print Vakalat downloads a .doc for the physical vakalat. | Client action + OTP | Effectively yes |
| 8 | Pleadings: court-standard templates (.doc); upload PDFs; merge (not possible for digitally signed files); optional indexing (title + page range, i.e. bookmarks); Authorise Signatories (advocate/clients, method eSign or OTP); eSign via C-DAC with **Aadhaar OTP**. | Aadhaar OTP per signer | No |
| 9 | Record Oath: in-browser video recording per document, uploaded to server. | Camera, person | No |
| 10 | ePayments: Payments (court fee, judicial deposit, fine, penalty, other; types vary by state) with **OTP to the entered mobile**, then redirected to the payment vendor; or top up the **Court Fee Wallet** per establishment group (OTP + gateway; balance history, passbook). | OTP + payment | **Yes (money moves)** |
| 11 | Dashboard > Draft Pleadings: pick the payment **GRN** for the document, click Submit. Case moves to Completed Pleadings, **locked until court verification**. | Decision | **Yes** |
| 12 | Court verification: "View Status" appears after the court verifies; shows verified or rejected. Objections raised by the court on cases, pleadings or IAs appear under **Objections**. | Read, fix | n/a |
| 13 | Interlocutory applications (advocates only): pick case (search, cause-list date, or new eFiling no.); application type pre-fills preamble, prayer and court fee; add paragraphs; Pay Fees **from the wallet** (wallet of one establishment cannot pay another); Authentication by advocate (OTP) and **every litigant** (OTP to the litigant's mobile; the advocate may enter it "with permission"). Auto-submitted when paid and authenticated. | OTPs, payment | **Yes** |
| 14 | Portfolio: CNR or advanced search (case no., party, filing no., FIR, advocate, act, caveat), add to My Cases, add clients and events, planner calendar, **import/export cases to/from the eCourts mobile app**. | No | No |

Sources: manual sections 2.2, 3, 4.1, 6.1 to 6.7. [Verified] Login options and user types from the live login page HTML. [Verified]

Notes on 3.0
- Upload limit inside the portal: the 2020 e-Committee step-by-step guide (eFiling 1.0) says 50 MB per document; court rules in both states cap files at 20 MB. Use 20 MB. [Verified both texts]
- Defect cure on 3.0: the manual shows the Objections list but not the cure/re-submit screen. The 1.0 dashboard had statuses Draft, Pending Acceptance, Pending Scrutiny, Defective, Not Accepted, Rejected, Deficit Court Fee, and Idle/Unprocessed. [Verified for 1.0 guide; 3.0 cure flow Unverified]
- After registration in CIS, the case gets a CNR and regular number, visible in eCourts case status and the app's My Cases. [Practice]
- **e-Sewa Kendras** at HC and district complexes: scanning (free in TS for registered advocates), registration help, e-filing for those without equipment; AP rules allow designated-counter filing up to 16:00. [Verified for TS free scanning and AP counters; scope of services Practice]
- eCourts SMS: send `ECOURTS <CNR>` to 9766899899 for status. [Unverified, secondary sources only]

### A.4 Supreme Court (only for appeals after a High Court loss)

- Portal `efiling.sci.gov.in` (eFiling 2.0; manual revised 30.09.2023). Unreachable during this research. [Verified URL; content via search summaries: Unverified]
- Only an **Advocate-on-Record** files; other advocates and clerks need AOR approval of their profile; registration needs the mobile number on Supreme Court records. [Unverified, FAQ via search]
- New case is about 7 steps, editable until final submit; court fee paid online (card, UPI, net banking) and **non-refundable once paid**; on final submit a **Diary Number** is generated automatically; scrutiny status, then "defects notified", cured via "Cure defects". [Unverified, FAQ via search]
- Since April 2024 the SC sends one-way **WhatsApp** messages to AORs and parties-in-person on filing, objections marked, registration, cause lists and orders. [Verified via news: https://www.businesstoday.in/india/story/supreme-court-introduces-whatsapp-updates-for-case-alerts-426883-2024-04-25]
- SLP limitation is in the closing research note (2.2). Practical rule: an AP/TS advocate who is not an AOR must brief an AOR; the app should hand off a bundle (judgment, certified copy dates, grounds) rather than file.

### A.5 What needs a human, and what cannot be undone (all portals)

Human-only steps (the app must stop and hand over):
- Any **CAPTCHA** (eFiling 3.0 login, APHC e-pay, TSHC CSIS, eCourts case status).
- Any **OTP**: registration, mobile/email verification, OTP login, partner add/revoke, vakalat acceptance, payment initiation, IA authentication (advocate and each litigant).
- **Aadhaar eSign** at C-DAC (needs the signer's Aadhaar OTP; for unverified profiles also a Virtual ID).
- **DSC token** signing (USB token on the advocate's machine).
- **Oath video** recording.
- **Payment** at the bank/gateway page.
- The **client's own actions**: registering on the portal and sending the vakalat offer.

Irreversible ("real world") steps:
- "e-File Case" on the case form (details locked).
- Submitting a pleading from Draft Pleadings (locked until verification).
- IA submission (automatic once paid and authenticated).
- Any payment or wallet top-up (SC fee explicitly non-refundable; treat all as non-refundable).
- Accepting a vakalat offer; partner revocation.
- Physical filing of originals within 7 working days (a deadline the app must track, not an action it can take).

---

## B. How AP and TS advocates actually run their practice

Source limits: Reddit (search API and pages) and Quora were not reachable from this environment and no relevant threads surfaced in web search, so there is **no Reddit/Quora evidence** in this section. LiveLaw/Bar and Bench had no practice-management pieces. Evidence below is store listings and reviews (fetched live), one Hyderabad-based vendor's essays, and court notices.

### B.1 The case diary habit and how next dates are learned
- After each hearing the advocate (or junior) writes the next date and stage in a diary; the court's own record is the B-Diary/order sheet in CIS. Paper diaries remain primary for many, especially outside cities. [Practice; consistent with vendor claims, e.g. https://ravidaparthi.substack.com/p/what-happened-in-court-today-only]
- Order sheets are usually uploaded the night of the hearing; the next date comes from the order sheet, the diary, or memory. The clerk often gets a short verbal report at the court gate; the junior preparing the next hearing works from the order sheet plus the senior's recollection weeks later. [Unverified; vendor essay, Ravi Daparthi, CEO of LawVyn, scene set in Hyderabad]
- Evening routine: the bar association **WhatsApp group forwards the next day's cause list PDF** (described as ~80 pages) and advocates search it for their names; **supplementary lists** and bench changes move matters without the diary changing; the file is scattered across the office almirah, the e-filed copy on the portal, client emails, the **clerk's phone photos** and orders forwarded on WhatsApp. [Unverified; same vendor: https://ravidaparthi.substack.com/p/two-things-every-lawyer-checks-before]
- Cause lists print names only, and status lookups are CAPTCHA-gated (see closing note 6.3 and 6.4). [Verified there]

### B.2 Juniors and clerks
- Advocate clerks are a recognised role: eFiling 3.0 has a Clerk login type; AP's bail e-filing pilot registers advocate clerks; the Telangana welfare fund is for advocates and their clerks ("Nyayavadula Mariyu vari Gumasthala Samkshema Nidhi"). [Verified]
- eFiling 3.0 lets an advocate add juniors/colleagues as partners per case (OTP both sides). [Verified]
- Reviewers of diary apps ask for **shared, firm-wide diaries**: one wants an update by any associate to reach all group members; another complains entries on one device do not show on another with the same login. [Verified, Play Store reviews of Lawyer Diary & Handbook, com.lmdonline.kshitij]

### B.3 What they hate about current apps (live store data, read 2026-10-19)
- **eCourts Services** (official, NIC): Play 3.3 from ~77,400 ratings, updated 19 Aug 2026; iOS 2.4 from ~2,400. Recent complaints: search stuck on "Loading", app must be closed and reopened between searches, daily list updated late, dropdowns not updating, CNR entry broken, copy-paste of case numbers and titles removed, order PDFs fail to load, calendar days buffer, **an update wiped saved cases and Google Drive backup restore failed or restored only district (not High Court) cases**. Requests: bulk-add cases by advocate name or enrolment number, mobile-number login, daily notifications, per-date notes, offline use. [Verified, https://play.google.com/store/apps/details?id=in.gov.ecourts.eCourtsServices and https://apps.apple.com/in/app/ecourts-services/id1260905816]
- **Advocate Diary - AdvoDesk**: 3.9 from 324, 50K+ installs, updated 10 Oct 2026. Called one of the best, but **per-case pricing** is resented; earlier-dated entries do not show in the calendar; users want a "stage" field on the next-hearing entry and a reminder alarm. [Verified]
- **Lawyer Diary & Handbook** (lmdonline): 4.0 from 320. Android only, no PC, no iOS, no cross-device sync. [Verified]
- **Advocate Diary** (ASWDC): 4.1 from 66; crashes from the calendar view. [Verified]
- **eCourts India** (unofficial, com.ecourtsindia.eci): errors on every search; users distrust where the data comes from. [Verified] Lesson: users notice and care about data provenance.

### B.4 What gets praised
- **APHighCourt** (official, NIC, 50K+, 4.3 from 133, updated May 2026): case details, cause list, **display board**, roster, notices, Justice Clock, neutral citation, judgments. Praised as a "life saver"; one user wants a calendar and in-app case status instead of redirects. [Verified, com.andhrapradesh.hcap] No equivalent official TSHC app was found on Play. [Verified as searched]
- **eMunshi** (4.96 from 49): praised for no lag and replacing the physical diary; advertises **one-tap WhatsApp/SMS client updates** with pre-filled text and number, sent from the advocate's own phone. [Verified]
- **CourtBoard** (Gujarat-focused, tiny install base) shows the pattern advocates ask for: today's board grouped by court, roznama written right after the hearing, **nightly eCourts check that flags a new date**, PDF export of a case diary for the client or senior. [Verified listing]
- **VCONSOL Court TSHC / APHC** (Techgentsia) are the HCs' video-hearing apps for registered users; login issues in reviews. [Verified]
- Other courts are pushing official WhatsApp: SC (2024) and the Gujarat HC's advocate-specific cause list on WhatsApp pilot from 7 Oct 2026, replacing an SMS that only said the list was published. [Verified via news: https://www.livelaw.in/news-updates/gujarat-high-court-launches-whatsapp-messaging-service-with-daily-cause-list-delivery-to-lawyers-553677]

### B.5 Client updates
- Clients usually get a phone call or a one-line WhatsApp ("adjourned, four weeks"). [Practice; vendor essay agrees, Unverified]
- WhatsApp is the default channel for clients and for sharing documents; Bar Council rules are silent on confidentiality duties in WhatsApp chats. [Practice; Vidhi blog: https://vidhilegalpolicy.in/blog/balancing-professional-responsibility-and-technology/]

### B.6 Language
- eFiling 3.0 is bilingual (English + local language) and asks for advocate name/address, party details and a plaint summary in the local language. [Verified, manual]
- AP rules require local-language documents in trial courts in a Unicode font. [Verified]
- In AP/TS district courts many source documents (FIRs, revenue records, depositions, sale deeds) are in Telugu; High Courts work in English; clients often prefer Telugu updates. [Practice]
- Number of HC judgments translated into Telugu (both states) reported in a Rajya Sabha answer of 28.11.2024. [Unverified, figure not opened: https://rsdebate.nic.in/bitstream/123456789/754106/1/PQ_266_28112024_U444_p313_p317.pdf]

### B.7 AP/TS-specific tooling
- APHC: cause list, display board, case status, Online CD, APHighCourt app, e-Court Fee portal (SBI), Advocate Services Portal `https://digi-apply.aphc.ap.gov.in/adv_hub/`. [Verified links]
- TSHC: CSIS with filing-number and caveat searches, cause lists, no official mobile app found. [Verified]
- Both HCs now mandate or pilot technology for judges too (e.g. APHC requires Adalat.AI for recording evidence and dictation in all courts from 1 Oct 2026). [Unverified, search summary of https://aphc.gov.in/docs/notification_1785225296_0.pdf]
- Research databases (Manupatra, LegitQuest) are for case law, not diaries; they are not competitors for the diary/next-date job. [Practice]

---

## C. Cloud browsers for "the app files it, the advocate watches and signs"

### C.1 Steel (steel.dev)

| Need | What Steel offers | Label |
|---|---|---|
| Sessions | Create via API, drive with Playwright/Puppeteer over CDP. Default timeout **5 min**, set at creation only (cannot extend a live session), optional `inactivityTimeout`, explicit `release()`. Max duration by plan. | [Verified, https://docs.steel.dev/overview/sessions-api/session-lifecycle] |
| Live view for the advocate | Each session has a `debugUrl`; embed in an iframe with `?interactive=true` (or `false` for read-only). Headful sessions stream over **WebRTC, 25 fps, H.264**. **Debug URLs are unauthenticated: anyone with the URL can view and control the browser**, so proxy it behind your own auth and never send it to clients. | [Verified, https://docs.steel.dev/overview/sessions-api/embed-sessions/live-sessions] |
| Human takeover | Interactive mode lets the user click, scroll and type into the same session; the docs show a "click inside to take control" banner but **do not describe pausing the agent**; the app must pause its own automation while the human acts. | [Verified, https://docs.steel.dev/overview/sessions-api/human-in-the-loop] |
| CAPTCHA | `solveCaptcha: true` auto-solves reCAPTCHA v2/v3, Turnstile, **image-to-text (OCR)** and slider; detection-only mode via `autoCaptchaSolving: false`; not guaranteed; paid plans only; billed per solve. Court portals use simple image CAPTCHAs, which Steel would likely solve; **the app should not turn this on** (C.4). | [Verified, https://docs.steel.dev/overview/stealth/captcha-solving] |
| Stay logged in | **Profiles**: `persistProfile: true` snapshots the whole user-data dir (cookies, credentials, settings); reuse by `profileId`; max 300 MB; **deleted after 30 days unused**. **Auth context**: capture cookies + localStorage from a live session and pass as `sessionContext`. **Credentials API (beta)**: stores username/password/TOTP per origin and injects them, blurred, without exposing them to the agent. | [Verified, profiles, reusing-auth-context, credentials-api pages] |
| Does persistence help on court portals? | eFiling 3.0 asks for CAPTCHA or OTP at every login; how long its server session cookie survives is unknown, so expect a human step on most visits. | [Verified login form; cookie lifetime Unverified] |
| File upload | Upload to the session (`sessions.files.upload`), then `page.setInputFiles` (or CDP `DOM.setFileInputFiles`). | [Verified, https://docs.steel.dev/overview/files-api/overview] |
| Downloads | Files the browser downloads (acknowledgements, e-challans, vakalat .doc) are listable and downloadable via the same API; promoted to Global Files on release. No size limit stated. | [Verified] |
| Region | Browsers run only in **us-east** (the `region` parameter rejects other values). Egress location is set by proxy: managed **residential** proxies in 200+ countries (India not named explicitly), or **bring your own proxy** on all plans. | [Verified, https://docs.steel.dev/overview/sessions-api/multi-region and https://docs.steel.dev/overview/stealth/proxies] |
| Is an Indian IP needed? | Not proven. Several Indian government sites geofence foreign IPs; court hosts refused connections during this research for unknown reasons. Plan for an **Indian egress IP** (BYO Indian proxy or managed IN proxy) and test each portal. | [Unverified] |
| Pricing (order of magnitude) | Launch: $0 + usage, $30 one-time credit, **$0.10/browser-hour**, **15-minute max session**, 10 concurrent, CAPTCHA $3/1,000, proxy $10/GB. Scale: **$250/month** + usage, $0.08/hour, **1-hour max session**, 100 concurrent, proxy $6/GB. Enterprise: up to 24 h sessions. A full e-filing sitting (forms, uploads, eSign, payment) can exceed 15 minutes, so the free tier is not enough in production. Plan names differ between Steel doc pages. | [Verified, https://docs.steel.dev/overview/pricinglimits; naming inconsistency Verified] |

### C.2 Alternatives (one line each)
- **Browserbase**: similar API with live view, recordings and contexts; regions include **ap-southeast-1 (Singapore)**, the nearest to India; paid plans from about $20/month. [Regions Verified, https://docs.browserbase.com/features/multi-region; pricing Unverified]
- **Hyperbrowser**: managed Chrome with profiles, live view, stealth, proxies and CAPTCHA solving on paid tiers; roughly $30 to $100/month plus credits. [Unverified, third-party listings]

### C.3 Hand-off pattern for an e-filing session
1. App prepares everything offline: parties, facts, prayer, valuation, OCR'd and bookmarked PDFs under 20 MB with safe names, fee computation.
2. App opens a cloud session (Indian egress) to `filing.ecourts.gov.in/pdedev/`; advocate sees the embedded live view and types CAPTCHA or OTP.
3. Agent fills drafts (steps 5, 8 upload/index) and stops before every OTP, eSign, oath, payment and every irreversible button.
4. Advocate reviews a side-by-side summary and clicks "e-File Case", pays, eSigns and submits in the live view, themselves.
5. Agent downloads acknowledgement/GRN/e-challan and records eFiling number, then releases the session.

### C.4 Legal and ToS caution
- **Advocates are personally liable** for everything done under their e-filing ID, including by anyone they share credentials with (APHC 2021 guidelines para 2). An agent acting under the advocate's login is legally the advocate. [Verified]
- **CAPTCHAs on court sites exist to keep out automated access** (the eCourts portal's intent per practitioners; DataMeet discussion: https://groups.google.com/g/datameet/c/Go9H-JsQCY8). Auto-solving them risks breaching portal terms and unauthorised-access provisions (IT Act s.43/66). Stance: **the human solves every CAPTCHA**; set `solveCaptcha: false`; no unattended bulk lookups. [Practice/legal risk, not a legal opinion]
- Aadhaar OTPs and eSign must be done by the Aadhaar holder; DSC tokens stay with the advocate. Litigant OTPs may be entered by the advocate only "with permission" (manual), so get the client's explicit consent per use. [Verified manual wording; consent practice: Practice]
- Store no portal passwords unless the advocate opts in; prefer a profile/auth context that the advocate creates by logging in through the live view. Treat profile IDs and debug URLs as secrets. [Practice]
- Commercial "eCourts APIs" exist; their authorisation is unclear (see closing note 6.3). [Unverified]

---

## What the app should do

Filing assistant
1. Treat e-filing as **"prepare, then supervised submit"**: the app builds the filing; the advocate performs every CAPTCHA, OTP, eSign, oath, payment and irreversible click in an embedded live browser.
2. A **pre-flight checker** per court: OCR present, PDF/A preferred, 300 dpi scans, file at most 20 MB (auto-split with part numbers), bookmarks matching the Master Index, file names at most 45 characters with no forbidden characters, not encrypted or watermarked, no annotations; TS June 2026 formatting (Arial/Calibri 13, 1.5 spacing, headings, alt text, no handwriting, tagged PDF); AP formatting (TNR 14, margins, right-aligned page header naming the document and party).
3. A **court-fee step** that knows the route per court: TS district via ePay (GRN), AP via CFMS/SBI e-pay (Advocate Code + CAPTCHA), physical stamps on a separate sheet in TS; plus the **welfare stamp** (TS Rs.250 since 9 June 2025; AP online fee account).
4. Track the **filing lifecycle**: draft, eFiling number, submitted, court-verified or rejected, objections (with the AP **7 working day cure deadline**), SR/filing number, regular case number, CNR; poll CSIS/eCourts only through user-run lookups.
5. Diarise the **physical follow-ups**: originals, signed vakalat and notarised affidavits within 7 working days of online filing; hard copy within 7 days where AP 2021 guidelines still apply; first-hearing originals.
6. Manage the **client side of vakalat**: help the client register on eFiling 3.0, send the offer, and capture explicit consent before the advocate enters any client OTP.
7. For SC appeals, produce an **AOR hand-off pack** rather than filing.

Daily practice
8. **Post-hearing note in under 30 seconds** (voice or tap): outcome, stage, next date, what the bench said; junior or clerk can submit, senior approves. This replaces the gate-side verbal report.
9. **Nightly reconciliation** from public cause lists (already prototyped for TSHC and APHC): flag new or moved dates, supplementary listings and bench changes against the diary; morning board grouped by court.
10. **Shared chamber diary** with juniors/clerks, roles, per-matter assignment, multi-device sync, offline read, and exports. Never lose data on update; backups that restore High Court and district matters alike.
11. **One-tap client update** in Telugu or English via WhatsApp share sheet from the advocate's own phone, pre-filled with next date, stage and a plain-language line; PDF case diary export for clients and seniors.
12. Import from the **eCourts app export / eFiling portfolio export** and from a photo of the paper diary to make switching cheap.
13. Flat, predictable pricing (no per-case charge), fast search, copy-paste everywhere, and visible data provenance ("from TSHC cause list, 16 Oct, 21:10").

Cloud browser
14. Use Steel (or Browserbase in Singapore) with an **Indian egress IP**, sessions sized at 30 to 60 minutes, auto-solve CAPTCHA off, debug URL behind app auth, profile persistence only by opt-in, and download capture of acknowledgements and challans into the matter file.

## Open questions to confirm with an AP/TS advocate or the registries
1. TSHC and APHC today: is e-filing mandatory for private advocates' fresh High Court cases, and is the hard copy still what triggers listing?
2. Does TSHC accept pay.ecourts.gov.in GRNs for High Court fees; what is the "authorised agency" in TS rule 9?
3. Time limit to re-present a returned (objection) filing in TSHC; whether AP's 7 working days still applies under eFiling 3.0.
4. Exact eFiling 3.0 defect-cure screens and whether the court's objections arrive by SMS/email in AP/TS.
5. Whether the eFiling 3.0 Court Fee Wallet is enabled for AP and TS establishments.
6. Whether court portals (filing.ecourts.gov.in, CSIS, APHC e-pay) block non-Indian IPs; test from a US Steel session with and without an Indian proxy.
7. Session cookie lifetime on filing.ecourts.gov.in (how often a CAPTCHA/OTP is needed).
8. Real advocate views from AP/TS (Reddit/Quora unavailable here): run 5 to 10 interviews with advocates and clerks in Hyderabad, Vijayawada and a district town.
