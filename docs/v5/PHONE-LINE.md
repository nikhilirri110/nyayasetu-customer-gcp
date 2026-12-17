# Phone line

Lawyers call one shared number from their verified mobile and talk to Lisa. US site: **+1 (435) 266-6669** (Plivo, application `councilgpt-us-phone`).

## How a call flows

1. Plivo POSTs `https://<DOMAIN>/api/phone/answer` (signed, V3) before answering.
2. The app admits only a verified number of an active lawyer whose firm has Lisa voice on, is not suspended, has AI budget left, is not already on a call, and is under the platform cap (`PHONE_MAX_CALLS`). Anything else gets `<Hangup reason="rejected"/>`, which Plivo does not bill.
3. Admitted calls stream 8 kHz mu-law to `wss://<DOMAIN>/voice/phone?t=<single-use ticket>` (the voice gateway). The gateway relays to Gemini Live and runs every tool through `POST /api/os/phone/gateway` (signed with `VOICE_SECRET`).
4. Inbound calls start locked: Lisa asks for the phone PIN before any matter data or action. Five wrong PINs in an hour block unlocking. Call backs to the verified number are trusted.
5. After hang up, the app's 15 s sweep charges model + Plivo cost once as a `model.call` event (so it counts against the firm's AI budget) and meters `phone_seconds`.

Tools: status, matters, deadlines, approvals (read only), issues, document search, ask Lisa (hold, or call back when the answer is ready), work product, draft, email me (own address only), start objective (plan still approved in the app), build graph, call back, end call. Nothing is approved, sent to others, filed or deleted by phone.

Numbers are proven by a voice call that reads a 6-digit code (Settings, Phone line). Plivo Verify (SMS) needs an Enterprise plan, so it is not used.

Numbers are verified per site: +1 on the US site, +91 on the India site (`phoneForCountry` in `lib/os/phone/plivo.ts`; `GET /api/os/phone` returns `country` and `dial` for the form).

## Lisa calls a client

India site line: **+91 80 6552 3333** (Plivo application `councilgpt-in-phone`, voice only). The advocate taps **Call client** on a matter's open questions (`POST /api/os/client-calls`); that tap is the approval and is audited (`client_call.requested`).

- Scope: only a number saved on the matter's client (`clients.phone`) or a client-side contact of the matter (`contacts.phone`, role client/other), in the site's country, for a matter the advocate is on and not walled from. Checked on the request and again before every dial.
- Hours: 09:00 to 20:00 IST. A request outside them waits for 09:00; a time the client chose on a call ("call me at 8:30 tonight") is kept as given (`status: rescheduled`).
- The 15 s sweep dials due `client_calls` rows from the site's line (`/api/phone/client/:id` answer, `/api/phone/client/:id/hangup`), with voicemail detection (voicemail is hung up on, never spoken to).
- The call streams to the gateway like the lawyer's line; the app answers `start` with `kind: 'client'` and only what the call needs (client name, "Advocate <surname>", the matter in words, the approved questions). Persona and tools: `lib/os/client-call-voice.ts` (`record_answer`, `reschedule_call`, `end_call`). Lisa introduces herself as "Lisa from Advocate <surname>'s office", never claims to be a person, gives no legal advice and says nothing about other matters.
- No answer: two more tries two hours apart (inside hours), then `no_answer` and the advocate is told.
- After the call: a "client call" source on the matter (`origin: client_call`, transcript with the client's own words), the gateway's recording kept on the call (`client_calls.audio`, appended, never deleted), the conversation's gaps marked answered with the quote, a CNR written to the matter. Push `client_call` to the advocate (engine), and a call to their verified number with the summary if they chose `notify: 'call'`.
- Cost: each leg is settled like the lawyer's line (`model.call`, against the matter) and summed on `client_calls.cost_usd`.
- `POST /api/os/client-calls/:id {action: 'cancel'|'retry'}`; `PATCH /api/os/clients/:id {phone, language, email}`.

## Configuration

App (`.env.prod`): `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`, `PLIVO_NUMBER`; optional `PHONE_MAX_CALLS` (4), `PHONE_MAX_CALL_MIN` (30), `PHONE_HOURLY_USD` (2), `PHONE_*_USD_PER_MIN`. The line is off unless the first three are set.
Gateway: `PHONE_APP_URL` (compose sets `http://app:3000`), `PHONE_LIVE_INPUT_USD_PER_M` / `PHONE_LIVE_OUTPUT_USD_PER_M` for metering.

Plivo application: answer `https://<DOMAIN>/api/phone/answer` (POST), hangup `https://<DOMAIN>/api/phone/hangup` (POST). CNAM lookup off. Calls the line places (call backs, codes, client calls) carry their own answer and hangup URLs.

## Notes

- Trial Plivo accounts only reach verified caller IDs. Recharge before anyone else uses the line.
- On the lawyer's line no audio, transcript or tool content is stored or logged. Calls to clients keep transcript and audio on the matter by design. Logs carry call ids, durations, counts and cost only.
- Tickets and the used-nonce list are in memory: one app and one gateway process.
