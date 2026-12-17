# Closing a matter in AP and Telangana courts: research notes for the app

Date: 2026-10-20. Scope: High Court of Andhra Pradesh (Amaravati, "APHC"), High Court for the State of Telangana (Hyderabad, "TSHC"), and district/subordinate civil and criminal courts in both states.

How to read this:
- **[Verified]** means the point was read in a primary source during this research (statute text, court rules PDF, or the court's own website/live data).
- **[Practice]** means standard Indian practice, stated from professional knowledge, not re-checked against a rule text here.
- **[Verify]** means the point is uncertain, contested, or state-specific and should be confirmed with a practising AP/TS advocate or the registry before the app hard-codes it.
- Nothing here is legal advice. Limitation periods in special statutes override the general ones below.

Key primary sources used:
- Limitation Act, 1963 (full text, Govt. PDF): https://www.thc.nic.in/Central%20Governmental%20Acts/Limitation%20Act,%202019.pdf (India Code page: https://www.indiacode.nic.in/handle/123456789/1565)
- Code of Civil Procedure, 1908 (India Code): https://www.indiacode.nic.in/handle/123456789/2191
- BNSS 2023 to CrPC 1973 section comparison (CAPT Bhopal, hosted by Kerala Prisons): https://keralaprisons.gov.in/userfiles/act-and-rules/comparison_summary_BNSS_to_CrPC.pdf
- APHC Writ Proceedings Rules, 1977 (official PDF): https://aphc.gov.in/docs/Writ_Proceeding_Rules.pdf
- TSHC Case Status (CSIS): https://csis.tshc.gov.in/ ; TSHC cause list: https://causelist.tshc.gov.in/
- APHC cause list: https://aphc.gov.in/Hcdbs/search.jsp ; APHC case status: https://digi-courts.aphc.ap.gov.in/csis_ap/
- eCourts High Court services (covers both APHC and TSHC): https://hcservices.ecourts.gov.in/ ; district courts: https://services.ecourts.gov.in/

---

## 1. How a case ends, and what the advocate must do

### 1.1 The end events

| Event | Where it comes from | What the advocate does next |
|---|---|---|
| Judgment pronounced (civil) | CPC Order XX. Judgment ordinarily within 30 days of the end of hearing, outer limit 60 days (O.XX r.1 proviso) [Practice] | Note the date; apply for certified copy of judgment and decree the same day or next day; report result to client in writing; start appeal/execution clock |
| Decree drawn up (civil) | O.XX r.6A: decree to be drawn up within 15 days of judgment; an appeal may be filed without the decree, the copy of judgment then being treated as the decree for O.XLI r.1 [Practice; see Law Commission text quoting the rule: https://www.advocatekhoj.com/library/lawreports/codeofcivilprocedurebill/28a.php] | Check decree matches judgment (costs, interest, schedule of property); seek amendment under CPC s.152 for clerical errors |
| Judgment (criminal) | BNSS s.392 (old CrPC s.353); court to upload judgment on its portal within 7 days "as far as practicable". Sessions judgment within 30 days of arguments, extendable to 45 (BNSS s.258) [Verified, comparison table] | Accused gets a free copy (BNSS s.404, old s.363). If convicted: immediate bail/suspension for appeal (see 2.6). If acquitted: bail bond under BNSS s.481 (see 3.4) |
| Allowed / partly allowed / dismissed | Final judgment | Win/loss flows below. "Partly allowed" can mean both sides have appeal and execution options |
| "Disposed of" (HC writs, common in AP/TS) | Writ disposed with a direction (e.g. "consider the representation within 8 weeks") | Treat as a conditional win: serve order on authority, diarise the compliance date, contempt route if ignored (3.3) |
| Withdrawn | CPC O.XXIII r.1. Withdrawal without liberty bars a fresh suit on the same cause; with liberty, a fresh suit is allowed and Limitation Act s.14(3) can help [Verified, s.14(3) text] | Record whether liberty was granted (it decides whether the dispute is really over); if liberty, diarise fresh filing |
| Compromise / settled | CPC O.XXIII r.3 (compromise decree) | File compromise memo signed by parties; ensure decree is drawn in terms; diarise each instalment/performance date |
| Lok Adalat award | Legal Services Authorities Act 1987 s.21: award deemed a civil court decree, final, no appeal; court fee refunded in a referred case [Practice] | Get award copy; claim court-fee refund; only challenge is a writ under Art. 226/227 on narrow grounds |
| Dismissed for default (civil) | CPC O.IX r.8 / similar for appeals | Restoration application within 30 days (Limitation Act Art. 122) [Verified] |
| Ex parte decree | CPC O.IX r.13 | Set-aside application within 30 days from decree, or from knowledge if summons not duly served (Art. 123) [Verified] |
| Abated (death of a party) | CPC O.XXII | Bring legal representatives within 90 days of death (Art. 120); set aside abatement within 60 days of abatement (Art. 121) [Verified] |
| Abatement of criminal appeal | BNSS s.435 (old CrPC s.394) [Verified mapping] | Near relative may apply to continue an appeal against a sentence of death or imprisonment; act within 30 days of the appellant's death [Practice, verify text] |
| Transferred | CPC s.24/25; BNSS s.446-448 (old CrPC s.406-408) [Verified mapping] | Not an end: update court/case number in the app, keep the matter open |
| Acquittal / conviction | BNSS s.255, 258, 271, 278 (old 232, 235, 248, 255) [Verified mapping] | See 2.6 and 3.4 |
| Discharge (criminal) | BNSS s.250 (sessions, old s.227), s.262 (warrant cases, old s.239); discharge applications now time-bound at 60 days [Verified, comparison table] | Discharge order can be challenged by the State/complainant in revision: watch for it (90 days, Art. 131) |
| Acquittal for complainant's absence | BNSS s.279 (old s.256); new 30-day grace for complainant [Verified] | Complainant side: file appeal/revision promptly |
| Compounding | BNSS s.359 (old CrPC s.320). Compounding has the effect of an acquittal [Practice] | File compounding application + joint memo; collect order |
| Quashing by HC | BNSS s.528 inherent powers (old CrPC s.482). Note BNSS s.482 is anticipatory bail, a common confusion [Verified] | AP/TS file these as "Criminal Petitions"; on quashing, inform trial court and get the trial-court case closed |
| Plea bargaining | BNSS s.289-300; application within 30 days of framing of charge [Verified, comparison table] | Judgment is final, no appeal except under Art. 136/226/227 |
| Probation | BNSS s.401 (old s.360) [Verified mapping] | Track probation period and bonds |

### 1.2 Advocate's universal "same day" actions after any final order
1. Record outcome, operative portion (verbatim if possible), bench/judge, date. [Practice]
2. Apply for certified copy immediately. The time before applying is NOT excluded (Limitation Act s.12, Explanation). [Verified]
3. Inform client in writing the same day with the result and the next deadline. [Practice]
4. If lost: check whether interim protection should be extended or sought pending appeal (e.g. ask the court to keep interim order alive for a few weeks). [Practice]

---

## 2. After a LOSS

### 2.1 Certified copy and exclusion of time
- **Limitation Act s.12(2):** in computing limitation for an appeal, leave to appeal, revision or review, the day of pronouncement and "the time requisite for obtaining a copy" of the decree/sentence/order are excluded. **s.12(3):** time for a copy of the judgment is also excluded. **Explanation:** time the court takes to prepare the decree *before the copy application is made* is not excluded. [Verified]
- **Limitation Act s.4:** if the period ends on a day the court is closed, file on reopening day. [Verified]
- Practical consequence: the app must capture (a) date of judgment, (b) date copy application was made, (c) date the copy was ready/notified, (d) date delivered. Certified copies in AP/TS carry endorsements of these dates on the copy. [Practice]
- **APHC online certified copy (Online CD v4):** advocates, parties-in-person and registered clerks can apply online for certified copies of interim and final orders; registration at https://digi-apply.aphc.ap.gov.in/ecdappv4/login.php ; user manual https://aphc.gov.in/docs/online_cd_v4_user_manual.pdf . Other documents still offline. Fee shown as Rs.25 per application in v4 guidance (older page differs). [Verified via search summary of the APHC manual; fee: Verify]
- **TSHC:** no confirmed online certified-copy portal; NIC lists it as an upcoming item (https://informatics.nic.in/files/websites/april-2025/telangana-judiciary-system.php). TSHC accepts web-downloaded order copies in bail matters (https://www.barandbench.com/news/litigation/telangana-high-court-dispenses-certified-copy-bail-cases-e-copy). [Verify current position]
- Warning from case law: APHC (Sept 2026) refused to condone 110 days' delay where the excuse was a misplaced certified copy (https://www.livelaw.in/high-court/andhra-pradesh-high-court/ap-high-court-refuses-condone-delay-specific-performance-appeal-549581). Store the copy in the app the day it arrives.
- **Writ appeals in AP:** Writ Proceedings Rules r.18 requires "two typewritten copies of the order appealed against", not a certified copy. Whether s.12 exclusion still applies when no certified copy is required is debatable. [Verify] The app should show a conservative deadline that ignores copy time.

### 2.2 Remedies and limitation table (general law)

| Remedy | Forum (AP/TS naming) | Period | Starts | Source |
|---|---|---|---|---|
| Civil first appeal to High Court | HC: "A.S." (appeal suit) / "C.M.A." (appeal against order) | 90 days | decree/order | Limitation Art. 116(a) [Verified] |
| Civil first appeal to District Court | District/Principal District Judge | 30 days | decree/order | Art. 116(b) [Verified] |
| Second appeal (CPC s.100, substantial question of law) | HC: "S.A." | 90 days | decree | Art. 116(a) [Verified] |
| Intra-court appeal from HC single judge (incl. writ appeal under Clause 15 Letters Patent) | HC Division Bench: "W.A." | 30 days | decree/order | Art. 117 "From a decree or order of any High Court to the same Court" [Verified]. AP Writ Rules r.17 register these as "Writ Appeal" [Verified]. CPC s.100A bars LPA from a single judge's decision in a first or second appeal [Practice] |
| Review (any court other than SC) | Same court, CPC O.XLVII: "Review I.A./Review C.M.P." | 30 days | decree/order | Art. 124 [Verified] |
| Civil revision (CPC s.115) | HC: "C.R.P." | 90 days | decree/order | Art. 131 [Verified] |
| Art. 227 petition against interlocutory civil orders | HC: "C.R.P. (Art. 227)" | No statutory period; file promptly, 90 days used as a working guide | order | [Practice/Verify] |
| Restore suit/appeal/review/revision dismissed for default | Same court | 30 days | dismissal | Art. 122 [Verified] |
| Set aside ex parte decree | Same court | 30 days | decree or knowledge | Art. 123 [Verified] |
| Leave to appeal as indigent person | HC / other | 60 / 30 days | decree | Art. 130 [Verified] |
| Certificate of fitness to appeal to SC (Arts. 132-134A) | HC | 60 days | decree/order/sentence | Art. 132 [Verified] |
| Special Leave Petition (Art. 136) | Supreme Court | 90 days (60 days if HC refused certificate; 60 days in death-sentence cases) | judgment/order | Art. 133 Limitation Act [Verified]; SC Rules 2013 O.XXII r.2 [Practice] |
| Supreme Court review | SC | 30 days | judgment | SC Rules 2013 O.XLVII r.2 (confirmed in SC dismissal of late reviews, see https://www.prashantkanha.com/review-petition-supreme-court-india/) [Verified via secondary] |
| Criminal appeal against conviction, to HC | HC: "Crl.A." | 60 days | sentence | Art. 115(b)(i) [Verified] |
| Criminal appeal against conviction, to Sessions | Sessions Court: "Crl.A." | 30 days | sentence | Art. 115(b)(ii) [Verified] |
| Appeal from death sentence | HC | 30 days | sentence | Art. 115(a) [Verified] |
| State appeal against acquittal (BNSS s.419(1)/(2), old s.378) | HC or Sessions | 90 days | order | Art. 114(a) [Verified]. Note Arts. 114/115 still cite the CrPC 1898; read as references to the current Code [Verify] |
| Complainant's application for special leave to appeal acquittal (BNSS s.419(4)) | HC | 60 days (6 months if complainant is a public servant) | acquittal | BNSS s.419(5) per https://lexibal.com/?p=45713 [Verified via secondary] |
| Appeal after special leave granted | HC | 30 days | grant of leave | Art. 114(b) [Verified] |
| Victim's appeal (BNSS s.413 proviso, old s.372) | Court that hears appeals against conviction | Not fixed by the Code; courts differ | | [Verify] |
| Criminal revision (BNSS s.438/442, old s.397/401) | Sessions or HC: "Crl.R.C." | 90 days | order/sentence | Art. 131 [Verified] |
| Quashing (BNSS s.528) | HC: "Crl.P." | No limitation | | [Practice] |
| Contempt (for non-compliance by the other side) | HC: "C.C." | Must be initiated within 1 year of the alleged contempt | Contempt of Courts Act 1971 s.20 [Practice] |
| Execution | Executing court: "E.P." | 12 years (mandatory injunction: 3 years; perpetual injunction: no limit) | decree enforceable | Arts. 136, 135 [Verified] |
| Anything not specified | | 3 years | right to apply accrues | Art. 137 [Verified] |

Special statutes the app must not compute with the table above (examples, all [Practice/Verify]): Commercial Courts Act s.13 appeal 60 days; Family Courts Act s.19 appeal 30 days; Motor Vehicles Act s.173 MACT appeal 90 days; Arbitration Act s.34 challenge 3 months + 30 days; Consumer Protection Act 2019 appeals 45 days (State Commission) / 30 days (National Commission and SC). AP/TS rent control and land laws have their own periods.

Pecuniary routing of civil first appeals (District Judge vs. High Court) depends on suit valuation under the AP and Telangana Civil Courts Acts, which have been amended; do not hard-code. [Verify]

### 2.3 Stay pending appeal
- Civil: an appeal does not operate as a stay (CPC O.XLI r.5); file a stay application with the appeal, usually with deposit/security for money decrees. [Practice]
- Ask the court that decided the case, at pronouncement, to suspend its order for a few weeks to enable an appeal; AP/TS benches often grant this. [Practice]
- Interim orders in AP/TS HCs are frequently time-bound ("interim order for four weeks") and then "extended until further orders". The Supreme Court's 2018 rule of automatic lapse of stays after six months (Asian Resurfacing) was overruled by a Constitution Bench in 2024 (High Court Bar Association, Allahabad v. State of U.P.), so stays no longer lapse automatically, but an interim order granted for a fixed period still ends on its own terms. [Practice/Verify]

### 2.4 Restoration and condonation of delay
- Restoration: Art. 122, 30 days (2.2). Applies to suits, appeals, review and revision; for writ petitions dismissed for default, AP/TS practice is to file a restoration petition promptly with an affidavit. [Verify writ position]
- Condonation: Limitation Act s.5 lets the court admit an appeal or application late on "sufficient cause", **except applications under CPC Order XXI (execution)**. [Practice; s.5 text in the Act PDF above]
- AP/TS courts are strict: TSHC rejected a 484-day delay in a writ appeal for want of a plausible explanation (2026); the SC upheld APHC's refusal to condone a 614-day writ-appeal delay (order of 19 Jul 2024: https://api.sci.gov.in/supremecourt/2024/4011/4011_2024_12_35_53822_Order_19-Jul-2024.pdf). Exclusion under s.14 (bona fide proceeding in wrong forum) is different from condonation (Laxmi Srinivasa Rice Mill v. State of AP, SC 2022). [Verified via search summaries]

### 2.5 Client advice and written instructions
- BCI Rules Part VI Ch. II: Rule 19 (act on the client's instructions), Rule 12 (do not withdraw without sufficient cause and notice; refund unearned fee), Rule 15 (uphold client's interest). Summary: https://nyaaya.org/legal-explainer/an-advocates-duties-to-clients/ [Verified via secondary]
- Practice standard for a loss [Practice]:
  1. Send a short written result note the same day (outcome, operative order, next deadline).
  2. Within 7 days, a written opinion on the merits of appeal/revision/review: grounds, prospects, forum, limitation date (both conservative and with copy-time exclusion), stay prospects, cost estimate, fee.
  3. Get the client's decision in writing (email/WhatsApp acknowledgement is better than nothing): "appeal" / "do not appeal" / "need time". If the client declines or goes silent, send a final letter stating the deadline and that the advocate will not file without instructions. This is the advocate's protection against later negligence claims.
- Advocates are not "service providers" under the Consumer Protection Act (SC, Bar of Indian Lawyers v. D.K. Gandhi, May 2024), but civil negligence suits and Bar Council complaints remain possible. [Practice]

### 2.6 Criminal: immediate steps on conviction
- Suspension of sentence / bail pending appeal: BNSS s.430 (old CrPC s.389). For sentences up to 3 years (or bailable offences), the trial court itself can release the convict on bail for time to present an appeal (s.430(3), old s.389(3)). [Verified mapping; sub-section: Practice]
- Free copy of judgment to the accused: BNSS s.404. [Verified mapping]
- Fine/compensation: BNSS s.395 (old s.357) [Verified mapping]; record amounts and deposit receipts.

---

## 3. After a WIN

### 3.1 Collect the paper
- Certified copy of judgment and decree (civil) or judgment (criminal); in HC writs, the order copy to serve on authorities. [Practice]
- In AP Writ Rules, records are split: Part-I (petition, affidavits, counter, order) preserved permanently; **Part-II papers are destroyed two years after disposal if no appeal**; miscellaneous papers after one year; one month's notice of destruction is put on the HC and Bar Association notice boards. [Verified, APHC Writ Proceedings Rules, records schedule] Get back anything you need before then.

### 3.2 Execution and costs (civil)
- Execution petition ("E.P.") under CPC O.XXI in the court that passed the decree (or a transferee court, CPC s.38/39); limitation 12 years from when the decree becomes enforceable (Art. 136), 3 years for a mandatory injunction (Art. 135), no limit for a perpetual injunction (Art. 136 proviso). [Verified]
- s.5 condonation is not available for O.XXI applications (see 2.4). If an E.P. is filed more than 2 years after the decree, notice to the judgment-debtor is required (O.XXI r.22). [Practice]
- Decrees against Government: CPC s.82, execution only if the decree stays unsatisfied for 3 months from the date of the report to Government. [Practice]
- Costs in HC writs: AP Writ Rules r.22 (costs), r.23 (a costs order can be transmitted by miscellaneous petition to the District Munsif/Subordinate Judge where the payer resides, for execution; Rs.10 court fee plus transmission charges). [Verified]
- Instalment and adjustment applications: record adjustment/satisfaction of a decree within 30 days of payment (Art. 125). [Verified]

### 3.3 Compliance by Government (writs) and contempt
- AP Writ Rules r.21: unless the court directs otherwise, an order or rule absolute "shall be implemented within two months of the receipt of the order". [Verified] TSHC inherited these rules at bifurcation. [Verify current TSHC version]
- Typical AP/TS directions: "within four weeks", "within eight weeks", "consider the representation and pass orders within N weeks". Courts commonly re-list "for compliance" or issue contempt notices when deadlines lapse (TSHC reporting, e.g. https://deccanchronicle.com/news/telangana-hc-notice-to-discom-in-contempt-plea-885377). [Verified via news]
- Steps [Practice]: serve the order copy with a covering representation on each respondent (registered post/e-mail, keep acknowledgements); diarise deadline = later of (service date + directed period) or (receipt + 2 months under r.21); on lapse, send a reminder/legal notice; then file a contempt case ("C.C.") well inside 1 year (Contempt of Courts Act s.20).
- Also watch for the Government's writ appeal: it often files late with a condonation petition, so the "watch for appeal" window should stay open longer for Government respondents.

### 3.4 Criminal wins: bonds, sureties, property
- On acquittal the accused is required to execute a bond/bail bond to appear before the appellate court if an appeal is filed; it stays in force for 6 months (BNSS s.481, old CrPC s.437A). [Verified mapping; 6 months: Practice]
- Discharge of sureties and earlier bail bonds; refund of cash surety; return of passport if deposited (separate applications). BNSS s.487 (discharge from custody), s.489 (discharge of sureties). [Verified mapping]
- Property: return of seized property at the end of trial BNSS s.498 (old s.452), interim custody s.497 (old s.451). [Verified mapping] Orders under these are often kept in abeyance during the appeal period. [Practice]

### 3.5 Return of original documents
- CPC O.XIII r.9: a party may get back admitted/produced documents after the suit is disposed of and the appeal period has run (or appeal disposed), earlier on substituting a certified copy. TSHC (2025) held that the true owner is entitled to return under O.XIII r.9 even if the other side produced it (https://www.scconline.com/blog/post/2025/09/01/owner-entitled-to-return-of-original-documents-under-order-13-rule-9-cpc-telangana-high-court/). [Verified via summary]
- AP/TS Civil Rules of Practice govern copy applications (Rule 188 is cited for certified copies in a TSHC decision). [Verify exact rule for return of exhibits]
- Order III r.4(2) CPC: the vakalat continues for "proceedings in the suit" which, by the Explanation, include obtaining copies, return of documents, and refund of money paid into court. So the same advocate can collect documents and refunds after judgment without a fresh vakalat. [Practice; verify exact Explanation text against India Code]

### 3.6 Watching for the other side's appeal (caveat)
- CPC s.148A: a caveat lodged by a person expecting an application in a suit/proceeding; the caveator must be served; **a caveat is valid for 90 days from lodging** unless the application is filed within that period; after that, lodge a fresh one. (https://blog.ipleaders.in/analysis-caveat-petition-section-148a-civil-procedure-code/) [Verified via secondary]
- TSHC case-status site has "Caveat search" by caveat number/year and by advocate code, so HC caveats are numbered and searchable (https://csis.tshc.gov.in/). [Verified]
- Practice: on a win where an appeal is likely, file caveats in the appellate court (and in the SC for HC wins) and renew every 90 days until the opponent's appeal period plus a margin expires. Also check the HC case status periodically by party name for new filings. [Practice]

---

## 4. Administrative closing

- **Vakalat / discharge.** Under O.III r.4 CPC the vakalat continues until all proceedings are ended for that client or leave is granted to withdraw. To withdraw mid-case: written notice to client (some HC rules require notice at least 7 days before hearing, see https://www.lawweb.in/2017/08/whether-advocate-can-file-no.html) and leave of court. Change of advocate in AP/TS usually needs the previous advocate's "no objection" endorsed on the new vakalat, or a court order. [Practice/Verify] On final disposal, no formal discharge is needed; record "vakalat continues for copies, return of documents and refunds".
- **Advocates' Welfare Fund stamp** must be affixed on vakalats in AP and Telangana (A.P. Advocates' Welfare Fund Act, 1987, continued in Telangana). [Practice; amount: Verify]
- **Return of client documents.** Return originals against a signed acknowledgement listing each document. The SC held in R.D. Saxena v. Balram Prasad Sharma (2000) that an advocate has no lien over the client's litigation files for unpaid fees; files must be returned on request. [Practice]
- **Fees and accounts.** BCI Rule 25 requires accounts of client money; Rules 26-29 cover recording receipts as fees or expenses, appropriating fees only at the end, refunding the balance and giving the client a copy of the account. [Rule 25 Verified via secondary; 26-29: Verify numbering] Issue a final fee receipt/statement. GST: legal services by an advocate to a business entity are under reverse charge; to individuals they are exempt. [Practice/Verify]
- **Closing letter.** One letter covering: outcome; copy of judgment; next deadlines (appeal/caveat/execution/compliance), who owns them; documents returned; balance account; that the engagement ends unless re-instructed in writing. [Practice]
- **File retention.** No Bar Council rule fixes a period. Inputs: Income-tax books for the legal profession (old Rule 6F; Income-tax Act 2025 / Rules 2026 Rule 46) must be kept for several years after the assessment year (sources differ between 6 and 7 years; https://www.incometaxindia.gov.in/w/rule-6f) [Verify]; civil negligence claims run 3 years (Art. 113); execution runs 12 years. Suggested default: keep the closed file 8 years, keep judgments, decrees, and the client's instructions permanently. The DPDP Act 2023 requires erasure of personal data once the purpose is served unless retention is required by law, so record the retention reason. [Recommendation]
- **Conflict records.** BCI Rule 33: an advocate who advised or acted for a party in a matter must not act for the opposite party in it; Rule 14: disclose connections. Keep all parties, opposing advocates, and related entities of closed matters searchable forever for conflict checks. [Verified via secondary]

---

## 5. What the app should capture at closing, and automatic reminders

### 5.1 Capture
- Outcome (enum): allowed, partly allowed, dismissed, disposed of with directions, withdrawn (with/without liberty), compromised, Lok Adalat award, dismissed for default, ex parte decree, abated, transferred, convicted, acquitted, discharged, compounded, quashed, plea bargain, probation.
- Date of judgment/order; bench/judge; court; case number(s) and CNR; operative portion text.
- Copy dates: copy application date, ready/notified date, delivered date, and the certified copy file itself.
- Decree date and decree file (civil); costs awarded and by/against whom; interest.
- Directions with deadlines (who must do what by when), especially in "disposed of" writs.
- Interim order status at closing (vacated/merged/continued for N weeks).
- Our side won/lost per relief (needed for "partly allowed").
- Appeal decision: recommended remedy, forum, computed deadlines, opinion letter sent (date), client instruction received (date, channel, decision).
- Caveats lodged (court, number, date, expiry).
- Execution: E.P. number, amounts recovered, satisfaction recorded.
- Criminal: bonds under BNSS s.481 (date, expiry), sureties discharged, cash surety refunded, passport returned, property released, fine/compensation paid.
- Documents returned to client (list + acknowledgement), documents taken back from court.
- Fees: billed, received, balance refunded, receipt issued.
- Knowledge: "citation-worthy" flag, neutral citation if any, headnote, issues, statutes; lessons learned (what worked, what the bench responded to).
- Client feedback (rating + comment) and permission to use as a reference.
- Conflict register entries for all parties and counsel.

### 5.2 Automatic reminders (the core value)
| Trigger | Reminder | Rule |
|---|---|---|
| Judgment recorded | "Apply for certified copy" (same day) | s.12 Explanation: pre-application time not excluded |
| Judgment + remedy chosen | Appeal/revision/review deadline: show **conservative** date (no exclusion) and **outer** date (with copy time). Alerts at 30, 14, 7, 3, 1 days before conservative date | Table 2.2, s.12, s.4 holiday roll-over |
| Loss recorded | "Send result note" (same day), "Send merits opinion" (7 days), "Chase written instructions" (every 3 days until answered), "Final no-instructions letter" (10 days before conservative deadline) | 2.5 |
| Dismissed for default / ex parte | Restore/set-aside deadline: 30 days | Arts. 122, 123 |
| Party died | 90 days to bring LRs; 60 days after abatement | Arts. 120, 121 |
| Caveat lodged | Expiry at 90 days; prompt renewal 7 days before, until opponent's outer appeal deadline + margin | s.148A |
| Writ disposed with directions | Compliance due date (from order, or receipt + 2 months under AP Writ Rule 21); then "send reminder notice"; then "file contempt" well before 1 year from default | Writ Rules r.21; Contempt Act s.20 |
| Money/possession decree | Execution: suggest filing promptly; hard stop 12 years (3 years mandatory injunction); Government decree: 3 months after report (s.82) | Arts. 136, 135 |
| Instalment decree / compromise | Each payment date; record satisfaction within 30 days of payment | Art. 125 |
| Acquittal | s.481 bond expiry (6 months); watch for State appeal until 90 days + typical delay margin; complainant leave window 60 days | Art. 114, BNSS s.419 |
| Conviction | Suspension/bail application same day; appeal 30/60 days | Art. 115, BNSS s.430 |
| Reserved for judgment | After 3 months, prompt "consider mention / application"; after 6 months, prompt "application to Chief Justice" | SC guidelines in Anil Rai v. State of Bihar (2001) [Practice] |
| Interim order granted for fixed period | Expiry date reminder to seek extension | 2.3 |
| HC Writ record destruction | Retrieve documents before 2 years from disposal | AP Writ Rules records schedule |
| Matter closed | Return documents, final account, closing letter, conflict register, retention date | Section 4 |

Implementation notes:
- Day counting: exclude the day of judgment (s.12(1)/(2)); add copy time only if the copy was applied for within limitation; if the last day is a court holiday, move to the next reopening day (s.4). Needs AP/TS court holiday and vacation calendars (TSHC posts holiday notifications, e.g. Notification Nos. 27 and 28 of 2026 for 21 Oct 2026, seen on https://tshc.gov.in/processMenuTypes?id=67).
- Treat every computed deadline as advisory with a visible source note; let the advocate override.

---

## 6. Hearing-day reality in AP/TS courts

### 6.1 What gets recorded after a day in court [Practice]
High Courts:
- Not reached / not taken up (very common; the item simply rolls over).
- Adjourned (by consent, at request of a side, "last chance", "for counter", "for reply").
- Call on / pass over / "after lunch" (same-day; then the real outcome).
- Notice issued ("notice before admission"), "rule nisi", admitted.
- Interim order granted / refused / extended "until further orders" / vacated.
- Counter filed / reply filed / time granted for counter.
- Part-heard; listed for final hearing; "list along with WP no. X" (tagging).
- Reserved for orders/judgment; pronounced.
- Disposed (with outcome as in section 1).
The section headings in today's cause lists mirror these stages. Live data fetched for this research (TSHC Court 1, 16 Oct 2026; APHC Court 3, 17 Oct 2026) shows headings: "ADMISSION", "FOR ADMISSION (FRESH MATTERS)", "FRESH ADMISSION", "INTERLOCUTORY", "FINAL HEARING", "FOR ORDERS OF COURT", "FOR PRONOUNCEMENT OF ORDERS", "RESPONSE LETTER". [Verified]

District/subordinate courts (eCourts "Purpose of hearing" vocabulary) [Practice]:
- Civil: steps/process (summons), appearance, written statement, issues, plaintiff's evidence (PW), defendant's evidence (DW), I.A. hearing, arguments, judgment, E.P. stages (attachment, sale, delivery).
- Criminal: appearance of accused, bail, copies under BNSS s.230 (old s.207), charges, prosecution evidence, examination of accused BNSS s.351 (old s.313), defence evidence, arguments, judgment; NBW issued/recalled.

### 6.2 How the next date is learned
- **Courtroom:** the judge's oral order/"docket order"; advocate's own diary. [Practice]
- **HC cause lists (published evening before):** TSHC https://causelist.tshc.gov.in/ (Daily, Advance, Supplementary lists) [Verified]; APHC https://aphc.gov.in/Hcdbs/search.jsp (Daily, Weekly, Entire, Supplementary, Date-wise, Advanced lists, plus "Advocate Search" offering "ADVOCATE CODE WISE" and "ADVOCATE WISE" cause lists, and a Display Board) [Verified]. The repo's `scripts/tshc-cause-list.mjs` and `scripts/aphc-cause-list.mjs` already parse the daily lists.
- **HC case status:** TSHC CSIS https://csis.tshc.gov.in/ ; APHC https://digi-courts.aphc.ap.gov.in/csis_ap/ ; both also on https://hcservices.ecourts.gov.in/ (which lists "High Court for State of Telangana" and "High Court of Andhra Pradesh"). [Verified] TSHC order PDFs are served at URLs like https://csis.tshc.gov.in/hcorders/2022/crp/crp_738_2022.pdf (pattern observed, undocumented). APHC judgments: https://digi-services.aphc.ap.gov.in/eaphcr/ .
- **District courts:** eCourts https://services.ecourts.gov.in/ and the eCourts Services mobile app: case history shows business on each date, next hearing date, and purpose; search by CNR, case number, party, advocate, FIR. [Verified via search summaries]
- **Identifiers:** CNR (16 characters; e.g. APHC CNRs look like `APHC010573862023`). [Verified pattern]

### 6.3 Public API?
- No official public API for eCourts, APHC or TSHC was found. Commercial vendors sell case-status APIs (e.g. https://surepass.io/ecourts-api/ , https://ecourtsindia.com/api/docs ); their authorisation is unclear. [Verified absence via search; Verify with e-Committee if a partner route exists]
- **All case-status searches (TSHC CSIS, hcservices, district eCourts) are behind a CAPTCHA.** [Verified on TSHC CSIS form] Cause lists are not. The app should not try to defeat CAPTCHAs; design for (a) cause-list ingestion, (b) user-initiated status lookups, (c) the advocate manually confirming outcomes after court, (d) order PDFs fetched by link where public.

### 6.4 Are advocates identified by enrolment number or code?
- **Cause lists (TSHC and APHC): names only**, no enrolment number or code, e.g. "R ANURAG (SC FOR TSRTC)", "KRISHNA RAO MODHALAVALASA", "ADDL ADVOCATE GENERAL". The same advocate may appear under spelling variants ("KRISHNA RAO M"). [Verified, live lists 16/17 Oct 2026]
- **TSHC case status** search "by Advocate Code / Name / Mobile / Bar Council Number" (Advocate Code field up to 5 digits, with a Year field), plus "Advocate Code" searches for CD (case diary) and Caveat. [Verified, CSIS HTML]
- **APHC** cause list offers "ADVOCATE CODE WISE" search. [Verified] APHC case-status advocate options not verified (site did not load). [Verify]
- **eCourts (HC and district):** Advocate search by name or **Bar Registration Number** in the format STATE/NUMBER/YEAR (example given: `MAH/XXXX/1982`), and an "Advocate's Cause List" by date. [Verified on hcservices] Coverage depends on court staff having tagged the advocate's bar number in CIS. [Practice]

---

## 7. The advocate's identity numbers

- **Bar Council enrolment number:** format `STATE/NUMBER/YEAR`. Advocates enrolled with the old (combined) Bar Council of Andhra Pradesh carry `AP/nnnn/yyyy` (e.g. `AP/1845/2011`); Telangana enrolments carry `TS/nnnn/yyyy` (e.g. `TS/542/2018`). Source: third-party guides (https://jurigram.com/advocates/resources/bar-council/telangana-bar-council-enrollment-list-online-check). [Verify against an enrolment certificate]
- **Bifurcation history is messy:** the State was split on 2 June 2014, but the Bar Council split was litigated (BCI applications in the SC, a Division Bench ruling of no separate councils until a separate AP High Court existed; https://www.livelaw.in/amp/no-two-bar-councils-ap-high-court-created-orders-high-court). The separate Bar Council of Telangana is reported as formed around July 2018 (https://en.wikipedia.org/wiki/Bar_Council_of_Telangana); the High Courts split on 1 Jan 2019. So advocates enrolled 2014-2018 may hold `AP/` numbers while practising in Telangana, and transfer to the Telangana roll was optional. [Verify]
- Telangana's official abbreviation changed from TS to TG in 2024 (vehicles, government use). Whether new enrolments use `TG/` is unconfirmed. [Verify] Very old enrolments may lack a state prefix (`nnn/yyyy`). [Verify]
- Enrolment was stalled in Telangana from August 2024 until the TSHC directed it to resume (https://telanganatoday.com/telangana-hc-clears-decks-for-advocate-enrolment-sets-aside-interim-stay ; https://barandbench.com/news/litigation/plea-in-telangana-high-court-seeks-timely-enrolment-of-advocates-by-state-bar-council). [Verified via news]
- **Other numbers an advocate has:** the High Court "Advocate Code" (TSHC: numeric, up to 5 digits; APHC: separate code), used for filing and for case-status/caveat search; the Certificate of Practice number under the BCI Certificate and Place of Practice (Verification) Rules 2015; e-filing (efiling.ecourts.gov.in) registration, which uses the bar enrolment number. [TSHC code: Verified; others: Practice]
- **Do HC cause lists print enrolment numbers or codes?** No, names only (6.4). **Can you search cases by advocate code/enrolment?** TSHC: yes, by Advocate Code and by Bar Council Number (CAPTCHA). APHC: advocate-code-wise cause list yes; case status: Verify. eCourts: yes, by Bar Registration Number (CAPTCHA). [Verified as stated]

App implications: store enrolment number as free text with a parsed `{state, number, year}` (accept AP, TS, TG, none), plus per-court advocate codes (APHC code, TSHC code), plus "names as printed on cause lists" (multiple spellings, including senior counsel and the firm's other names). Match cause-list items by case number first, name variants second.

---

## 8. What the app should do: checklist

Closing flow
- [ ] "Record outcome" sheet right after a hearing: outcome enum (section 5.1), date, bench, operative text, photo/PDF of order when available.
- [ ] Branch on outcome: Loss / Win / Mixed / Neutral (withdrawn with liberty, transferred) / Criminal-specific.
- [ ] Same-day tasks: apply for certified copy; send result note to client.
- [ ] Copy tracker: application date, ready date, delivered date, file upload; recompute deadlines when dates change.

Loss
- [ ] Suggest remedies from a rules table keyed by court, case type and outcome (2.2), with special-statute override.
- [ ] Show conservative and outer deadlines; holiday roll-over using AP/TS calendars.
- [ ] Merits-opinion template; client instruction capture (decision, date, channel, evidence); no-instructions letter.
- [ ] Stay/interim protection prompt; restoration (30 days) and set-aside (30 days) flows; condonation-of-delay affidavit prompt if late.
- [ ] Criminal conviction: same-day bail/suspension prompt; appeal 30/60 days.

Win
- [ ] Collect certified copy and decree; check decree against judgment.
- [ ] Caveat lodging and 90-day renewal loop until opponent's outer deadline passes.
- [ ] Compliance tracker for writ directions (Rule 21 two months default), reminder notice, contempt prompt before 1 year.
- [ ] Execution tracker (12 years / 3 years; Government 3 months after report), recoveries, satisfaction within 30 days.
- [ ] Costs order: transmission for execution (AP Writ Rule 23).
- [ ] Criminal: s.481 bond (6 months), surety discharge, cash surety refund, passport and property return.
- [ ] Return of originals from court (O.XIII r.9) before record destruction (2 years for writ Part-II papers).

Admin
- [ ] Document return list with client acknowledgement; no withholding for fees.
- [ ] Final account and receipt; GST treatment flag.
- [ ] Closing letter template stating remaining deadlines and end of engagement.
- [ ] Retention date (default 8 years, judgments permanent) with reason; DPDP-aware deletion.
- [ ] Conflict register: all parties, counsel, related entities, permanent and searchable.
- [ ] Knowledge capture: citation-worthy flag, headnote, issues, statutes, lessons learned; client feedback.

Hearing day
- [ ] Post-hearing outcome picker with AP/TS vocabulary (6.1) and next-date entry; "not reached" one-tap.
- [ ] Cause-list ingestion (already prototyped) to pre-fill next dates; match by case number, then by advocate name variants.
- [ ] Interim-order expiry and "reserved for judgment" age alerts.
- [ ] Never automate CAPTCHA-protected lookups; offer deep links for user-run checks and manual confirmation.

Identity
- [ ] Profile: enrolment number (AP/TS/TG/none prefix), HC advocate codes (APHC, TSHC), cause-list name variants, CoP number.

## Open questions to confirm with a practising AP/TS advocate or registry
1. Writ appeal limitation in practice (Art. 117, 30 days) and whether certified-copy time is excluded when only typed copies are required (AP Writ Rule 18). Same for TSHC.
2. TSHC's current version of the Writ Proceedings Rules (Rule 21 two-month compliance, records destruction schedule).
3. Enrolment number prefixes for 2014-2018 enrolments and whether Telangana now issues `TG/` numbers.
4. APHC case-status advocate search fields; whether TSHC has launched online certified copies.
5. Exact AP/TS Civil Rules of Practice provisions for copy endorsements and return of exhibits; vakalat change/NOC rule.
6. Limitation for a victim's appeal under BNSS s.413 proviso; whether complainant leave periods under BNSS s.419(5) match CrPC s.378(5).
7. Pecuniary limits for civil first appeals (District Judge vs. HC) under the current AP and Telangana Civil Courts Acts.
8. File-retention period under the Income-tax Rules 2026 for professionals.
