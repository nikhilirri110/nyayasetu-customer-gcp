# Lisa voice and Bedrock inference: implementation plan

Status: draft for review, 2026-09-29. Source brief: `CouncilGPT_AWS_Bedrock_Voice_Enhancement_Plan.md` (other agent), refined against the v5 code and current Google/AWS docs.

Two outcomes:

1. **Bedrock as the production inference layer**, with a model per kind of work so cost drops without losing quality.
2. **The Lisa pet**: a floating voice agent (bottom right) that talks naturally in English, Telugu or Hindi, and drives the real app through tools: open pages, start a matter, fill the form, ask for documents, run objectives, answer questions.

The live voice model is only the conversational layer. Legal reasoning stays in the engine (Claude on Bedrock, prompt cached). No new agent framework.

---

## 0. Access (done before any code)

| Item | State |
|---|---|
| GCP project `lisa-councilgpt` (billing on, Vertex AI API on) | ready |
| Service account `lisa-voice@lisa-councilgpt` with `roles/aiplatform.user` only; key in `.secrets/gcp-lisa-voice.json` (git-ignored) | ready, tested (generateContent 200, `gemini-3.8-live` GA visible) |
| Vertex in-memory cache (`cacheConfig.disableCache`) | still ON. Owner decided to leave it for now. Must be set before real client data (see section 5). |
| AWS IAM user `councilgpt-bedrock` + inline policy `CouncilGPTBedrockInvoke` (invoke, bidirectional stream for Nova Sonic, mantle inference, list/get, marketplace subscribe for first-use enablement, explicit deny on `global.*` profiles) | created |
| Access key for `councilgpt-bedrock` | owner creates it in the console, then `aws configure --profile councilgpt-bedrock` |
| Anthropic use-case form on the AWS account | already on file |
| Bedrock account data retention | `inherit` in us-east-1 and ap-south-1. Target `none` (decision pending, see section 5). |
| Marketplace models enabled | after the key exists: one tiny invoke per model enables it (first call accepts the EULA) |

---

## 1. Deployment profiles (US / IN)

One codebase; `COUNCILGPT_JURISDICTION=US|IN` picks a profile file (`engine/src/profiles/us.ts`, `in.ts`) at boot. A profile holds: AWS region, the model per role, the allowed-model list, the voice provider and region, the legal research provider, and prompt variants. Nothing in application code names a model.

### Model routing per role

Owner decision (2026-09-29): frontier models only. No Haiku, no Sonnet, no open-weight models.

| Role (engine `config.models`) | Work | US profile (us-east-1) | IN profile (ap-south-1) |
|---|---|---|---|
| review, chat, fast (default) | default legal work, chat, review, extraction | GPT-6.1 Sol `us.openai.gpt-6.1-sol` | GPT-6.1 Sol `global.openai.gpt-6.1-sol` (temporary, see backlog) |
| planner, drafting, council (escalated) | plans, memos, high-severity review | Claude Opus 5.5 `us.anthropic.claude-opus-5-5` | Claude Opus 5.5 `global.anthropic.claude-opus-5-5` (temporary) |
| Council pair | two model families on escalated issues | Opus 5.5 + GPT-6.1 Sol | same |
| voice | conversational layer only | Gemini 3.8 Live, `us-central1` | Gemini 3.8 Live, `us-central1` (no India region exists) |
| voice fallback | same | Nova 2 Sonic `amazon.nova-2-sonic-v1:0`, us-east-1 | Nova 2 Sonic, us-east-1 (not offered in ap-south-1) |

Notes:
- The US profile refuses any `global.` model. The IN profile allows `global.` for these two models only, by explicit allowlist, until in-region options exist.
- GPT-6.1 Sol keeps flagged traffic up to 30 days unless AWS approves ZDR for the account. Accepted for the demo phase; revisit before real client data.
- Local dev keeps `LLM_PROVIDER=subscription` (Claude Code login) with Opus 5.5 standing in for every role until Bedrock access lands. Bedrock is opt-in per environment.

### Backlog

- **IN residency:** move the IN profile from `global.` routing back to in-region models (India geo profiles or mantle in ap-south-1) as soon as Opus 5.5 / GPT-6.1 Sol (or approved successors) are offered in-region. Until then India matters leave India for inference.
- **Bedrock ZDR:** set account data retention to `none` in both regions, and request ZDR for GPT-6.1 Sol through the AWS account team.
- **Vertex ZDR:** disable the project cache and file the abuse-monitoring exemption.

### Access status (2026-09-29)

- Opus 5.5: agreement accepted, but the account's applied quota is 0 tokens per minute (AWS default is 30M). GPT-6.1 Sol: agreement accepted today, still refused at account level. AWS Support case 179073580900056 filed for both; related older case 179019717200618 (Sonnet 5).
- Gemini 3.8 Live: reachable with the `lisa-voice` service account.

### Engine changes

- `engine/src/llm.ts` gains a provider per model prefix: Claude on Bedrock through the Agent SDK (already wired: `CLAUDE_CODE_USE_BEDROCK`), and OpenAI-family models through the Bedrock mantle endpoint (`/openai/v1/chat/completions`, SigV4 or bearer). OpenRouter stays for local dev only and is refused when `LLM_PROVIDER=bedrock`.
- Startup validation (fail closed): every configured model is on the profile allowlist, no `global.` prefix, profile region matches `AWS_REGION`, `ListInferenceProfiles` confirms each profile exists in the region, data retention mode is `none` when `REQUIRE_ZDR=1`.
- Prompt caching: stable prefixes first (house rules, matter brief, playbook) with the dynamic question last, so Claude's cache hits across calls on the same matter. Record cache read/write tokens in the audit meter (already read in `llm.ts`).

### Legal research adapter

`LegalResearchProvider` interface with `CourtListener` (US, existing) and `IndianKanoon` (IN, needs an API token; stubbed until one is provided). Research capability code calls the interface, not the vendor.

---

## 2. Voice architecture

```
Browser (Lisa pet)                      Voice gateway (Node, new)                 Providers
  mic 16 kHz PCM16  ──ws──▶  auth ticket check, session budget  ──wss──▶  Gemini 3.8 Live (Vertex, us-central1)
  speaker 24 kHz    ◀──ws──  tool router                         ◀──────  (fallback: Nova 2 Sonic on Bedrock)
  client tools (navigate, form, upload)        │
                                               ├─ server tools ─▶ app tool table (same handlers as MCP)
                                               └─ ask_lisa ─────▶ engine /quick/ask (Claude on Bedrock, cached)
```

- **Why a gateway:** Vertex has no ephemeral tokens for browsers, and Next route handlers cannot upgrade to WebSocket. The gateway is a small Node service (`voice/` package, `ws` + `@google/genai` with `enterprise: true`) in the compose stack. In production one reverse proxy (Caddy) routes `/voice/ws` to it so there is still one public hostname; in local dev the browser connects to `ws://localhost:8790`.
- **Auth:** the app mints a 60-second signed ticket at `POST /api/os/voice/session` (user, firm, role, current matter, language). The gateway verifies it and never sees the PocketBase token.
- **Provider interface:** `LiveProvider { connect(setup), sendAudio, sendImage, sendToolResult, on(event) }` with `GeminiLiveProvider` and `NovaSonicProvider`. Swappable per profile or on failure.

### Tools the voice layer can call

Client tools (run in the browser, need the page):
- `navigate(page, matter?, tab?)`: Today, Matters, a matter tab, Approvals, Work product, Library, Settings.
- `start_new_matter(from_call?)`: opens `/matters/new`, optionally with the intake panel.
- `fill_matter_form(fields[])`: goes through the existing `applyIntake` mapper, so typed values are never overwritten, and marks fields filled by voice.
- `request_documents(purpose)`: shows an upload card inside the pet (a browser file picker needs a real click, so Lisa asks and the lawyer taps). Uploaded files join the intake/sources flow already in the wizard.
- `go_to_step(step)`, `submit_new_matter()` (asks the lawyer to confirm aloud first).

Server tools (same handlers as the MCP server, refactored into one exported table, run as the signed-in user with `requireMatter` checks and audit events):
- `list_matters`, `get_matter`, `search_matter`, `list_issues`, `list_work_product`, `pending_approvals`
- `ask_lisa(matter, question)`: the only path to legal reasoning. Engine answers with Claude on Bedrock; the voice model receives a short spoken summary plus citation labels, never whole documents.
- `propose_objective(matter, objective)`: starts a plan; approval of consequential actions still happens on screen.

Nothing approves, sends or deletes by voice. Approvals open the approval screen.

### Cost controls (no caching on Live)

- `contextWindowCompression.slidingWindow` with `triggerTokens` 12,000 and `targetTokens` 6,000: each turn re-bills at most about 12k tokens.
- Tool responses are short text summaries; documents stay in the engine.
- Mic streams only while the pet is open; auto end after 90 s of silence; hard session cap (default 20 min) and a per-user daily minutes budget.
- Camera/screen input off by default; when used, one frame per second, low resolution.
- No session resumption (ZDR). On `goAway` (about every 10 min) the gateway reconnects and seeds the new session with a short text recap it keeps in memory.
- Per-session metering of audio/text tokens into the audit trail so cost is visible in Admin.

### Languages

Gemini 3.8 Live auto-detects and switches among supported languages (Telugu `te-IN`, Hindi `hi-IN`, English). Default for testing in both profiles: English and Telugu allowed, via the system instruction and `input_audio_transcription.language_codes`. A language picker in the pet can pin one. Legal-term `custom_vocabulary` gets party names and matter numbers.

---

### Implementation status (2026-09-29)

Built and verified against the live stack (voice first; Bedrock waits on AWS access):
- `voice/`: gateway (`src/gemini.ts` provider, `src/session.ts` relay with sliding window, idle and session caps, reconnect with recap, no resumption; `src/ticket.ts`). 10 gateway tests plus 6 app policy tests (`__tests__/voice-policy.test.ts`). `scripts/smoke.ts` (Vertex, English and Telugu) and `scripts/e2e.ts` (whole stack) pass.
- `lib/os/voice-tools.ts`: tool declarations and the voice instruction, shared by gateway and browser.
- `app/api/os/voice/session` (ticket) and `app/api/os/voice/tool` (matter tools through the MCP tool code in process, plus the voice data policy in `lib/os/voice-server.ts`).
- `components/os/voice/`: `lisa-pet.tsx`, `voice-orb.tsx`, `use-lisa-voice.ts`, `audio.ts`, `voice-bridge.tsx`; the new-matter wizard registers form handlers and hands pet uploads to the intake panel.
- Firm switch `model_policy.voice_agent` (Admin, Model governance), off by default; on for the Ashford Keane demo firm only.
- Measured: a tool round trip and spoken reply in about 3 to 9 s; an `ask_lisa` answer in about 45 s (engine time).

Not yet: Nova 2 Sonic fallback provider, camera/screen frames from the UI (gateway accepts `image`), per-session cost written to the audit trail, the Bedrock providers.

## 3. The Lisa pet (UI)

- Collapsed: a 56 px orb at bottom right, above the page and clear of the intake panel, with an idle breathing animation in the brass Lisa accent.
- Open: expands (spring animation, `motion/react`) into a compact panel: a large animated voice orb (canvas/WebGL blob that reacts to mic level while listening and to output level while speaking, adapted from an open-source 21st.dev orb), live captions, tool activity chips ("Opening new matter", "Asking Lisa"), the upload card when requested, language picker, mute, end.
- Keyboard: Esc closes, a shortcut toggles. Honors reduced motion. Works in light and dark themes.
- Mounted once in `AppShell` inside `LisaCommandProvider`, so it can reuse `useShellData`, `useLisaCommand` and the router. A small `VoiceBridge` context lets pages (starting with the new-matter wizard) register handlers for form tools.

---

## 4. Build order

1. Profiles + Bedrock providers + startup validation + tests (engine). Enable marketplace models; smoke each model once.
2. Tool table refactor (MCP handlers exported; MCP route unchanged in behavior) + tests.
3. Voice gateway with Gemini 3.8 Live: setup, audio relay, tool routing, sliding window, reconnect, metering. CLI smoke test with a WAV file.
4. Lisa pet UI + client tools + wizard bridge.
5. Nova 2 Sonic fallback provider.
6. Legal research adapter (CourtListener now, Indian Kanoon stub).
7. Compose + env templates + docs (`docs/V5.md` run section, per-firm provisioning for US and IN).

---

## 5. ZDR checklist

Google (Vertex / Gemini Enterprise Agent Platform):
- [ ] Disable in-memory cache: `PATCH .../v1/projects/lisa-councilgpt/cacheConfig {"disableCache": true}` (owner deferred).
- [x] No session resumption, no Google Search grounding, no request-response logging (enforced in code).
- [ ] Abuse-monitoring exemption: request through Google's opt-out form (or covered by a Google Cloud Master Agreement).
- [x] No training on customer data (Service Specific Terms).

AWS Bedrock:
- [ ] `aws bedrock put-account-data-retention --mode none` in us-east-1 and ap-south-1. Caution: models that require retention are then refused; confirm GPT-6.1 Sol still works (or has AWS-approved ZDR) before switching.
- [x] Model invocation logging off (default; startup check to confirm).
- [x] No `global.` routing (IAM deny + code check).
- [ ] Per-firm IAM role on EC2 instead of an IAM user in production.

Residency caveat: no Gemini Live or Nova Sonic region exists in India. For IN firms the voice audio is processed in the US. This needs a per-firm consent line in the client AI policy, or voice is disabled on matters marked India single-region (the policy engine already blocks cross-border model steps; voice will use the same check).

---

## 6. Tests

- Routing: each role resolves to the profile model; unknown or `global.` models fail closed; IN profile never yields a US-only model.
- Leakage: no prompt or transcript text in logs (log capture test), tool results to the voice model are summaries under a size cap.
- Voice tools: each server tool enforces matter access (ethical wall, role); client tools validated by schema; a tool never approves or sends.
- Gateway: expired or forged ticket rejected; session budget enforced; reconnect path re-seeds history.
