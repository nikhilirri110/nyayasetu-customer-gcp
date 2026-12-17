# Evidence handling — preservation, litigation hold, chain of custody, spoliation

## 1. When the duty to preserve arises

The duty attaches when litigation is *reasonably anticipated* — often before a
complaint: a demand letter, a credible threat, a regulator's inquiry, an
internal report of serious misconduct, a decision to sue. Document the trigger
date; it is the first fact every spoliation motion examines. Contractual and
regulatory retention duties run independently of litigation.

## 2. Litigation hold notice — contents

Send in writing from counsel (privileged when it reflects legal advice; the
fact of the hold and its recipients are usually discoverable). Include:

1. **Why** — the matter in one neutral sentence; no admissions.
2. **Scope** — subject matters, date range, the parties and projects involved;
   examples of relevant document types.
3. **What "documents" means** — all forms: email, chat and messaging (Slack,
   Teams, SMS, WhatsApp, Signal — including personal devices used for work),
   documents and spreadsheets, cloud drives, databases and SaaS records, voicemail,
   calendars, paper, photos, and drafts.
4. **What to do** — do not delete, alter, or move; suspend auto-delete and
   ephemeral-messaging settings; do not create new "summaries" of the events
   for non-lawyers; route questions to counsel.
5. **What not to do** — no self-collection into new folders that changes
   metadata, no forwarding to personal accounts, no discussing the matter in
   writing beyond counsel.
6. **Acknowledgment** — signed/clicked confirmation with a deadline; track
   non-responders.
7. **Duration** — until released in writing by counsel; reminders on a set
   cadence (quarterly is common).

Parallel steps: a separate IT/records instruction to suspend retention
policies, preserve backups in rotation, image departing custodians' devices,
and disable account deletion on offboarding; a custodian questionnaire
(systems used, devices, personal accounts, paper files, others who may have
relevant material); a preservation letter to opposing parties and relevant
third parties (cloud providers, former employees, vendors).

## 3. Sources checklist

Corporate email and archives; collaboration platforms and their retention
settings; mobile devices (corporate and BYOD — messaging apps, photos, call
logs); laptops/desktops; shared drives and cloud storage; SaaS business
systems (CRM, ERP, HR, ticketing, code repositories, design tools); databases
and structured data (with a plan for reasonable exports rather than whole
systems); backups and snapshots; physical documents; social media; voicemail
and call recordings; access logs, badge records, and security-system video
(short retention — act first); vendor-held data.

## 4. Chain of custody

Every item collected for contested use should carry a record that answers who
had it, when, where, and what was done to it, from collection to presentation.

| Field | Content |
|---|---|
| Item ID | unique identifier |
| Description | device/account/file set, make/model/serial, owner/custodian |
| Source location | physical or logical location at collection |
| Collected by / date-time / method | forensic image (tool, version, write-blocker) or logical/targeted collection; hash values (MD5/SHA-256) of source and image |
| Transfers | each handoff: from, to, date-time, purpose, signature |
| Storage | location, access controls, evidence-locker log |
| Analysis actions | tool, version, what was done, by whom, when; working copies vs original |
| Return/disposition | date and recipient |

Verify hashes at every transfer and before analysis; keep originals unaltered;
work on verified copies. For cloud sources, capture the export method,
account, date range, and provider-generated integrity data; screenshots are a
last resort and should be accompanied by a declaration.

## 5. Collection principles

- Qualified personnel (in-house forensic team or vendor) for anything
  contested; counsel-directed to preserve privilege over the work product.
- Choose the method by proportionality: full forensic images for key
  custodians' devices where deletion or timeline questions matter; targeted
  logical collections for routine custodians; API-based exports for SaaS and
  messaging; database queries with documented parameters.
- Preserve metadata (system and application); record time-zone settings.
- Log every deviation from the plan and why.

## 6. Spoliation analysis (Rule 37(e) structure)

1. Was the ESI required to be preserved (duty attached, within scope)?
2. Was it lost because a party failed to take reasonable steps?
3. Can it be restored or replaced from another source (backups, other
   custodians, the other side)?
4. If not: is there prejudice → curative measures no greater than necessary
   (additional discovery, evidence preclusion, jury instruction about the
   loss). Only on a finding of intent to deprive → adverse-inference
   instruction, dismissal, or default.

For non-ESI evidence, the court's inherent authority and state law apply.
Build the record either way: what existed, what was asked, what happened,
when, and the paper trail of preservation efforts (hold notices, IT tickets,
acknowledgments). Verify current authority through `legal-research` before
briefing.

## 7. Internal investigations — evidence discipline

Upjohn warnings at each interview (counsel represents the company; privilege
belongs to the company); interview memoranda written as counsel's mental
impressions rather than transcripts; segregated investigation workspace;
limited distribution of findings; decisions about waiver (regulators,
auditors) made deliberately. Preserve the investigators' own materials.

## 8. India notes

Electronic records are admissible with the certificate required under the
Bharatiya Sakshya Adhiniyam 2023 (formerly Section 65B(4) Evidence Act) —
identify the computer/device, the person in lawful control, and the manner of
production; obtain it at collection time, not at trial. Seizure and hashing
procedures in criminal matters follow the BNSS provisions and CERT-In/state
forensic lab practice — confirm the current sections.
