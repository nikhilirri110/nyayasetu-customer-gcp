# Discovery playbook — scope, proportionality, ESI, privilege, depositions

Discovery is where cases are won on facts and lost on process. This reference
covers how to plan it, how to fight about it, and how to prepare for the
deposition that decides it. Document forms (interrogatories, RFPs, RFAs,
notices, meet-and-confer letters) are built by `legal-document-drafting`
(`references/discovery.md`); this file is about substance and strategy.

## 1. Plan discovery from the gaps

Start from the liability and defenses matrices (`case-assessment.md`). Every
request should trace to an element you need to prove or disprove. A discovery
plan lists, per gap:

| Gap (element) | Source likely to hold it | Tool (RFP / rog / RFA / subpoena / depo) | Priority | Cost |
|---|---|---|---|---|

Sequence: written discovery and document production first, then depositions of
custodians, then the key witnesses and 30(b)(6)/corporate representative, then
experts. Confirm the scheduling order's cutoffs and the rule's numerical limits
(interrogatory counts, deposition hours) — do not assume the defaults apply
unchanged.

## 2. Scope and proportionality

The test: relevant to any party's claim or defense and proportional to the
needs of the case. The six proportionality factors:
1. importance of the issues at stake,
2. amount in controversy,
3. the parties' relative access to relevant information,
4. the parties' resources,
5. importance of the discovery in resolving the issues,
6. whether burden or expense outweighs likely benefit.

When drafting requests: tie each to a claim/defense in one clause; bound by date
range, custodians, and subject; avoid "all documents relating to" without a
subject limiter. When objecting: state the objection with specificity, say
whether responsive material is being withheld on that basis, and produce what is
not objected to. Boilerplate objections are treated as waived in many courts.

## 3. ESI

- **Preservation** starts when litigation is reasonably anticipated. Issue a
  litigation hold (contents in `forensics/references/evidence-handling.md`),
  suspend auto-deletion, and identify custodians and systems (email, chat
  platforms, mobile devices, shared drives, SaaS systems, backups).
- **ESI protocol** — negotiate early: custodians, date ranges, search terms or
  TAR, de-duplication, family relationships, production format (native for
  spreadsheets and presentations, TIFF/PDF with load files otherwise, metadata
  fields), privilege log format and timing, clawback under Rule 502(d) (get an
  order, not just an agreement).
- **Search methodology** — document it; be prepared to defend hit rates and
  sampling. See `forensics/references/ediscovery-workflow.md` for the EDRM
  stages and review protocols.
- **Spoliation** — Rule 37(e): curative measures require prejudice; adverse
  inference or dismissal requires intent to deprive. Preserve the record of
  what was asked, when, and what happened.

## 4. Privilege and work product

- Log every withheld document: date, author, recipients (with roles — note
  attorneys), type, subject matter described enough to assess the claim, and
  the privilege asserted. Categorical logs may be negotiated for voluminous
  post-complaint communications.
- Common waiver traps: copying non-lawyers who are not needed for the advice,
  forwarding to third parties, putting the advice "at issue," business advice
  from in-house counsel, and inadvertent production without a 502(d) order.
- Work product: prepared in anticipation of litigation; opinion work product
  gets near-absolute protection; fact work product is discoverable on
  substantial need. Expert drafts and most attorney-expert communications are
  protected under Rule 26(b)(4) — confirm the exceptions (compensation,
  facts/assumptions provided).

## 5. Written discovery craft

- **Interrogatories**: contention interrogatories are most useful late; identify
  witnesses, documents, and the factual basis of each claim/defense. Watch the
  numerical limit including subparts.
- **Requests for production**: define terms once, keep each request to one
  subject, specify format. Ask for the documents the other side's own witnesses
  will rely on.
- **Requests for admission**: use to authenticate documents and eliminate
  undisputed facts, not to argue; the cost-of-proof sanction is the enforcement
  tool.
- **Third-party subpoenas**: serve with reasonable time, avoid undue burden,
  coordinate with the party whose documents they are.

## 6. Meet and confer and motion practice

Keep a running log: date, participants, request numbers discussed, positions,
compromises offered. Courts read the letters; write them for the judge. Before
moving to compel: narrow the request, offer phased production, and give a
deadline. See `motion-standards.md` for the motion itself.

## 7. Deposition preparation outline

**Taking a deposition**
1. Objectives: three to five admissions you need; documents to authenticate;
   themes for summary judgment or trial impeachment.
2. Outline by topic, not chronology; each topic opens broad and funnels to the
   exact admission with the exhibit in hand.
3. Exhibits pre-marked; a binder with the deponent's prior statements.
4. Lock in: "Is there anything else?" after each topic; ask for the basis of
   every contention.
5. For 30(b)(6): serve topics with reasonable particularity; the entity must
   prepare the witness; unprepared answers bind the entity.

**Defending a deposition**
1. Prep session(s): the process, the rules (listen, pause, answer only the
   question, "I don't recall" vs "I don't know"), the documents they will see,
   the themes the other side is building.
2. Privilege instructions are the only basis to instruct not to answer (plus
   court-ordered limits or to seek a protective order); form objections should
   be concise and non-suggestive.
3. Read-and-sign and errata practice under the rule.

**After**: a summary with page/line cites for each admission, tied back to the
matrix; update the case assessment.

## 8. India notes

Discovery is narrower: Order XI CPC (discovery and inspection; expanded and
time-bound under the Commercial Courts Act with disclosure of all documents in
the party's power with the plaint/written statement — confirm current
requirements), interrogatories with leave, and evidence by affidavit under Order
XVIII Rule 4. Electronic records need certification under the Bharatiya Sakshya
Adhiniyam (previously Section 65B of the Evidence Act) — confirm the current
section for the date of the proceeding.
