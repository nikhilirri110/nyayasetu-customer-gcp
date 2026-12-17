# India pilot implementation plan

> For agentic workers: build in parallel workstreams against the contracts below. Each workstream ends with its own tests green and a short report; one combined review follows.

**Spec:** `docs/superpowers/specs/2026-10-19-india-pilot-design.md` (read it first).

## Global constraints

- Web + phone parity for every user-facing piece. Phone app: `os-mobile/` (Flutter, Riverpod, go_router; read `.superpowers/sdd/2026-10-18-os-mobile-app/screen-context.md` in the main checkout for its building blocks).
- Writes only through `/api/os/*` (`handle`, `requireUser`, `adminPb`, `audit` from `lib/os/server.ts`); reads through PocketBase rules as the user. New collections via a new migration in `infra/v5/pocketbase/pb_migrations/` (idempotent, with down migration), numbered after `1790002700`.
- Keep all audio and transcripts (pilot). Consent banner text exactly: "Remember to take your client's consent before recording." Dismissible, never blocking.
- Lisa on calls: natural introduction "this is Lisa from Advocate <surname>'s office"; never claims to be human; answers honestly if asked; no legal advice.
- Never use the em dash character in UI strings, prompts or generated text.
- Gates: `npx tsc --noEmit -p tsconfig.json` (ignore `.next/`), `npx vitest run <changed tests>`, `cd engine && npm test`, `node scripts/check-env-coverage.mjs`; phone `cd os-mobile && flutter analyze && flutter test`.
- Untracked `scripts/*cause-list*` files and the root `package.json` change belong to another session: read and copy from them, never modify or stage them.

## Contracts (shared by all workstreams)

### Data (migration `1790002800_india_pilot.js`, owned by WS1)
- `conversations`: firm rel, matter rel (optional), started_by rel users, mode select [listening, interactive], status select [recording, processing, ready, filed, failed], languages json, segments json `[{i, speaker, role, start, end, text, lang}]`, speakers json `[{label, role: advocate|client|other, name?, confidence}]`, summary text, extraction json (same shape as intake result + `court`, `case_type`, `case_numbers[]`, `client_phone`), match json `{matter, score, reasons[]}` or null, gaps json `[{id, field, question, question_client, why, answered, answer, quote, source}]`, audio json `[{source?, file, seconds}]`, files file (multi, kept), error text, timestamps. Rules: list/view firm members on the matter team (or starter while unfiled); writes via API only.
- `clients`: add `phone` text, `language` select [te, hi, en, ''], `email` text. `contacts`: add `phone` text.
- `users`: add `causelist_names` json (string[]), `enrolment_no` text.
- `matters`: add `court_code` select [TSHC, APHC, other, ''], `case_numbers` json (string[], normalised `TYPE/NUM/YEAR`).
- `causelist_items`: firm rel, date date, court_code, court_hall text, item_no text, case_number text, bench json, heading text, section text, petitioner text, respondent text, pet_advocates json, res_advocates json, hearing text, matter rel (optional), users json (matched user ids), source_sha256 text, fetched_at date. Unique index (firm, date, court_code, court_hall, item_no, case_number).
- `causelist_runs`: court_code, date, status [ok, failed, captcha], items int, error text, fetched_at.
- `client_calls`: firm, matter, client rel, contact rel?, phone, language, requested_by rel users, gaps json (ids asked), status [queued, calling, completed, no_answer, rescheduled, failed], scheduled_for date, attempts int, transcript json, answers json `[{gap_id, answer, quote}]`, summary text, audio file, plivo_call text, cost_usd number, notify_advocate select [push, call].
- `deadlines.origin` gains `causelist`; deadlines gain `item_no` text, `court_hall` text, `bench` json.

### API (owned by WS1 unless noted)
- `POST /api/os/conversations {mode, matter?}` -> `{id}`; `POST /api/os/conversations/:id/audio` multipart `audio` (+`seq`, `final`) -> `{segments_added}` (transcribe with diarization, append segments, keep file); `POST /api/os/conversations/:id/process` -> 202 (engine job: roles, extraction, match, gaps; status -> ready); `POST /api/os/conversations/:id {action:'relabel', speaker, role}` | `{action:'file', target:'existing', matter}` | `{action:'file', target:'new', fields}` -> `{matter}` | `{action:'discard'}` (marks discarded, keeps data); `GET` via PocketBase.
- `POST /api/os/intake/narrative {text, matter?}` -> intake result + match (interactive/typed prefill).
- `POST /api/os/client-calls {matter, gaps[], client?, phone?, language?, notify:'push'|'call'}` -> `{id}` (WS3); `POST /api/os/client-calls/:id {action:'cancel'|'retry'}` (WS3).
- `PATCH /api/os/clients/:id {phone, language, email}` (WS3).
- `POST /api/os/causelist/refresh {date?}` -> `{runs}`; `POST /api/os/profile/causelist {names[], enrolment_no}`; `POST /api/os/matters/:id/case-numbers {court_code, case_numbers[]}` (WS2).

### Push kinds (engine/src/workflow/push.ts)
Add `causelist` ("Your matters are listed tomorrow" / "The cause list changed"), `conversation_ready` ("Lisa has finished listening"), `client_call` ("Lisa spoke to your client" / "Lisa could not reach your client"). Links: `/m/today`, `/m/conversations/<id>`, `/m/matters/<id>?tab=overview`. Add routes for `/m/conversations/:id` on web (`lib/os/mobile-links.ts`) and phone (`os-mobile/lib/app/routes.dart`).

## Workstreams

### WS1 Conversations and conversational intake (backend + engine)
Files: migration above; `app/api/os/conversations/**`, `app/api/os/intake/narrative/route.ts`; `lib/os/transcribe.ts` (diarization: Gemini prompt for speaker turns, JSON segments with speaker labels and language; keep other providers working); `engine/src/conversation.ts` (roles, extraction via existing `runIntake` + extra fields, matter matching score 0..1 with reasons using matters/clients/parties/case numbers, gaps with advocate and client phrasing in the client's language); engine job registration; `lib/os/voice-tools.ts` `voiceInstruction` rewrite for narrative-first intake and match-before-create (and the phone line instructions in `voice/src/phone.ts` / `lib/os/phone-tools.ts` the same); push kind `conversation_ready`. Tests: diarized transcript parsing, role labelling on fixtures (en, te, code-mixed), matching threshold 0.80 (match / no match / two candidates), gaps phrasing, file existing/new, narrative prefill, voice instruction asserts no field-by-field script.

### WS2 Cause lists (engine + web)
Files: `engine/src/causelist/{tshc,aphc,index}.ts` (ported from the scripts; strict parsers; 1 req/s; timeouts), `engine/src/workflow/causelist.ts` (schedule 17:00-23:00 IST every 30 min until found, 07:00 refresh; India site only via `COUNTRY_CODE=IN` or firm setting; match by case number and advocate names; upsert hearings with `origin: 'causelist'`, verified; flag removed items; pushes), brief integration (`brief.ts`), routes listed above, web: Settings "Name on cause lists" + enrolment no., matter Court tab case numbers editor + listed items, Today "Court today / tomorrow" card (web `app/(os)/today`), calendar shows item/hall. Tests: parser fixtures (save a real TS and AP HTML page as fixtures), normaliser (`W.P.No.1234 of 2026` -> `WP/1234/2026`), name matching (initials/dots), upsert idempotency, removed-item flag, schedule windows in IST.

### WS3 Client calls (backend + voice gateway)
Files: `lib/os/phone/server.ts` (outbound to a client target, India Plivo config, calling hours, scope checks), `app/api/phone/*` (answer/hangup for client calls), `voice/src/phone.ts` (client-call session: own instruction, language, asks only listed gaps, reschedule tool, write answers tool), `app/api/os/client-calls/**`, `app/api/os/clients/[id]/route.ts`, follow-up sweeper (reuse `phone_callbacks` sweep), result write-back to matter (source with transcript + audio kept, gaps answered), advocate notification (push `client_call`; optional call to advocate using existing call-back), audit events. Env: India `PLIVO_*` already optional for `in` in `deploy/env.schema`. Tests: scope (cannot call a number not on the advocate's matter), calling hours, reschedule, two retries then notify, answers write-back, instruction contains the honest-introduction rule and no human-claim.

### WS4 Web UI
Files: `components/os/listening/*` (start button, recording bar with consent banner, live transcript with speaker chips and role swap, processing state, result: summary, match card "Add to <matter>?" / new-matter prefilled form with quotes, gaps panel with "Call client", client phone entry), `app/(os)/conversations/[id]/page.tsx`, Today button + orb menu + matter header entry, wizard "Tell Lisa about it" narrative box, client-call status on the matter overview. Uses WS1/WS3 APIs.

### WS5 Phone app
Files: `os-mobile/lib/features/listening/*` (same as WS4, using the M20 recorder for chunks and background audio), `/conversations/:id` route, Today India order with "Court today" card and big Listen button, long-press orb "Listen", matter header Listen, gaps + Call client, client phone edit, Settings "Name on cause lists" + enrolment no., matter Court tab case numbers + cause-list items, push kinds routing. Uses the same APIs.

## Order
WS1, WS2, WS3 start in parallel (backend). WS4 and WS5 start in parallel once WS1's API is merged (they can scaffold against the contract earlier). One combined review, one fix wave, one end-to-end pass (web on the local stack + phone on the simulator), then deploy India first.

## Facts fixed after the plan (2026-10-19)
- India Plivo number: **+91 80 6552 3333** (voice only, no SMS), Plivo application `councilgpt-in-phone` (answer/hangup at app.in). `PLIVO_*` set in app.in `.env.prod`. Account is a free trial with low credit: trial accounts may only reach verified numbers; recharge before the pilot.
- Voice only: every code or verification goes by voice call (already the pattern). WS3 must make phone-number verification accept +91 on the India site (today it rejects anything but +1) and use Indian calling hours.
- Cause-list scripts verified live 2026-10-19: TSHC 24 courts, APHC 29 courts, no captcha.
