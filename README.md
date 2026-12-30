# CouncilGPT

**CouncilGPT** is an AI-powered legal platform for legal professionals — a case-bound
workspace combining case management, a document vault, voice intake, and document review.
Its organizing principle is **case-bound context**: documents, chat history, and extracted
data are all scoped to a specific legal *Case*, so every AI interaction is grounded in that
matter's actual files and facts.

**LISA** is the AI agent that works *inside* CouncilGPT — the conversational assistant that
reads a case's documents, researches, and drafts work product. Think of it as a platform
and its assistant: **CouncilGPT is the OS, LISA is the agent** (loosely, Google is to
Gemini as CouncilGPT is to LISA).

> This naming is intentional and maps directly onto the infrastructure — keep it
> consistent. The **platform** is `councilgpt` (PocketBase `us.councilgpt.com`, app
> `app.councilgpt.com`, the package name, the MCP server name `councilgpt`). The **agent**
> is `lisa` (the `lisa-agent-worker` Cloud Run service, the `lisa-councilgpt` GCP/Firebase
> project). These ids are deployed — don't rename them.

---

## What it does

- **LISA, the AI Assistant** — a conversational Claude agent that reads the case's
  documents and drafts work product. Runs execute as **durable background jobs**: ask a
  question, close the browser, and pick up the answer later (with a push notification) on
  web or mobile.
- **Vault** — a per-case document library. Uploaded PDFs/DOCX/images have their text
  auto-extracted so the agent can read them; the agent can draft real `.docx` documents
  back into the Vault.
- **Intake** — voice dictation → transcription → AI-summarized structured case-context
  cards.
- **Review & Playbooks** — schema-driven extraction of standardized fields (dates,
  parties, damages) across many documents at once.
- **Workflows** — predefined multi-step processes that attach into an assistant
  conversation, with progress tracked inline in the chat.
- **Deep vault retrieval** *(v4)* — every uploaded document is indexed at
  passage level with clause-aware chunking, so the agent (and the vault's own
  search box) answers with the passage AND its address: *"Master Services
  Agreement, §5.3(b), p.12"*.
- **The firm** *(v4)* — organizations with seats, roles, practice groups, a
  firm-wide AI budget, ethical walls, the firm's own clause bank and precedent
  library, and per-matter cost attribution a firm can bill back to a client.
- **LISA for Microsoft Word** *(v4)* — ask, draft, redline, review and pull firm
  clauses in a Word task pane, without leaving the document. Redlines arrive as
  native tracked changes. See [`docs/V4.md`](./docs/V4.md#10-lisa-for-microsoft-word-added-after-the-first-v4-pass).

End-user walkthrough: [`docs/user-guide.md`](./docs/user-guide.md).

---

## Customer-owned VM environment files

Upload a customer-specific `.env` (up to 64 KiB) as part of onboarding. For
customer-owned GCP and legacy AWS broker deployments, the existing source-secret
paths are unchanged. For **new direct AWS deployments**, authorize and verify
AWS access first, then upload the file directly to the customer's AWS Secrets
Manager. By default the uploaded file is used **unchanged**. It is not merged
with the central console's production environment or forced to Gemini.
An approved upload is required before a customer-environment AWS deployment
can begin. Existing saved secrets are never overwritten; Remove file clears
the browser selection, not the stored secret.

The worker imports only AWS secret metadata into Terraform. Customer values
are not written to PocketBase, GCP Secret Manager or Terraform state. Supply
the intended provider, models, application credentials and integrations in
the uploaded file. Missing credentials can prevent startup or break features.
Customer-provided Google credentials are needed only for Google-backed
features; disable Voice in the license if no Google credentials are supplied.

## AWS authorization (no mandatory managed Gemini settings)

On a clean central GCE console, leave `TYPE3_AWS_AI_POOL`,
`TYPE3_AWS_AI_EMAIL`, `TYPE3_AWS_GOOGLE_SUBJECT` and `TYPE3_AWS_AI_ENV`
unset or empty. The console discovers the attached worker service account's
numeric subject via GCE metadata; it must match
`TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL`. The deployment role still trusts that
specific Google identity and the approval-specific audience.

1. Keep the console's existing HTTPS URL, worker HMAC key, state bucket and
   PocketBase credentials. Configure SMTP for email authorization (manual
   authorization does not require SMTP).
2. Build and recreate both console and worker from this release, including the
   PocketBase migration for the per-approval AI mode.
3. Select Its own VM → AWS. Send the authorization request, or generate a
   manual CloudFormation template. The AWS administrator must create the
   stack and the worker must verify access.
4. Upload the customer's actual application environment. Verify it and deploy.
   The worker uses only that approved AWS secret.
5. For optional customer-owned Google voice or Vertex AI credentials, see
   [AWS direct approval](docs/AWS-DIRECT-APPROVAL.md).

For a fresh customer-mode console or upgrade with no existing managed AWS
firms, no managed Google AI pool setup script is required. If existing direct
AWS firms were created with managed Gemini, retain their existing pool,
runtime account, and configuration for status/retry/cleanup. Existing
approvals and firms retain their original mode: do not edit their metadata to
switch modes. To opt in to operator-managed Gemini for new approvals, configure
both managed AI variables and the reviewed AI source as described in the
[managed Gemini setup](docs/AWS-DIRECT-APPROVAL.md#optional-operator-managed-gemini).
Legacy broker and customer-owned GCP deployments are unchanged.

### Managed Google authentication with customer-owned application settings

If Voice should work automatically on customer-owned AWS VMs while the uploaded
file still selects the text LLM provider, configure a dedicated operator Google
project once with `deploy/nyayasetu/setup-managed-aws.sh`. Run that script as an
authorized GCP administrator with `AI_PROJECT` (the project billed for Google
models) and `WORKER_EMAIL` (the central VM service account) set. It enables the
required APIs and creates/reuses a restricted federation pool and prediction
service account. Use a reviewed dedicated project; its operator is responsible
for Google AI charges, quotas and monitoring.

On the central VM, add the returned pool and runtime email plus the explicit
mode to `/opt/nyayasetu/console/.env`:

```dotenv
TYPE3_AWS_AI_MODE=managed_google
TYPE3_AWS_AI_POOL=projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/ns-managed-aws
TYPE3_AWS_AI_EMAIL=ns-aws-runtime@AI_PROJECT.iam.gserviceaccount.com
```

Replace both example project placeholders with the script output. The Google
subject is still discovered automatically; `TYPE3_AWS_AI_ENV` is unnecessary
in this mode. Rebuild the console and worker, and publish the reviewed Git ref
before starting new authorizations. New AWS approvals pin `managed_google`.
Upload the customer's complete `.env` after AWS access verification; its bytes
are retained unchanged, its text model and SMTP are not overridden, and Voice
is enabled by default. The worker creates a provider for the specific approved
AWS runtime role and passes only keyless WIF configuration (not a service
account key or token) to the VM. The Voice gateway and application Google
transcription use the managed runtime project. Set `VOICE_GCP_LOCATION` and
`VOICE_LIVE_MODEL` to a supported configuration for that project. If using
Gemini for text as well, set `GEMINI_PROJECT` to a project the managed runtime
can access. The worker verifies startup and Voice ADC when Voice is enabled.

To retain customer-provided Google credentials explicitly, select
`TYPE3_AWS_AI_MODE=customer` (keep any needed legacy federation variables for
existing managed firms). Full operator-managed Gemini remains available with
`TYPE3_AWS_AI_MODE=managed` and the existing source configuration.
Existing approvals/firm records keep their original mode. A VM whose previous
customer-mode first boot failed before Docker requires the original customer
credentials, or a new managed-Google approval and deployment. Do not change
its mode in the database or assume a retry will rerun EC2 user data. Remove a
failed disposable test firm through the console only after confirming its
resources/data can be deleted; preserve the uploaded file for the new approval.

### Rebuild and verify

On the central VM, after a verified database backup and with no active jobs:

```bash
cd /opt/nyayasetu/src
export NS_HOME=/opt/nyayasetu

git pull --ff-only origin feature/aws-customer-owned-gcp
git rev-parse --short=12 HEAD > .ns-version
./deploy/nyayasetu/ns build
./deploy/nyayasetu/ns console-up "$(cat .ns-version)"

docker compose --env-file /opt/nyayasetu/console/.env \
  -f deploy/nyayasetu/terraform-worker/compose.yml up -d --build --force-recreate

bash deploy/nyayasetu/terraform-worker/check-config.sh \
  /opt/nyayasetu/console/.env --aws
```

Use `--aws-manual` instead of `--aws` if not sending authorization email.
Never delete database volumes for an upgrade. Customer VMs clone the configured
public `TYPE3_GIT_REF` at startup: publish the reviewed release first.

If an AWS job fails in the `plan` phase after a customer environment upload,
inspect `docker logs --tail 150 ns-console-terraform-worker`. The AWS module
preserves the approval-bound secret description on import so the narrowly
scoped AWS role does not need `secretsmanager:UpdateSecret`. Rebuild the worker
and retry the existing firm after updating the code; do not delete its secret
or Terraform state. The worker logs fixed `aws_terraform_failed` diagnostic
codes for failed Terraform apply/import/destroy commands, without exposing
raw provider output or environment values.

## Architecture at a glance

CouncilGPT is **three runtime pieces** plus PocketBase, all in GCP project
`lisa-councilgpt`:

```
Browser / Flutter ──▶ Next.js app ──createRun──▶ agent_runs (PocketBase)
                       (App Hosting)                    │
                                                  Cloud Task (OIDC)
                                                        ▼
                                              agent-worker (Cloud Run)
                                              Claude Agent SDK + Skills
                                                        │ persist partial_text/events/status
                                              PocketBase ◀┘  ──▶ app tails it live (realtime/SSE)
                                                        │
                                              FCM push (if user is away)
```

1. **Next.js app** (this repo root) — UI + lightweight API routes. The app **never calls
   Claude directly** for chat; it writes an `agent_runs` row and enqueues a Cloud Task.
2. **agent-worker** ([`agent-worker/`](./agent-worker/README.md)) — a separate Cloud Run
   service (`lisa-agent-worker`) that runs **LISA**: the **Claude Agent SDK**
   (`@anthropic-ai/claude-agent-sdk`). A single agent loads domain **Skills**
   (`agent-worker/skills/*/SKILL.md`) on demand and uses built-in tools
   (`Read`/`Glob`/`Grep`/`Bash`/`Write`/`Edit`, `WebSearch`/`WebFetch`), CourtListener
   case-law tools, and PocketBase tools. Read-heavy work is delegated to isolated research
   subagents. This replaced an older Gemini orchestrator + sub-agent design.
3. **PocketBase** (`us.councilgpt.com`, hosted outside this repo) — auth (Google OAuth +
   email), relational data, file storage, and realtime subscriptions. The single source of
   truth, and the bus the app and worker communicate over (via the `agent_runs` collection).

> **LLM usage, precisely:** LISA (the agent) runs on **Claude** — via **Vertex AI** by
> default, switchable to the **native Anthropic API** with one env var (production
> currently runs Anthropic). Since v3 the worker's **router** picks the model per run
> from the lawyer's mode (Quick / Standard / Deep) and the task: Sonnet 5 for
> conversation and research, Opus 5 for drafting and document review, Haiku 4.5 for
> research subagents, with an optional Fable 5.1 frontier tier — see
> [`docs/V3.md`](./docs/V3.md). CouncilGPT's own lightweight platform routes (refine,
> suggested questions, intake, review, titles) use **OpenAI** (`gpt-5.6-luna`); **Gemini**
> is used only for audio transcription. So the agent is Claude-first, but the platform is
> not single-vendor overall.

Full infrastructure + deployment: **[`docs/INFRASTRUCTURE.md`](./docs/INFRASTRUCTURE.md)**.

---

## Tech stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript 5
- **Backend/DB:** PocketBase 0.26 (auth, realtime collections, file storage)
- **Agent:** Claude Agent SDK (in `agent-worker/`, a separate package) on Vertex AI /
  Anthropic; Cloud Tasks for durable enqueue; MCP (`@modelcontextprotocol/sdk`)
- **App AI routes:** Vercel AI SDK (`ai`, `@ai-sdk/openai`, `@ai-sdk/google`)
- **UI:** Tailwind CSS v4 + shadcn/Radix, Tiptap, react-pdf / docx, lucide/tabler icons
- **Infra:** Firebase App Hosting (Cloud Run) for the app; a second Cloud Run service for
  the worker; Firebase Cloud Messaging for push
- **Tooling:** Bun (local dev), Vitest

---

## Repository layout

```
appv2/
  app/                  Next.js App Router
    dashboard/[caseId]/  case-scoped UI: assistant, vault, intake, review (canonical)
    api/                 server routes
      assistant/          durable-run producer (web)
      ai/, intake/, review/  lightweight OpenAI/Gemini routes
      mobile/             JWT REST surface for Flutter/Swift  → docs/MOBILE.md
  components/            React UI (assistant chat, vault table, plan-approval card, …)
  lib/                   agent-runs-server, usage-limits, pocketbase client, doc generator
    org/                 firm tenancy: types, server resolution, billback
    retrieval/           app-side vault search over the passage index
  agent-worker/          the Claude Agent SDK worker (separate package + Dockerfile)
    src/retrieval/       chunking, embeddings, indexing, hybrid search, firm knowledge
  pocketbase/            PocketBase server hooks (deployed to the PB host, not Next.js)
  docs/                  the docs below
  apphosting*.yaml       Firebase App Hosting config (base / prod / staging)
```

---

## Local development

LISA uses [Bun](https://bun.sh/).

```bash
bun install
cp example.env.local .env.local   # fill in keys (PocketBase URL, Firebase, OpenAI, …)
bun run dev                       # next dev --turbopack → http://localhost:3000
```

Other scripts: `bun run build`, `bun run start`, `bun run lint`.

The app talks to the hosted PocketBase backend (`NEXT_PUBLIC_POCKETBASE_URL`, default
`https://us.councilgpt.com`). To run the agent end-to-end locally, also start the worker —
see [`agent-worker/README.md`](./agent-worker/README.md) and
[`docs/INFRASTRUCTURE.md`](./docs/INFRASTRUCTURE.md#9-local-development).

---

## Deployment

Two Cloud Run services in the same GCP project (`lisa-councilgpt`):

- **App** → Firebase App Hosting (`apphosting*.yaml`); auto-deploys on push to `dev`.
- **Worker** → Cloud Run `lisa-agent-worker`; auto-deploys on push to `dev` touching
  `agent-worker/**` (GitHub Actions + Workload Identity Federation).

Everything — IAM, secrets, Cloud Tasks, PocketBase schema, FCM, the staging/prod split, and
a deploy cheat-sheet — is in **[`docs/INFRASTRUCTURE.md`](./docs/INFRASTRUCTURE.md)**.

Dedicated VM per firm (Type 3: project bootstrap, secret, worker, firm creation, cleanup) is in
**[`docs/TYPE3-DEPLOYMENT.md`](./docs/TYPE3-DEPLOYMENT.md)**.

---

## Documentation

- [`docs/V4.md`](./docs/V4.md) — **v4: firm tenancy, deep retrieval, firm knowledge, matter cost attribution**
- [`docs/V3.md`](./docs/V3.md) — **v3: model router, conversation continuity, skills, docx toolkit, what changed and why**
- [`docs/INFRASTRUCTURE.md`](./docs/INFRASTRUCTURE.md) — **infra & deployment, A → Z**
- [`docs/TYPE3-DEPLOYMENT.md`](./docs/TYPE3-DEPLOYMENT.md) — **dedicated VM per firm (Type 3), end to end**
- [`docs/MOBILE.md`](./docs/MOBILE.md) — **mobile integration & API endpoints** (Flutter)
- [`docs/api-documentation.md`](./docs/api-documentation.md) — web API reference
- [`docs/user-guide.md`](./docs/user-guide.md) — end-user guide
- [`agent-worker/README.md`](./agent-worker/README.md) — the Claude agent worker
- [`pocketbase/README.md`](./pocketbase/README.md) — PocketBase server hooks
