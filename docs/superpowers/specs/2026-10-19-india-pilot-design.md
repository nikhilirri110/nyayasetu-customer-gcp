# India pilot: listening mode, conversational intake, client calls, cause lists

Date: 2026-10-19 · Branch: `v5-matter-os` · Pilot: advocates in Telangana and Andhra Pradesh, site `app.in.councilgpt.com` · Surfaces: web and phone app (`os-mobile/`), same behaviour on both.

## 1. Why

Pilot advocates asked for an assistant that fits a chamber's day: a client walks in, the advocate taps once and talks; Lisa listens, understands, files it to the right matter, finds what is missing and gets it from the client herself; every morning the advocate already knows which of their matters are listed, in which court hall, at which item. Lawyers do not have time to repeat themselves to software. One-shot impression is the goal.

## 2. Features (all in this release; none deferred)

### 2.1 Listening mode (hero)

- **Start in one tap**: web (Today header button "Listen", the Lisa orb menu, matter header) and phone (large "Listen" button on Today, long-press the Lisa orb, matter screen). Optional: start inside a matter (then the conversation is added to it).
- **Recording**: continuous, works with the phone locked (reuse the M20 recorder: 15 s AAC pieces, `live=1`), web uses MediaRecorder with the same chunking. Visible "Listening" bar with elapsed time, pause, stop. No responses from Lisa while listening.
- **Consent banner**: a dismissible line "Remember to take your client's consent before recording." Never blocks. Never says audio is deleted.
- **Keep everything (pilot)**: the full audio and transcript are kept as a source on the resulting matter (`origin: 'listening'`), linked to the conversation record. Nothing is deleted automatically.
- **Live transcript with speakers**: each piece is transcribed with speaker diarization (Speaker A/B/...) in Telugu, Hindi, English and code-mixed speech; Lisa then labels speakers by role from the conversation itself (who asks legal questions, who describes their problem, names used, "sir/madam" address, who mentions "my case") as **Advocate**, **Client**, or **Other** (e.g. a relative), with a confidence; the lawyer can swap labels with one tap.
- **Stop and process**: Lisa builds a conversation summary, facts, parties, dates, the matter fields (existing intake fields + court, case type, case number/CNR if said, client phone if said), and **matches existing matters and clients**:
  - score each open matter (client name, parties, counterparty, case number, court, subject) and show the best match if score >= 0.80: "This sounds like *Reddy v. State, WP 1234/2026*. Add this conversation to it?" (Add / Not this matter).
  - otherwise: "Open a new matter with this?" showing the pre-filled form (every value with the quote it came from). One tap "Open matter"; any field editable first.
- **Gaps**: after filing, Lisa lists what is missing (required intake fields + matter-type specific facts, e.g. FIR number, date of order challenged, limitation) as plain questions, each with why it matters, and offers: "Call the client to get these?" (see 2.3), or the advocate can answer by voice/text.
- Conversation records: new `conversations` collection (firm, matter?, started_by, mode listening|interactive, language(s), status recording|processing|ready|filed|failed, transcript segments [{speaker, role, start, end, text}], speakers [{label, role, confidence}], summary, extraction json, match {matter, score, reasons}, gaps [{field, question, why, answered}], audio source ids). Files stay as `sources` on the matter once filed (and as conversation files before).

### 2.2 Interactive mode (fix)

- Voice and phone Lisa no longer interview field by field. New instruction: let the advocate speak; extract everything from the narrative (`fill_new_matter` in one call with all values found), read back a two-sentence summary and only the genuinely missing required fields in one question ("I have the client as Ravi Kumar, a writ against the Revenue Department in the Telangana High Court. I still need the matter number. Shall I go with this?"); on "yes" open the matter. Also matches existing matters the same way as 2.1 before creating.
- Same behaviour from the web voice orb, the phone app voice mode and the phone line.
- The web new-matter wizard gets a "Tell Lisa about it" box (type or dictate a paragraph) that prefills the whole form in one go.

### 2.3 Lisa calls the client

- Clients get phone numbers: `clients.phone`, `clients.language` (te/hi/en, optional), `contacts.phone`; editable on the matter overview and captured from conversations.
- From the gaps panel (web and phone) or by voice ("Lisa, call the client and get these"): the advocate taps **Call client** (this tap is the approval; it is recorded in the audit trail). Lisa calls from the firm site's Plivo number (India: the Indian Plivo number) and:
  - introduces herself naturally: "Namaste, this is Lisa from Advocate <surname>'s office, calling about your <matter in plain words>. Is this a good time for two minutes?"; speaks Telugu, Hindi or English (client's language if known, else follows the client);
  - never claims to be a human; if asked whether she is a person or a computer she says honestly she is the office's automated assistant working for the advocate;
  - asks only the missing questions, one at a time, in simple words; confirms answers back briefly;
  - if the client says "call later" she asks when, confirms, and schedules a follow-up call (`phone_callbacks` with a client target); retries at most twice if unanswered, then tells the advocate;
  - never gives legal advice, never discusses other matters, never reveals anything beyond what the advocate's matter needs; ends politely.
- After the call: answers are written to the matter (fields + a "client call" source with transcript and audio kept, `origin: 'client_call'`), gaps marked answered with the quote, and Lisa notifies the advocate (push + Today item, and a call to the advocate's verified number if the advocate chose "call me with the result") with a short summary and next steps ("Ravi confirmed the order date 12 Sept 2026; limitation runs to 11 Dec. Next: draft the writ. Shall I start?").
- Telephony: Plivo India number on the India site (`PLIVO_*` for `in`), same streaming path as the existing phone line (8 kHz mu-law to the voice gateway, Gemini Live), outbound only to numbers attached to a client/contact of a matter the requesting advocate is on. Calling hours 9:00 to 20:00 IST unless the client asked for a time. Cost metered to the firm like the phone line.

### 2.4 Cause lists (Telangana and Andhra Pradesh High Courts)

- Source: the public daily cause lists (`causelist.tshc.gov.in`, `aphc.gov.in/Hcdbs`), fetched with the existing scripts (`scripts/tshc-cause-list.mjs`, `scripts/aphc-cause-list.mjs`, `scripts/cause-list-api.mjs`), moved into the engine as a module (kept HTML-parsing, strict, rate-limited 1 request/s, 25 s timeouts).
- Advocate profile: each user can add "Name as printed on cause lists" (one or more spellings) and bar enrolment number; firms can add more names (senior counsel). Matters get `court` (TSHC/APHC/other), `case_numbers[]` (e.g. `WP/1234/2026`, normalised), `cnr`.
- Schedule (India site, engine workflow tick): fetch the list for the next listed date when it is published (poll from 17:00 IST every 30 min until found, then a 07:00 IST refresh for changes and supplementary lists), all courts.
- Matching: an item matches a matter when its normalised case number equals one of the matter's case numbers, or (for advocates) one of the user's cause-list names appears in petitioner/respondent advocates (fuzzy: case-insensitive, initials and dots normalised). Name-only matches with no matter are shown as "Listed for you, not in CouncilGPT yet: add as matter?".
- Result: a hearing row (`deadlines` kind hearing, `origin: 'causelist'`, verified automatically since it is the court's own list) with court hall, item (serial) number, bench (judges), list heading/section, hybrid-hearing link text; updates the existing hearing for that date instead of duplicating; an item removed in the morning list is flagged.
- Surfaces: Today "Court today/tomorrow" card first (court hall, item no., bench, matter, parties; ordered by court and item), matter Court tab, calendar, the daily brief, push notice the evening before ("3 of your matters are listed tomorrow") and at 07:00 if the list changed.
- Captcha fallback: if a court site starts showing a captcha or blocks the server, the engine marks the source as needing a person; the web portal shows "Refresh cause list" which opens the court page in the lawyer's browser for them to solve and returns the list (proxy flow via a hosted page, same pattern as the Drive picker). Not needed today (both sites fetch without captcha, verified 2026-10-19).

### 2.5 The advocate's day on the phone

Today (India) is ordered for an advocate's day: 1. Court today (from cause lists), 2. Listen button, 3. Needs you (approvals, gaps answered by clients, calls done), 4. Lisa working/finished, 5. Tasks. Large touch targets; Telugu/Hindi/English UI labels are out of scope (English UI), content in any language.

## 3. Models

- Speech-to-text with diarization: Gemini transcription on Vertex (existing provider) prompted for speaker turns and language (te-IN, hi-IN, en-IN, code-mixed). Fallback provider: OpenAI `gpt-4o-transcribe-diarize`-class model behind the existing `TRANSCRIBE_PROVIDER` switch.
- Role labelling, matching, gap analysis, summaries: the engine's existing model routing (Claude via the configured provider).
- Live voice (interactive mode, client and advocate calls): Gemini Live (existing gateway), Telugu/Hindi/English.
- Regions: use the existing global/US endpoints now. **Backlog: move India-site processing to India-region endpoints (Vertex `asia-south1`, Bedrock/Anthropic India where available) for data residency.**

## 4. Non-goals and constraints

- Not deleting audio or transcripts (pilot). A retention control comes later (backlog).
- No consent enforcement; banner only.
- District courts (eCourts) are not scraped in this release (captcha, no public API); backlog with a browser-assisted flow.
- English UI only.
- Never use the em dash character in UI or generated text.

## 5. Acceptance (what the pilot advocate sees)

1. Tap Listen on the phone, talk with a client for 5 minutes in Telugu and English, tap Stop: within about a minute see who said what (Advocate/Client), a summary, and either "Add to <matter>?" or a pre-filled new matter; one tap files it.
2. See the missing items as plain questions; tap Call client; the client's phone rings from the Indian number, Lisa asks in Telugu, the answers appear on the matter, and the advocate gets a notification with next steps.
3. In interactive voice mode, speak one paragraph about a new case; Lisa reads back a summary and asks only for what is missing.
4. The evening before, get "2 of your matters are listed tomorrow"; Today shows court hall, item number and bench for each.
5. Everything above also works on the web portal.
