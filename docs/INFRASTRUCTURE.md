# CouncilGPT — Infrastructure & Deployment (A → Z)

This is the single source of truth for **what runs where** and **how to deploy it**.
Everything lives in one Google Cloud project: **`lisa-councilgpt`** (project number
`978967972010`), region **`us-central1`** (Vertex region `global`).

> Naming: **CouncilGPT** is the platform (think OS); **LISA** is the AI agent that runs on
> it (think the assistant). The split is intentional and maps onto the infra — the
> **platform** is `councilgpt` (PocketBase `us.councilgpt.com`, app `app.councilgpt.com`,
> MCP server `councilgpt`, package name), and the **agent** is `lisa` (the
> `lisa-agent-worker` Cloud Run service, the `lisa-councilgpt` GCP/Firebase project).
> These ids are deployed — keep them exactly as-is.

---

## 1. Topology

Four runtime pieces plus two external services:

```
                         ┌──────────────────────────────────────────┐
   Browser / Flutter ───▶│  Next.js app  (Firebase App Hosting →     │
                         │  Cloud Run, backend id "app")             │
                         └───────┬───────────────────────┬───────────┘
                                 │ createRun             │ direct realtime / SSE
                                 │ (writes agent_runs)   │
                                 ▼                       ▼
                   ┌───────────────────────┐   ┌────────────────────────┐
                   │  Cloud Tasks queue    │   │  PocketBase            │
                   │  "lisa-runs"          │   │  us.councilgpt.com     │
                   └───────────┬───────────┘   │  (auth + DB + files +  │
                  OIDC-signed  │ POST /tasks/run│   realtime)            │
                  task         ▼               └────────────────────────┘
                   ┌───────────────────────────────────────┐     ▲
                   │  agent-worker  (Cloud Run service      │     │ persist
                   │  "lisa-agent-worker")                  │─────┘ partial_text,
                   │  Claude Agent SDK + Skills + tools     │       events, status
                   └───────────────┬───────────────────────┘
                                   │ FCM push (firebase-admin, ADC)
                                   ▼
                        Web push  /  iOS  /  Android
```

| Piece | What it is | Where it runs | Deployed from |
|---|---|---|---|
| **Next.js app** | Frontend + lightweight server API routes | Cloud Run via **Firebase App Hosting** (backend id `app`) | `apphosting*.yaml`, App Hosting GitHub connection |
| **agent-worker** | Background Claude agent runner | Cloud Run service **`lisa-agent-worker`** | `agent-worker/` (GitHub Actions + WIF) |
| **PocketBase** | Auth, relational DB, file storage, realtime | Self-hosted at `us.councilgpt.com` (staging `staging.us.councilgpt.com`) | **Not** in this repo; only `pb_hooks` here |
| **Cloud Tasks** | Durable queue between app and worker | GCP managed, queue `lisa-runs` | `gcloud tasks queues create` (one-time) |
| **Firebase / FCM** | Web + mobile push | project `lisa-councilgpt` | n/a (managed) |
| **n8n** | External automation webhooks | `n8n.councilgpt.com` | External, not in this repo |

### Request flow (assistant run)

1. App route (`app/api/assistant/route.ts` or `app/api/mobile/assistant/*`) calls
   `createRun()` in `lib/agent-runs-server.ts` → enforces the spending cap, writes an
   `agent_runs` row (status `queued`, carrying the user's PocketBase `auth_token`).
2. `enqueueRun()` pushes a **Cloud Task** to `lisa-runs` that POSTs `{runId, authToken}`
   to `https://<worker>/tasks/run`, signed with an **OIDC** token from the invoker SA.
3. The worker (`agent-worker/src/server.ts`) verifies the OIDC token, runs the **Claude
   Agent SDK** `query()` to completion, and streams `partial_text` / `events` /
   `content_json` / `status` back into the `agent_runs` row.
4. The app **tails that row** (PocketBase realtime / SSE) to render the answer live, and
   it survives a page reload or app backgrounding.
5. On completion the worker sends an **FCM push** — but only if the user is *away* from
   that chat (presence gating, see §6).

### Request flow (intake / review job)

1. `app/api/intake/process` or `app/api/review/run` calls `createJobRun()` →
   writes an `agent_runs` row (`kind: intake|review`, `ref_id`, `payload`) and
   enqueues the same Cloud Task shape to the same queue.
2. The worker's `/tasks/run` sees `kind != assistant` and dispatches to the job
   handlers (`agent-worker/src/jobs/`), which write results into
   `intakeSessions` / `tableReview` and live progress into `agent_runs.progress`.
3. The UI tracks everything over PocketBase realtime — runs survive closed tabs;
   completion sends the same FCM push with a deep link to the session/table.

---

## 2. GCP resource inventory

| Resource | Value |
|---|---|
| GCP project | `lisa-councilgpt` (number `978967972010`) |
| Region | `us-central1` (Vertex `global`) |
| App Cloud Run | Firebase App Hosting backend `app` |
| Worker Cloud Run | `lisa-agent-worker` (`https://lisa-agent-worker-om2kn5oaqq-uc.a.run.app`) |
| Cloud Tasks queue | `lisa-runs` @ `us-central1` |
| Cloud Tasks invoker SA | `cloud-tasks-invoker@lisa-councilgpt.iam.gserviceaccount.com` (`roles/run.invoker` on the worker) |
| App Hosting compute SA | `firebase-app-hosting-compute@lisa-councilgpt.iam.gserviceaccount.com` |
| GitHub deployer SA | `gh-deployer@lisa-councilgpt.iam.gserviceaccount.com` (via WIF) |
| Secret Manager | `OPENAI_API_KEY`, `GEMINI_API_KEY` (app); `ANTHROPIC_API_KEY` (worker, Anthropic mode) |
| Vertex AI | `aiplatform.googleapis.com`; worker runtime SA needs `roles/aiplatform.user` |
| FCM | worker runtime SA needs `roles/firebasecloudmessaging.admin` |
| PocketBase | `https://us.councilgpt.com` (prod), `https://staging.us.councilgpt.com` (staging) |

---

## 3. The Next.js app (Firebase App Hosting)

### Config files

| File | Purpose |
|---|---|
| `firebase.json` | One App Hosting backend `app`, `rootDir: "/"` |
| `.firebaserc` | Default project `lisa-councilgpt` |
| `apphosting.yaml` | **Base** config — full env + secrets + Cloud Tasks producer config |
| `apphosting.prod.yaml` | Prod overrides (`maxInstances: 2`, prod URLs) |
| `apphosting.staging.yaml` | Staging overrides (`maxInstances: 1`, staging URLs) |

`runConfig`: `minInstances: 0`, `maxInstances: 2` (prod) / `1` (staging).

### Secrets (Secret Manager, mounted at runtime)

- `OPENAI_API_KEY` → the app's lightweight routes (refine, suggested questions, intake,
  review, titles) call OpenAI (`AI_MODEL=gpt-5.6-luna`).
- `GEMINI_API_KEY` → **audio transcription only** (`gemini-3.5-flash`).

> The build/compute SA `firebase-app-hosting-compute@…` needs **both**
> `roles/secretmanager.secretAccessor` **and** `roles/secretmanager.viewer` — accessor
> alone produces a "Misconfigured Secret" error. Create secrets with
> `--replication-policy=automatic`.

### Key env vars (see `apphosting.yaml` for the full list)

```
NEXT_PUBLIC_POCKETBASE_URL = https://us.councilgpt.com      # staging: staging.us.…
NEXT_PUBLIC_APP_URL        = https://app.councilgpt.com     # staging: staging.app.…
AI_MODEL                   = gpt-5.6-luna
ORCHESTRATOR_MODEL         = claude-sonnet-5                # v3: only the fallback when AGENT_ROUTER=0
PLATFORM_ADMIN_EMAILS      = partner@firm.com,ops@firm.com  # v3: who may change org-wide Skills/Capabilities
# v3 worker-side model routing + continuity (set on the Cloud Run worker, see docs/V3.md):
#   AGENT_ROUTER=1  MODEL_STANDARD=claude-sonnet-5  MODEL_DRAFTING=claude-opus-5  MODEL_FRONTIER=
#   AGENT_SESSION_CONTINUITY=1  SESSION_MAX_AGE_HOURS=168  SESSION_MAX_MB=40
# v3 PocketBase schema: run `node agent-worker/scripts/setup-v3.mjs` against each PB host once
#   (adds agent_runs.routing, chats.assistant_mode, agent_sessions, agent_session_entries).
# v4 PocketBase schema: then run `node agent-worker/scripts/setup-v4.mjs` (firm tenancy +
#   retrieval + firm knowledge — see docs/V4.md). Both are idempotent and re-runnable.
# Firebase web config (NEXT_PUBLIC_FIREBASE_*) — API key, authDomain, projectId,
#   messagingSenderId, appId, VAPID key for web push
# Cloud Tasks producer config (must match the worker):
GCP_PROJECT_ID    = lisa-councilgpt
TASKS_LOCATION    = us-central1
TASKS_QUEUE       = lisa-runs
AGENT_WORKER_URL  = https://lisa-agent-worker-om2kn5oaqq-uc.a.run.app
TASKS_INVOKER_SA  = cloud-tasks-invoker@lisa-councilgpt.iam.gserviceaccount.com
WORKFLOW_WEBHOOK  = https://n8n.councilgpt.com
```

> ⚠️ The Cloud Tasks producer block + Firebase web config live in the **base**
> `apphosting.yaml` only — not in `apphosting.prod.yaml` / `apphosting.staging.yaml`.
> App Hosting layers the env-specific file on top of the base.

### Deploying the app

The app deploys through the **Firebase App Hosting GitHub connection** (configured in the
Firebase console, outside this repo) — typically auto-deploys on push to `dev`. There is
**no** GitHub Actions workflow for the app. To deploy manually:

```bash
firebase deploy --only apphosting --project lisa-councilgpt
```

### App-side IAM (so the app can enqueue tasks)

```bash
PROJECT_ID=lisa-councilgpt
APP_SA=firebase-app-hosting-compute@$PROJECT_ID.iam.gserviceaccount.com
INVOKER=cloud-tasks-invoker@$PROJECT_ID.iam.gserviceaccount.com

# Enqueue Cloud Tasks
gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member "serviceAccount:$APP_SA" --role roles/cloudtasks.enqueuer
# Mint OIDC tokens AS the invoker SA
gcloud iam service-accounts add-iam-policy-binding $INVOKER \
  --member "serviceAccount:$APP_SA" --role roles/iam.serviceAccountUser
```

---

## 4. The agent-worker (Cloud Run)

A standalone TypeScript/Express service that runs the Claude Agent SDK to completion in a
single request. Full detail in `agent-worker/README.md`; this is the deploy summary.

### Container

`agent-worker/Dockerfile` — two-stage build on **`node:20-slim`** (Debian, *not* Alpine —
the Agent SDK spawns a bundled binary that needs a real shell + writable FS):

- Build stage: `npm install --legacy-peer-deps`, `npm run build` (tsc → `dist/`).
- Runtime: installs `ca-certificates git ripgrep python3 python3-pip` + `python-docx`
  (for the `.docx` skill), prod deps only, copies `dist/` + `skills/`.
- `WORKSPACE_ROOT=/tmp/runs`, `SKILLS_SRC_DIR=/app/skills`, `EXPOSE 8080`,
  `CMD node dist/server.js`.

### HTTP surface

- `GET /healthz` — liveness.
- `POST /tasks/run` — Cloud Tasks target, **OIDC-verified**. Runs the agent, persists to
  PocketBase, sends push. Idempotent: skips `completed`/`cancelled`, guards concurrent
  `running` redelivery, re-checks the spending cap (defense in depth).

### LLM provider — one variable

`LLM_PROVIDER` switches the engine with **no code change** (`src/provider.ts`):

- `vertex` (the `.env.example` default) — Claude via **Vertex AI**, billed through GCP at
  list price (no Anthropic markup), authed by the Cloud Run SA. Sets
  `CLAUDE_CODE_USE_VERTEX=1`, `ANTHROPIC_VERTEX_PROJECT_ID`, `CLOUD_ML_REGION` from
  `VERTEX_PROJECT_ID=lisa-councilgpt` / `VERTEX_REGION=global`. Needs `roles/aiplatform.user`.
- `anthropic` — native Anthropic API; needs the `ANTHROPIC_API_KEY` secret. **This is
  what production currently runs** (Secret Manager `ANTHROPIC_API_KEY:latest`).
- `subscription` — local-dev only (Claude subscription session).

### Worker env vars

```
LLM_PROVIDER          = anthropic            # prod; or vertex / subscription
ORCHESTRATOR_MODEL    = claude-sonnet-4-6
POCKETBASE_URL        = https://us.councilgpt.com   # MUST match the app's PB URL
FIREBASE_PROJECT_ID   = lisa-councilgpt
ENABLE_PUSH           = 1
TASKS_INVOKER_SA      = cloud-tasks-invoker@lisa-councilgpt.iam.gserviceaccount.com
TASKS_OIDC_AUDIENCE   = <the worker's own Cloud Run URL>
ALLOW_UNAUTHENTICATED = 0                    # 1 only for local dev (skips OIDC)
AGENT_MAX_TURNS=40  AGENT_MAX_CONTINUATIONS=4  AGENT_SUBAGENTS=1  AGENT_AUTO_PLAN=1
ALLOWED_BUILTIN_TOOLS = Read,Glob,Grep,Bash,Write,Edit,WebSearch,WebFetch
COURTLISTENER_API_KEY = <optional, case-law tools>
# Anthropic mode only: ANTHROPIC_API_KEY  (via --set-secrets, never plaintext)
# Background jobs (intake / table-review) — mounted from Secret Manager:
OPENAI_API_KEY        = <secret>            # extraction + structured summaries
GEMINI_API_KEY        = <secret>            # audio transcription
AI_MODEL              = gpt-5.6-luna        # job model (matches the app)
TRANSCRIBE_MODEL      = gemini-3.5-flash
JOB_MAX_MS=900000  JOB_CONCURRENCY=6
```

> **Critical:** `POCKETBASE_URL` on the worker must equal the app's
> `NEXT_PUBLIC_POCKETBASE_URL`, or the worker never sees the runs the app creates and the
> chat hangs forever. Prod = `https://us.councilgpt.com` on both.

### Deploying the worker

**Automatic (the normal path):** GitHub Actions —
`.github/workflows/deploy-agent-worker.yml`:

- **Trigger:** push to **`dev`** touching `agent-worker/**` (or the workflow file), plus
  manual `workflow_dispatch`.
- **Auth:** Workload Identity Federation (no JSON key) via `google-github-actions/auth@v2`
  using repo Variables `GCP_WIF_PROVIDER` and `GCP_DEPLOY_SA`.
- **Command:**
  ```bash
  gcloud run deploy lisa-agent-worker --source agent-worker \
    --project lisa-councilgpt --region us-central1 --quiet
  ```
  Note: `--source` with no `--set-env-vars` **preserves** the existing env config (provider,
  secrets, PB URL) across redeploys.

**Manual deploy (preserve existing env):**

```bash
cd agent-worker
gcloud run deploy lisa-agent-worker --source . \
  --project lisa-councilgpt --region us-central1 --quiet
```

> ⚠️ Do **not** redeploy with the full `--set-env-vars LLM_PROVIDER=vertex,…` line from
> `agent-worker/README.md` against production — it would flip the provider back to `vertex`
> and drop the `ANTHROPIC_API_KEY` secret reference. Omit `--set-env-vars` to keep prod
> config, or use `--update-env-vars`/`--update-secrets` for surgical changes. Also note
> `gcloud`'s default project may be something else — always pass `--project lisa-councilgpt`.

**First-time worker setup (one-time):**

```bash
PROJECT_ID=lisa-councilgpt
# 1. Deploy (vertex example; switch to anthropic with --set-secrets later)
gcloud run deploy lisa-agent-worker --source . --region us-central1 \
  --no-allow-unauthenticated --memory 1Gi --cpu 1 --timeout 3600 --max-instances 10 \
  --set-env-vars LLM_PROVIDER=vertex,VERTEX_PROJECT_ID=$PROJECT_ID,VERTEX_REGION=global,ORCHESTRATOR_MODEL=claude-sonnet-4-6,POCKETBASE_URL=https://us.councilgpt.com,FIREBASE_PROJECT_ID=$PROJECT_ID

# 2. Runtime SA grants
RUNTIME_SA=$(gcloud run services describe lisa-agent-worker --region us-central1 \
  --format='value(spec.template.spec.serviceAccountName)')
gcloud projects add-iam-policy-binding $PROJECT_ID --member "serviceAccount:$RUNTIME_SA" --role roles/aiplatform.user
gcloud projects add-iam-policy-binding $PROJECT_ID --member "serviceAccount:$RUNTIME_SA" --role roles/firebasecloudmessaging.admin

# 3. Tell the worker its own URL (OIDC audience)
SERVICE_URL=$(gcloud run services describe lisa-agent-worker --region us-central1 --format='value(status.url)')
gcloud run services update lisa-agent-worker --region us-central1 --update-env-vars TASKS_OIDC_AUDIENCE=$SERVICE_URL

# Switch to native Anthropic:
echo -n "sk-ant-..." | gcloud secrets create ANTHROPIC_API_KEY --data-file=-
gcloud run services update lisa-agent-worker --region us-central1 \
  --update-env-vars LLM_PROVIDER=anthropic \
  --update-secrets ANTHROPIC_API_KEY=ANTHROPIC_API_KEY:latest
```

### Cloud Tasks queue + invoker identity (one-time)

```bash
gcloud tasks queues create lisa-runs --location us-central1
gcloud iam service-accounts create cloud-tasks-invoker --display-name "Cloud Tasks -> agent worker"
INVOKER=cloud-tasks-invoker@lisa-councilgpt.iam.gserviceaccount.com
gcloud run services add-iam-policy-binding lisa-agent-worker --region us-central1 \
  --member "serviceAccount:$INVOKER" --role roles/run.invoker
gcloud run services update lisa-agent-worker --region us-central1 --update-env-vars TASKS_INVOKER_SA=$INVOKER
```

---

## 5. CI/CD & GitHub → GCP auth (WIF)

The only workflow in the repo is `.github/workflows/deploy-agent-worker.yml` (above). It
authenticates via **Workload Identity Federation** — no long-lived service-account key.

**One-time bootstrap:** `.github/setup-wif.sh` (run locally with an owner account):

- Project `lisa-councilgpt`, repo `councilgpt/lisa`, pool `github-pool`, provider
  `github-provider`, deployer SA `gh-deployer@lisa-councilgpt.iam.gserviceaccount.com`.
- Enables `iamcredentials`, `run`, `cloudbuild`, `artifactregistry` APIs.
- Grants the deployer SA: `run.admin`, `cloudbuild.builds.editor`, `artifactregistry.admin`,
  `storage.admin`, `iam.serviceAccountUser`, `logging.viewer`.
- Binds `roles/iam.workloadIdentityUser` to the repo's `principalSet` with attribute
  condition `assertion.repository=='councilgpt/lisa'`.
- Prints `GCP_WIF_PROVIDER` and `GCP_DEPLOY_SA` — paste both as GitHub Actions **Variables**
  (not secrets).

```
GCP_WIF_PROVIDER = projects/978967972010/locations/global/workloadIdentityPools/github-pool/providers/github-provider
GCP_DEPLOY_SA    = gh-deployer@lisa-councilgpt.iam.gserviceaccount.com
```

---

## 6. PocketBase

PocketBase is the system of record: **auth** (Google OAuth + email), **relational data**,
**file storage**, and **realtime subscriptions**. It's hosted outside this repo; the repo
contains only the schema setup script and server hooks.

### Schema setup — `agent-worker/scripts/setup-pocketbase.mjs`

Idempotent (adds only missing fields). Run with admin creds:

```bash
cd agent-worker
PB_ADMIN_EMAIL=… PB_ADMIN_PASSWORD=… npm run setup:pb
# Optional reseeds: PB_RESEED_PRICING=1  PB_RESEED_LIMITS=1
```

Collections it creates/maintains (owner-only rule `user_id = @request.auth.id` unless noted):

| Collection | Purpose / key fields |
|---|---|
| `agent_runs` | Bridge between app & worker. `chat_id`, `user_id`, `case_id`, `status` (`queued`/`running`/`completed`/`failed`/`cancelled`), `input_message`, `auth_token`, `model`, `partial_text` (≤2 MB), `events`, `content_json`, `usage`, `cost`, `error`, `cancel_requested`, `started_at`, `finished_at` |
| `push_tokens` | FCM tokens. `user_id`, `token`, `platform` (`web`/`ios`/`android`) |
| `chat_presence` | "Is the user looking at this chat right now." `user_id`, `client_id`, `chat_id`, `platform`; unique on `(user_id, client_id)` |
| `usage_periods` | Tamper-proof billing ledger. Admin-only writes (create/update/delete = `null`), owner read. `user_id`, `period` (YYYY-MM), `amount`, `requests`; unique `(user_id, period)` |
| `users` (existing) | Adds spend fields: `usage_period`, `usage_period_start`, `monthly_cap`, `unlimited` |

**v4 collections** — added by `agent-worker/scripts/setup-v4.mjs`, run it after
`setup-v3.mjs`. Every tenancy and retrieval collection below is **superuser-only** (all
five API rules `null`): a firm member must not be able to enumerate the roster, the
conflicts screens, or another matter's passages from the browser. Server routes check the
caller's role first (`lib/org/org-server.ts`), and the retrieval tools prove case access
by reading the parent case with the CALLER's own token before touching the index.

| Collection | Purpose / key fields |
|---|---|
| `organizations` | One firm. `name`, `slug` (unique), `plan` (`trial`/`professional`/`enterprise`), `seats`, `monthly_budget_usd`, `capabilities` (partial override map), `data_region`, `security`, `practice_groups`, `house_style` |
| `org_memberships` | One person in a firm. `org`, `user`, `role` (`owner`/`admin`/`member`/`guest`), `status`, `practice_group`, `monthly_cap_usd`; unique `(org, user)` |
| `ethical_walls` | Conflicts screen on a matter. `caseId` (unique), `blocked_users`, `allowed_users`, `reason` |
| `document_chunks` | The passage index. `caseId`, `documentId`, `chunk_index`, `page_from`/`page_to`, `heading`, `text`, `embedding` (int8/base64), `embedding_scale`, `content_hash`, `is_precedent` |
| `document_index_state` | One row per document: `status`, `chunk_count`, `content_hash`, `cost_usd`; unique on `documentId` |
| `firm_clauses` | The clause bank. `org` (empty = platform default), `title`, `category`, `position`, `body`, `guidance`, `fallbacks`, `approved`, `embedding` |
| `firm_precedents` | Vault documents promoted to firm-wide prior art. `org`, `documentId` (unique), `title`, `doc_type`, `jurisdiction`, `summary`, `approved` |
| `agent_runs` (existing) | Adds `org_id` + `practice_group`, stamped at creation so matter billback is one query |
| `cases` (existing) | Adds `client_matter_number`, `practice_group`, `billing_client_id`, `org` |
| `global` (existing) | Adds `data` json; seeds `pricing` (per-model token prices) + `limits` (default monthly cap) singletons — editable in the PB admin UI without a redeploy |

> The app and worker each keep a copy of the spending-limit helper
> (`lib/usage-limits.ts` ↔ `agent-worker/src/limits.ts`) so both can enforce the monthly
> USD cap (default $100). Over-cap → HTTP `402` at `createRun` and re-checked in the worker.

### Server hooks — `pocketbase/pb_hooks/`

- `oauth2_access_gate.pb.js` — `onRecordAuthWithOAuth2Request` on `users`: rejects a Google
  sign-in if the identity is new or not yet approved (`status != true`), throwing
  `oauth2_not_authorized:` **before** any record is written. The web client routes rejected
  users to `/login/request`.

Deploy: copy the `pb_hooks/*.pb.js` files into the PocketBase server's `pb_hooks/`
directory (it hot-reloads — no restart). See `pocketbase/README.md`.

---

## 7. Push notifications (FCM)

- **Web:** `lib/push.ts` + `components/push-registrar.tsx` use the Firebase JS SDK, request
  permission, register `firebase-messaging-sw.js`, and write the token directly to the
  `push_tokens` collection (`platform:'web'`).
- **Mobile:** `POST /api/mobile/push-tokens` writes `{user_id, token, platform}`.
- **Sending (worker):** `agent-worker/src/notify.ts` uses **`firebase-admin`** with
  Application Default Credentials (the Cloud Run SA — no key file) and
  `FIREBASE_PROJECT_ID`. On run completion it calls `notifyRunComplete()`, which:
  1. **Presence-gates:** if `chat_presence` shows the user active on that chat within the
     last 60s, it **sends nothing** (the answer is already on their screen).
  2. Otherwise multicasts to all of the user's tokens with a deep link to
     `/dashboard/assistant/${chatId}` and `data.type` = `run_completed` / `run_failed`.

---

## 8. Staging vs prod

| | Prod | Staging |
|---|---|---|
| App config | `apphosting.yaml` + `apphosting.prod.yaml` | `apphosting.staging.yaml` |
| App URL | `app.councilgpt.com` | `staging.app.councilgpt.com` |
| PocketBase | `us.councilgpt.com` | `staging.us.councilgpt.com` |
| Max instances | 2 | 1 |
| Worker | `lisa-agent-worker` (points at **prod** PocketBase) | *(no separate staging worker)* |

There is a single GCP project and a single worker. The worker always targets prod
PocketBase, so test mobile/worker flows against the prod PB data plane.

---

## 9. Local development

**App:**
```bash
bun install
bun run dev            # Next.js 16, Turbopack, http://localhost:3000
# .env.local: NEXT_PUBLIC_POCKETBASE_URL, NEXT_PUBLIC_FIREBASE_*, OPENAI_API_KEY, …
```

**Worker:**
```bash
cd agent-worker
cp .env.example .env   # set LLM_PROVIDER, POCKETBASE_URL, ALLOW_UNAUTHENTICATED=1
npm run dev            # tsx watch, http://localhost:8080
# Trigger a run directly (no Cloud Tasks):
curl -XPOST localhost:8080/tasks/run -H 'content-type: application/json' -d '{"runId":"<id>"}'
```

For end-to-end local runs, point the app at the worker without Cloud Tasks: set
`AGENT_WORKER_URL=http://localhost:8080`, leave `TASKS_QUEUE` empty (the producer then
POSTs the worker directly), and run the worker with `ALLOW_UNAUTHENTICATED=1`.

> Local secrets in `agent-worker/.env` (Anthropic key, PB admin password, CourtListener
> token) are gitignored **and** dockerignored — they never enter the image or git. Keep it
> that way.

---

## 10. Deploy cheat-sheet

| I want to… | Do this |
|---|---|
| Ship app changes | Push to `dev` (App Hosting auto-deploys) or `firebase deploy --only apphosting --project lisa-councilgpt` |
| Ship worker changes | Push to `dev` touching `agent-worker/**` (Actions auto-deploys) |
| Deploy worker by hand | `cd agent-worker && gcloud run deploy lisa-agent-worker --source . --project lisa-councilgpt --region us-central1 --quiet` |
| Rotate the Anthropic key | `gcloud secrets versions add ANTHROPIC_API_KEY --data-file=- --project lisa-councilgpt` (worker reads `:latest`) |
| Change a model / cap without redeploy | Edit the `global` → `pricing` / `limits` record in the PocketBase admin UI |
| Add/update PB collections | `cd agent-worker && npm run setup:pb` |
| Apply the v4 firm/retrieval schema | `cd agent-worker && PB_URL=… PB_ADMIN_EMAIL=… PB_ADMIN_PASSWORD=… node scripts/setup-v4.mjs` |
| Seed the clause bank | `cd agent-worker && PB_URL=… PB_ADMIN_EMAIL=… PB_ADMIN_PASSWORD=… OPENAI_API_KEY=… node scripts/seed-firm-clauses.mjs [--org <id>]` |
| Turn deep search on | Set `OPENAI_API_KEY` on the worker (embeddings). Without it retrieval degrades to keyword-only and says so. |
| Create the first firm | PocketBase admin UI: add an `organizations` row, then an `org_memberships` row with `role: owner`, `status: active`. No self-serve firm creation by design. |
| Update PB OAuth gate | Copy `pocketbase/pb_hooks/*.pb.js` to the PB server's `pb_hooks/` |
| Enable worker job secrets (one-time) | `gcloud run services update lisa-agent-worker --region us-central1 --project lisa-councilgpt --update-secrets OPENAI_API_KEY=OPENAI_API_KEY:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest` |
| Raise worker memory for file work (one-time) | `gcloud run services update lisa-agent-worker --region us-central1 --project lisa-councilgpt --memory 4Gi --cpu 2` |

---

## 11. File attachments & the run workspace

See `docs/superpowers/specs/2026-07-31-scalable-file-attachments-design.md` for the
full design. Two things about this are easy to get wrong operationally:

### `/tmp` is RAM

Cloud Run's filesystem is **tmpfs** — everything the worker writes under
`WORKSPACE_ROOT=/tmp/runs` counts against the container's **memory limit**, on top of
the heap. The worker materializes a case's extracted text (~3 MB for the largest real
case) plus any document being edited, so **the worker must run at 4 GiB / 2 CPU**, not
the original 1 GiB / 1 CPU. At 1 GiB, large attachments OOM-killed the container
mid-run; those show up in `agent_runs` as
`Run orphaned in 'running' (worker instance terminated before completion)`.

The one-time command is in the cheat-sheet above. `gcloud run deploy --source` with no
`--memory` flag preserves it across redeploys.

### Upload size ceilings

Three separate limits, smallest wins:

| Limit | Value | Where |
|---|---|---|
| `documents.file` maxSize | **50 MB** | PocketBase collection schema |
| nginx (openresty) body limit | **~80–85 MB** | The proxy in front of PocketBase, *not* in this repo |
| Cloud Run request body | 32 MiB | Only applies to requests through Next.js |

Chat attachments upload **browser → PocketBase directly**, so the Cloud Run limit
never applies to them. The effective ceiling is the 50 MB field cap, which the client
enforces up front (`lib/chat-attachment-upload.ts`) so an oversized file is rejected
with a clear message rather than an opaque 500. Raising past ~80 MB would require a
`client_max_body_size` change on the PocketBase host as well as the field cap.

> Attachments are **never** base64'd into the request body any more. They used to land
> in `agent_runs.input_message`, whose 5,000,000-byte cap made anything over ~3.6 MB of
> attachments fail the entire send.

### After deploying this change

```bash
cd agent-worker && PB_ADMIN_EMAIL=… PB_ADMIN_PASSWORD=… npm run setup:pb
```

Creates the **`document_text`** collection (the extraction cache) and adds `extract` to
`agent_runs.kind`. Without it the worker still runs — the cache simply misses every
time, which is the old, slow behaviour.
