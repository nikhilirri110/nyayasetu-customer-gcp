# E-discovery workflow — EDRM stages, proportionality, search and TAR, review, production

## 1. Stages (EDRM) and what each must produce

| Stage | Output that survives scrutiny |
|---|---|
| Information governance | retention schedules, system inventory, data map — reduces volume before a case exists |
| Identification | custodian list with roles and date ranges; system list; custodian questionnaires |
| Preservation | hold notices, IT suspension confirmations, acknowledgments (see `evidence-handling.md`) |
| Collection | collection log with methods, hashes, volumes per source; chain of custody |
| Processing | de-NISTing, de-duplication (global vs custodian), family grouping, exception reports (encrypted, corrupt, unsupported files), metadata extraction, time-zone normalization |
| Review | search/TAR protocol, coding manual, QC results, privilege screens |
| Analysis | timelines, communication maps, key-document sets |
| Production | production log, load files, Bates ranges, privilege log, redaction log |
| Presentation | authenticated exhibits (FRE 901/902), demonstratives |

Keep a single "discovery defensibility binder": every protocol, decision,
sample result, and deviation, dated. Courts decide reasonableness on the
record you kept.

## 2. Proportionality decisions to document

Which custodians (and why others are excluded), date ranges, sources
excluded as duplicative or inaccessible (backups, legacy systems — with
cost/burden estimates), search methodology, phased approach (key custodians
first), and cost-shifting requests. Tie each decision to the six Rule
26(b)(1) factors. Offer a phased protocol before a fight; courts favor the
party that proposed a reasonable, measurable plan.

## 3. ESI protocol — negotiable terms

Custodians and sources; date range; de-duplication method; search terms or
TAR (and whether the other side may see the terms/seed sets); handling of
families, embedded objects, hyperlinked "modern attachments"; databases and
structured data (report-based production); mobile and chat data (threaded
export format, participants, date ranges); production format (see §6);
metadata fields; privilege log format, timing, and categorical logging;
redaction rules (privilege, PII, non-responsive within families); Rule
502(d) clawback order; confidentiality designations; timing and rolling
production schedule; dispute escalation.

## 4. Search-term protocol

1. Draft terms from the claims/defenses, custodian interviews, and the
   documents already known; include code names, product names, and
   misspellings; use proximity and wildcards deliberately.
2. Test before proposing: hit counts per term, unique hits, families
   included; sample high-hit terms for precision; revise overbroad terms
   (single common words, party names alone).
3. Exchange terms with hit reports; negotiate with data, not adjectives.
4. Document final terms, the syntax (platform-specific), and the date run.
5. Sample the null set (documents with no hits) to estimate recall; keep the
   results.

## 5. Technology-assisted review (TAR) protocol

- Choose the workflow (continuous active learning is the current norm);
  define the responsiveness standard in a coding manual with examples.
- Training: subject-matter reviewers, consistent coding, conflict
  resolution.
- Validation: a statistically sound sample of the un-reviewed population to
  estimate recall and precision at the stopping point; document the target
  (commonly around 75% recall or higher is argued as reasonable — the number
  is negotiated, not fixed) and the confidence level.
- Disclosure: what to share with opposing counsel (the protocol and
  validation results, typically not the seed documents' coding).
- Privilege still requires a separate screen; TAR does not find privilege
  reliably.

## 6. Review mechanics and QC

- Coding layout: responsive/non-responsive, privilege (attorney-client, work
  product), confidentiality tier, issue tags, hot documents, redaction needed,
  technical issue.
- Privilege screen: attorney names and domains, law-firm terms, in-house
  counsel roles; second-level review for privilege calls; log entries drafted
  at coding time.
- QC: second-pass sampling of each reviewer's coding, conflict reports,
  family-consistency checks, near-duplicate propagation with review.
- Redaction: apply to images with text-layer regeneration; log every
  redaction with a basis.

## 7. Production formats (state in the protocol)

- **Images**: single-page TIFF (or PDF) with document-level extracted text
  and load files (DAT/OPT or platform equivalent); Bates and confidentiality
  stamps; color where meaningful.
- **Native**: spreadsheets, presentations, audio/video, CAD, databases as
  reports; produce with a slip-sheet bearing the Bates number.
- **Metadata fields**: BegBates/EndBates, family ranges, custodian, all
  custodians, file name, path, author, dates (created/modified/sent/
  received), from/to/cc/bcc, subject, hash, confidentiality, redaction flag,
  native link, text link.
- **Chat/messaging**: threaded conversations with participants, timestamps,
  reactions and attachments; define the conversation unit (24-hour window or
  thread).
- **Hyperlinked documents**: state whether linked files are produced as
  families (contested; agree early).
- Production log: date, volume name, Bates range, format, media, encryption.

## 8. Cost control levers

Custodian and date-range phasing; email threading and near-dupe suppression;
TAR over linear review; managed-review teams with clear manuals; early case
assessment on the key custodians before committing to the full plan; agreed
categorical privilege logs for post-complaint communications.

## 9. India notes

Discovery is party-driven and narrower (Order XI CPC; Commercial Courts Act
disclosure duties); "e-discovery" typically means producing electronic
records with the statutory certificate (Bharatiya Sakshya Adhiniyam — confirm
section) and forensic imaging by notified examiners where authenticity is
contested. Arbitrations frequently adopt IBA Rules on the Taking of Evidence
for document production — check the procedural order.
