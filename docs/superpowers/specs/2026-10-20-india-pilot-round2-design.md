# India pilot, round 2: advocate identity, case journey, evening updates, notes, closing, court portals

Date: 2026-10-20 · Branch: `v5-matter-os` · Site: `app.in.councilgpt.com` first · Surfaces: web and phone (`os-mobile/`), same behaviour on both. The user chose to skip mockups and test the build directly.

Research this design rests on (read before building):
- `docs/research/2026-10-20-india-case-closing.md` (how cases end in AP/TS, limitation table, win/loss follow-ups, identity numbers, hearing outcomes)
- `docs/research/2026-10-20-india-efiling-and-practice.md` (e-filing portals, how advocates work, cloud browsers)

## 1. Why

Pilot advocates in Telangana and Andhra Pradesh want the app to follow a case's whole life the way they already do in a paper diary: when it came in, every hearing and what happened, the next date, the notes and evidence they gathered, and how it ended. They do not have time to repeat themselves, they want to see what is going on, and their attention comes from push notifications (phone calls are a last resort; many dislike them). Anything the app does on a real court site or a real document must be acknowledged by the advocate first: generative AI can be wrong, and the acknowledgement is the firm's protection.

## 2. Principles (apply to every part)

1. **Web and phone parity.** Everything below works on both. The phone is the primary device for evening updates and captures.
2. **Push first.** Every "Lisa needs you" moment is a push with a deep link to the exact screen. Phone calls only when the advocate turned on "call me" for that kind.
3. **Hard-stop acknowledgement** before any action on a real site or a real document (section 9): no acknowledgement, no action. Recorded with who, when, exactly what (hash), and a screenshot or copy.
4. **Visible.** The advocate can always see what Lisa is doing (live browser view, step log, timeline) and what she found (with its source).
5. **Confirm before trust.** Anything Lisa matched by guess (a name on a cause list, a case on a court site, an outcome she read) is shown as a suggestion until the advocate confirms it; once confirmed it is treated as certain.
6. AP and Telangana first; nothing hard-coded so other states cannot be added later (court and rule tables are data).
7. Never use the em dash character in UI or generated text. English UI; content in any language.

## 3. Advocate identity (onboarding)

- **When:** on the India site, the first time an advocate signs in (web or phone) after accepting an invitation, and from Settings at any time. Skippable ("Later"), never blocking; Today keeps a gentle card until it is done.
- **What we collect** (all optional, all editable):
  - **Name as printed on cause lists**: one or more spellings. We prefill suggestions from the profile name (both orders, initials form, e.g. "Hemanth Kumar T", "T. Hemanth Kumar", "T.H. Kumar").
  - **Identity numbers**, any format, each with a kind: Bar Council enrolment number (AP, TS, TG prefixes or none, e.g. `TS/1234/2015`), Telangana High Court advocate code, AP High Court advocate code, other (free text with a label). Stored as entered plus a normalised form (upper case, separators unified to `/`, leading zeros kept), so `ts 1234 2015`, `TS-1234-2015` and `TS/1234/2015` are one number.
  - **Courts I practise in** (primary first): Telangana High Court, AP High Court, and district courts (pick from a list per district; free text allowed). These decide which cause lists and portals come first.
  - Mobile number for court portals (optional; used only to show the advocate which number OTPs go to).
- Firm admins can add senior counsel names for the firm (exists).

## 4. Cause-list matching with confirmation

- Matching order: (1) case number on a matter (certain), (2) an **exact printed name the advocate has confirmed** (certain), (3) **fuzzy name match** (suggestion only).
- Fuzzy matcher must handle: honorifics anywhere (SRI, SMT, DR, MS, MR, KUM, ADVOCATE...), reordered names (surname first or last), joined vs spaced names ("VenkataRamana" = "Venkata Ramana"), initials vs full words both ways ("K.V.R. Rao" ~ "Kota Venkata Ramana Rao"), dots and spacing ("K.V.Ramana", "K V Ramana", "KV Ramana"), an extra or missing middle name, role suffixes ("(R2)", "(GP)"), and common transliteration variants of the same name (e.g. Venkata/Venkat, Lakshmi/Laxmi, Srinivas/Srinivasa) with a lower score. Each match carries a score 0..1 and the printed string.
- **Confirmation:** a fuzzy match produces "Is this you?" showing the exact printed name, the court, hall, item and parties. Yes: that exact printed string is saved to the advocate's confirmed names and all future items with it match with certainty; the item is linked to the matter if the case number is on one, otherwise "Add as matter". No: the string is saved as "not me" and never asked again. One push in the evening window for all new suggestions ("3 cause-list entries may be yours"), and a Today card.
- **Case confirmation:** an item matched by name to a case number not on any matter offers "This is my case" (opens a matter with the case number, court, parties prefilled; the advocate confirms) or "Add to <existing matter>" (adds the case number to it).

## 5. Case journey (timeline)

The life of a case in order, not the audit log. One vertical journey per matter, past and future, on web (matter tab "Journey", also a strip on the matter overview) and phone (matter tab "Journey").

- **Events** (each with date, title, one-line detail, who or what it came from, links to the source, note, document or hearing): matter opened (and from what: conversation, intake, phone), conversation recorded/filed, client call (asked, answered), filing made (from the court portal flow or recorded by hand), each hearing listed (from cause list: court hall, item, bench) and its **outcome** (section 6), adjournment or next date, interim order, counter or document filed, judgment or final order (with outcome), appeal or review deadline set, decree execution, closing and reopening. Also important notes the advocate pins to the journey.
- **Sources of events:** created automatically from existing records (matters, conversations, client calls, deadlines with origin causelist, hearing notes, closure) and from new writes (hearing updates, portal actions, outcomes). A one-time backfill builds journeys for existing matters.
- **Next date is always on top:** "Next: 24 Oct, Court Hall 21, item 14" or "No next date. Add it".
- **Court events:** when the cause list shows the case on a date, that hearing appears; when a listed item disappears from the morning list, the journey shows "Not in today's final list: possibly adjourned. Confirm?" (suggestion until the advocate confirms or records the outcome). Events from court sites read through the cloud browser (section 10) follow the same rule: suggestion until confirmed, unless the advocate ran the lookup himself and confirmed the result.
- Everything editable by the advocate (date, outcome, text) with history kept.

## 6. Evening hearing update (what happened today)

- **Push**, on each day a matter of the advocate had a hearing (deadline kind hearing on that date, or a confirmed cause-list item): at **18:30 local time** (India site: IST), "How did <matter short name> go today? Add the next date." One push per advocate per day listing all hearings if more than one ("2 hearings today: add what happened"). If nothing is recorded by **09:00 next day**, one reminder. Quiet after that (Today card stays).
- **Hearing update screen** (web and phone, opened by the push): one hearing at a time, swipe to the next.
  - Outcome chips (one or more): Adjourned, Heard (part-heard), Reserved for orders, Interim order granted, Interim order refused, Notice issued, Counter / reply filed, Listed for final hearing, Disposed / judgment, Not reached, Other.
  - Next date (date picker, with "Not given yet"), and optional court hall/item if known.
  - What happened: rich notes (section 7) with photos (camera), documents, and voice dictation (Telugu/Hindi/English spoken, saved as text and the audio kept).
  - "Ideas for the case": a separate rich note for the advocate's own thinking (law to use, evidence to collect, arguments), marked as a research note so Lisa can use it later ("Ask Lisa to research this" button queues a research objective, which follows the normal plan approval).
  - Save: writes the journey events, marks the hearing deadline met, creates the next hearing deadline (verified, origin hearing_update), and lets Lisa propose tasks from the notes (existing hearing-note extraction, which already proposes next steps; proposals still need approval).
  - A junior or clerk on the matter team can record it; the journey shows who.
- If the outcome is **Disposed / judgment**, the screen continues into the closing flow (section 8).

## 7. Case notes (rich)

- Per matter, many notes, newest first, searchable, pinnable to the journey. Kinds: note, hearing note, research idea.
- **Rich text** (headings, bold, italic, lists, checklists, links, quotes) with **images inline** and **files attached** (any type the matter accepts, same size limits as sources). **Paste anything**: pasting an image or a file attaches it; pasting text keeps simple formatting.
- Stored as Markdown (with attachment references) plus the attachment files on the note record, so web and phone edit the same thing. Web: the existing Tiptap editor with an image node and markdown in/out. Phone: a native rich editor (builder's choice of package, WYSIWYG, markdown round trip, inline images, photo/camera/file/scan attach, paste).
- Notes are part of the matter's sources for Lisa (she can read them when answering or drafting), labelled as the advocate's notes.
- Existing hearing notes stay readable and appear in the notes list as hearing notes.

## 8. Closing: won, lost, and everything in between

Built on the existing closure checklist (keep it), adding a structured outcome and the follow-ups that matter in AP/TS. All limitation numbers live in a rules table (data, versioned) with the source for each rule, and every date Lisa computes is shown as "Lisa's calculation, check before relying on it" until the advocate confirms it.

- **Record the result** (from the evening update or the matter's Court tab): disposal type (allowed, partly allowed, dismissed, dismissed for default, withdrawn, settled or compromised, Lok Adalat award, disposed of with directions, acquittal, conviction, discharge, quashed, abated, transferred), date of judgment or order, court, judge or bench, our side (petitioner/respondent, appellant/respondent, accused/complainant), and from the client's point of view: **won, lost, partly won, neither**. Upload the order or judgment (or let Lisa read it from the court site later).
- **Certified copy tracker:** applied on, ready on, received on. Drives the deadline exclusion.
- **If lost or partly lost:** Lisa lists the remedies that fit the court and case type (appeal, writ appeal, review, revision, restoration, SLP; criminal appeal), each with its limitation period and two dates: the **safe date** (no copy time excluded) and the **outer date** (with copy time excluded), holidays rolled to the next working day where the rule says so. Deadlines are created on the matter (verified only when the advocate confirms each). A **client advice** step: Lisa drafts a short note to the client on the options (approval needed before anything is sent), and the advocate records the client's instruction (appeal / do not appeal / undecided) with a date; "do not appeal" asks the advocate to acknowledge (section 9) before the deadline reminders stop. For a criminal conviction: bail pending appeal and suspension of sentence prompts.
- **If won or partly won:** follow-ups offered (each one a tap to set up): caveat against the other side's appeal (90-day validity, renewal reminder), government compliance watch for writs (2 months from receipt of the order unless the order says otherwise; then contempt within 1 year), decree execution (12 years; 3 for a mandatory injunction) and costs, release of property or discharge of sureties (criminal), collect original documents before records are destroyed (about 2 years after disposal for writ papers where no appeal).
- **Capture for the firm:** final outcome, key reasons in two lines, the judgment (as a source), what worked and what did not (lessons, from the existing closure report job), whether it is worth keeping as a precedent (knowledge card exists), client feedback (one question by push to the advocate to record what the client said).
- **Administrative close** (existing manual checks): original documents returned, fees settled, closing letter, vakalat discharge if relevant.
- The matter shows "Closed on <date>: <won/lost...>" on the journey, with open follow-ups (e.g. execution) keeping their own reminders even after closing.

## 9. Acknowledgement (hard stop)

- Any action on a **real external site** (submit a form, upload a document, pay a fee, sign, agree to terms, send a message) or on a **real document** going out (filing, letter to the court or the other side) needs an acknowledgement first. Without it Lisa stops; there is no "remember my choice".
- The acknowledgement sheet shows exactly what will happen: the site, the action, the fields and values Lisa will submit, the documents (name, pages, size, and a preview link), the fee if any, and a screenshot of the page as it is. The advocate ticks one box with this text (exact): "I have checked this and I want CouncilGPT to proceed. I understand Lisa can make mistakes and I am responsible for what is filed." and taps "Proceed". Cancel stops the action.
- Recorded: who, when, device, the text acknowledged, a hash of the payload (fields and document hashes), and the screenshot; shown in the matter's journey for filings and in the audit trail always. If anything changes after acknowledgement (a field, a document), a new acknowledgement is needed.
- Works from the phone (push "Lisa needs your OK to submit the filing on the Telangana High Court site").

## 10. Court portals in a cloud browser

- Use the **existing cloud browser** (`browser/` service: headed Chrome on our server, one persistent profile per matter or lawyer, live view, take over, CAPTCHA hand-off, policy that already stops on submit/pay/sign). Nothing runs on the advocate's laptop. Turn it on for the India site (needs the deploy step and the egress firewall, done at deploy time with the user's OK).
- **Portals** (a registry, data not code): Telangana High Court (case status, cause list by advocate code, e-filing), AP High Court (case status, advocate-code cause list, e-filing), eCourts e-filing for district courts (efiling.ecourts.gov.in), eCourts case status, and the payment site for e-court fees. Each with its URLs, what it is for, what needs the advocate (login OTP, Aadhaar eSign OTP, CAPTCHA, payment), and the courts it serves. Primary courts from the advocate's profile come first.
- **From a matter:** "Court portals" shows the portals for the matter's court. Actions:
  - **Check case status** (read only): Lisa opens the status page with the case number filled in; CAPTCHA goes to the advocate; she reads the result (next date, last order, stage) and offers it as suggested journey events to confirm.
  - **File online**: Lisa opens the e-filing portal in the matter's browser profile (the advocate stays logged in between sessions), fills what she can from the matter (parties, case type, advocate details), attaches documents the advocate picked from the matter, and stops for the advocate at login OTP, eSign OTP, CAPTCHA, and before every submit, upload, payment or agreement (acknowledgement, section 9). The filing number she sees at the end is recorded on the matter and the journey.
- **CAPTCHA / OTP:** push "Lisa needs you on the Telangana High Court site" opening the live view; the advocate solves it on web **or phone** (the phone live view must allow taking over: tap to click, a text field to type, scroll), then hands back. Lisa never tries to solve or bypass a CAPTCHA.
- **Visible:** the live view is on the matter page while a session runs; every step is in the step log with a screenshot; the advocate can stop at any time.

## 11. Push kinds (new)

`hearing_update` (evening question and morning reminder), `causelist_confirm` (is this you / is this your case), `browser_needs_you` (existing `browser` kind may be reused), `ack_needed` (acknowledgement waiting), `deadline` (existing; now also appeal and follow-up deadlines), `closing_followup`. Content-free payloads as today (kind and link), deep links to the exact screen on web and phone.

## 12. Non-goals now

- Scraping court sites on a schedule behind CAPTCHAs (only advocate-run lookups).
- Automatic filing without the advocate present.
- States other than AP and Telangana (but the data model and rule tables allow them).
- Billing and fee collection beyond the existing "fees settled" check.

## 13. Calls made without the user (check these)

- Cloud browser: our existing self-hosted browser instead of Steel (same behaviour: cloud only, live view, take over, CAPTCHA hand-off; keeps court data on our India server; no new vendor). Steel can be added later behind the same interface.
- Evening push at 18:30 IST and one morning reminder at 09:00.
- Notes stored as Markdown with attachments so web and phone edit the same note.
- Limitation rules from the research file; each computed date marked as Lisa's calculation until the advocate confirms it.
- Identity numbers kept in any format with a normalised copy for matching.
