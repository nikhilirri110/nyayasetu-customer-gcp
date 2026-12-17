# LISA Agent Worker

A standalone background worker that runs the LISA agent **without the app
being open**. The Next.js app enqueues a run; this service (on Cloud Run, driven
by Cloud Tasks) executes the agent to completion, persists the result to
PocketBase, and sends a push notification — so a user can ask a question, close
the browser, and read the answer later on mobile.

It uses the **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`): one Claude
agent that loads domain **Skills** (`skills/*/SKILL.md`) on demand and has the
built-in `Read` / `Glob` / `Grep` / `Bash` tools plus PocketBase tools. This
replaces the old Gemini orchestrator + 6 sub-agents — domain knowledge now lives
in clean `SKILL.md` files instead of one giant system prompt.

**v3** (see [`docs/V3.md`](../docs/V3.md)): a **router** (`src/router.ts`) picks
the model and reasoning effort per run from the lawyer's mode (quick / standard /
deep) and the task intent; **conversation continuity** (`src/session-store.ts`)
mirrors the SDK session to PocketBase and resumes it on the next turn so the
prompt cache serves the whole conversation; the **docx toolkit**
(`skills/docx/scripts/legal_docx.py` + `lint_docx.py`) produces court-ready
Word files; and 17 skills cover research, drafting, contract review, clauses
and six practice areas. One-time schema step per PocketBase host:
`node scripts/setup-v3.mjs`. End-to-end check: `node scripts/e2e-v3.mjs`.

```
Next.js app ──POST /v1/runs──▶ agent_runs (PocketBase) ──Cloud Task──▶ THIS WORKER
                                                                          │
                              partial_text + content_json + status ◀──────┤ Claude Agent SDK
                                                                          │ + Skills + tools
                                              FCM push (firebase-admin) ◀──┘
```

## Layout

```
agent-worker/
  Dockerfile            Cloud Run container (Debian-slim so Bash/grep + the
                        bundled Agent SDK binary work)
  src/
    server.ts           HTTP entry: /healthz, /tasks/run (Cloud Tasks target)
    agent.ts            Claude Agent SDK query() integration  ← SDK contract
    skills.ts           per-run workspace + copies skills into .claude/skills
    tools/pocketbase-tools.ts  case-file search / fetch / generate_document
    runs.ts             agent_runs CRUD + throttled partial flush + cancel
    notify.ts           FCM push via firebase-admin
    pocketbase.ts       per-user / admin PocketBase clients
    auth.ts             Cloud Tasks OIDC verification
    config.ts           env config
  skills/               bundled Claude Skills (SKILL.md per domain):
                          legal-document-drafting, case-file-research,
                          litigation, immigration, corporate, compliance,
                          forensics, personal-injury
```

The agent has the built-in `Read` / `Glob` / `Grep` / `Bash` / `Write` / `Edit`
tools plus `WebSearch` / `WebFetch` (for current case law / post-cutoff facts)
and the `councilgpt` PocketBase tools — configurable via `ALLOWED_BUILTIN_TOOLS`.

## LLM provider — Vertex AI Claude (no markup), switchable to Anthropic

By default the worker runs Claude **via Google Vertex AI** (`LLM_PROVIDER=vertex`):
billed through your GCP project at list token prices (no Anthropic markup), and
authenticated by the Cloud Run service account — **no API key**. The Agent SDK
reads `CLAUDE_CODE_USE_VERTEX=1`, `ANTHROPIC_VERTEX_PROJECT_ID`, `CLOUD_ML_REGION`
(set for you from `VERTEX_PROJECT_ID` / `VERTEX_REGION` in `src/provider.ts`).

To switch to the native Anthropic API later, change **one variable**:
`LLM_PROVIDER=anthropic` and add the `ANTHROPIC_API_KEY` secret. No code change.

## Prerequisites (one-time)

```bash
# Pin the Agent SDK version (package.json uses "latest" as a placeholder).
cd agent-worker && npm install
# then change "latest" -> the resolved version and re-verify src/agent.ts options.

# Enable the Vertex AI API in the same project that backs Firebase.
gcloud services enable aiplatform.googleapis.com
# Make sure Claude models are enabled in Vertex AI Model Garden (one-time, in console).
```

## 1. Create the PocketBase collections

In the PocketBase admin (https://us.councilgpt.com/_/) create:

- **`agent_runs`** — fields per the doc block at the top of `src/runs.ts`
  (`chat_id`, `user_id`, `case_id`, `status` select, `input_message` json,
  `auth_token` text, `model`, `partial_text`, `content_json` json, `usage` json,
  `cost` number, `error`, `cancel_requested` bool, `started_at`, `finished_at`).
- **`push_tokens`** — `user_id` (relation), `token` (text), `platform`
  (web|ios|android). The web/mobile clients register FCM tokens here.

## 2. Deploy to Cloud Run

This uses the same GCP project as Firebase App Hosting. Deploy the container with
`gcloud` (simplest for a worker container):

```bash
cd agent-worker

PROJECT_ID=$(gcloud config get-value project)

# Build + deploy from source (Vertex provider — no Anthropic key).
gcloud run deploy lisa-agent-worker \
  --source . \
  --region us-central1 \
  --no-allow-unauthenticated \
  --memory 1Gi --cpu 1 \
  --timeout 3600 \
  --max-instances 10 \
  --set-env-vars LLM_PROVIDER=vertex,VERTEX_PROJECT_ID=$PROJECT_ID,VERTEX_REGION=global,ORCHESTRATOR_MODEL=claude-sonnet-4-6,POCKETBASE_URL=https://us.councilgpt.com,FIREBASE_PROJECT_ID=$PROJECT_ID

# Grant the worker's runtime service account access to Vertex AI Claude.
RUNTIME_SA=$(gcloud run services describe lisa-agent-worker --region us-central1 \
  --format='value(spec.template.spec.serviceAccountName)')
gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member "serviceAccount:$RUNTIME_SA" --role roles/aiplatform.user

# Capture the service URL — it is the OIDC audience.
SERVICE_URL=$(gcloud run services describe lisa-agent-worker --region us-central1 --format='value(status.url)')
gcloud run services update lisa-agent-worker --region us-central1 \
  --update-env-vars TASKS_OIDC_AUDIENCE=$SERVICE_URL
```

### Connectors (Gmail / Calendar / Meet / Drive / Sheets / Outlook)

The agent acts on the user's own accounts through the OAuth tokens the **app**
stored in the PocketBase `connectors` collection. The worker never runs consent —
it only refreshes those tokens, which needs the *same* OAuth client the app uses.
Without these the connector tools are simply absent from the agent's tool set
(runs still work; the agent just can't see the user's mail or calendar):

```bash
gcloud run services update lisa-agent-worker --region us-central1 \
  --update-env-vars GOOGLE_CONNECTOR_CLIENT_ID=<same id as apphosting.yaml> \
  --update-secrets GOOGLE_CONNECTOR_CLIENT_SECRET=GOOGLE_CONNECTOR_CLIENT_SECRET:latest

# Microsoft (Outlook Mail / Calendar) — add once the Azure app registration exists.
# gcloud run services update lisa-agent-worker --region us-central1 \
#   --update-env-vars MICROSOFT_CONNECTOR_CLIENT_ID=<azure client id>,MICROSOFT_CONNECTOR_TENANT=common \
#   --update-secrets MICROSOFT_CONNECTOR_CLIENT_SECRET=MICROSOFT_CONNECTOR_CLIENT_SECRET:latest
```

`CONNECTOR_STATE_SECRET` is **not** needed here — it only signs the OAuth `state`
param during consent, which is entirely the app's job.

Verify against a real connected account (read-only unless you pass `--write`):

```bash
npx tsx --env-file=.env scripts/smoke-connectors.mts          # live API calls per provider
npx tsx --env-file=.env scripts/test-agent-connectors.mts     # does the agent actually use them
```

> **Switch to native Anthropic later:** create the secret
> `echo -n "sk-ant-..." | gcloud secrets create ANTHROPIC_API_KEY --data-file=-`,
> then redeploy with `--set-env-vars LLM_PROVIDER=anthropic,...` and
> `--set-secrets ANTHROPIC_API_KEY=ANTHROPIC_API_KEY:latest`.

> **Why `gcloud` and not `firebase deploy`?** Firebase App Hosting deploys the
> Next.js app to Cloud Run from `apphosting.yaml`; a worker container is a
> separate Cloud Run service. Both live in the same GCP project, so `gcloud run`
> is the right tool. (If you prefer, you can instead add this as a second
> App Hosting backend with its own `apphosting.yaml` and `firebase apphosting:backends:create`.)

## 3. Create the Cloud Tasks queue + invoker identity

```bash
gcloud tasks queues create lisa-runs --location us-central1

# Service account that Cloud Tasks uses to call the worker with an OIDC token.
gcloud iam service-accounts create cloud-tasks-invoker \
  --display-name "Cloud Tasks -> agent worker"

PROJECT_ID=$(gcloud config get-value project)
INVOKER=cloud-tasks-invoker@$PROJECT_ID.iam.gserviceaccount.com

# Allow the invoker to call the (private) worker.
gcloud run services add-iam-policy-binding lisa-agent-worker \
  --region us-central1 \
  --member "serviceAccount:$INVOKER" \
  --role roles/run.invoker

# Tell the worker which invoker to trust.
gcloud run services update lisa-agent-worker --region us-central1 \
  --update-env-vars TASKS_INVOKER_SA=$INVOKER
```

## 4. Push notifications (FCM)

The worker uses Application Default Credentials from its **runtime** service
account. Grant that SA permission to send FCM and read the project:

```bash
RUNTIME_SA=$(gcloud run services describe lisa-agent-worker --region us-central1 \
  --format='value(spec.template.spec.serviceAccountName)')
# Allow FCM (cloudmessaging). firebase-admin uses the project's FCM API.
gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member "serviceAccount:$RUNTIME_SA" --role roles/firebasecloudmessaging.admin
```

Client side: the web app and mobile app obtain an FCM token and POST it to
PocketBase `push_tokens`. On `run_completed` the worker sends a notification that
deep-links to `/dashboard/assistant/{chatId}`.

## 5. Producer + UI (in the Next.js app — already built)

These now exist in the main app:

- `app/api/assistant/run/route.ts` — creates the `agent_runs` record and enqueues
  a Cloud Task (or, in dev, POSTs the worker directly).
- `app/api/assistant/run/[id]/route.ts` — GET status / POST `{action:'cancel'}`.
- `lib/agent-runs.ts` — client helpers (create / subscribe / list / cancel).
- `components/agent-run-view.tsx` — live, refresh-persistent run view.
- `app/dashboard/tasks` — the tasks inbox + detail (Claude-web / Cowork style).

Set these env vars on the **App Hosting backend** (apphosting.yaml `env:` — added
there already; fill the values):

```
GCP_PROJECT_ID      = <project id>
TASKS_LOCATION      = us-central1
TASKS_QUEUE         = lisa-runs
AGENT_WORKER_URL    = https://lisa-agent-worker-XXXX.run.app
TASKS_INVOKER_SA    = cloud-tasks-invoker@<project>.iam.gserviceaccount.com
```

Grant the **App Hosting runtime SA** permission to enqueue tasks and to mint the
OIDC token as the invoker:

```bash
APP_SA=<app-hosting-runtime-service-account>
gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member "serviceAccount:$APP_SA" --role roles/cloudtasks.enqueuer
gcloud iam service-accounts add-iam-policy-binding $INVOKER \
  --member "serviceAccount:$APP_SA" --role roles/iam.serviceAccountUser
```

**PocketBase API rules** for `agent_runs` (so the client can read/realtime its own
runs): set List/View/Update rules to `user_id = @request.auth.id`. Realtime
subscriptions require the View rule. The producer route creates runs server-side
with the user's token.

For local dev (no Cloud Tasks): set `AGENT_WORKER_URL=http://localhost:8080`,
leave `TASKS_QUEUE` empty, and run the worker with `ALLOW_UNAUTHENTICATED=1` — the
producer then POSTs the worker directly.

> **Idempotency:** set a low max-attempts on the queue. The worker skips runs
> already `completed`/`cancelled`, but retries on a still-`running` run are not
> currently de-duped — add a lease/attempt guard before raising retries.

## Local dev

```bash
cp .env.example .env   # set ANTHROPIC_API_KEY, POCKETBASE_ADMIN_TOKEN, ALLOW_UNAUTHENTICATED=1
npm run dev
curl -XPOST localhost:8080/tasks/run -H 'content-type: application/json' -d '{"runId":"<id>"}'
```

## Adding / editing Skills

Drop a folder under `skills/<name>/SKILL.md` with frontmatter (`name`,
`description`) and a markdown body. They are copied into each run's
`.claude/skills/` and discovered automatically — see
https://github.com/anthropics/skills for the format and examples (incl. the
document skills for real `.docx`/`.pdf` generation, which need `Bash` enabled).
