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

In the Nyaya Setu console, optionally upload a customer-specific `.env` (up to 64 KiB)
as part of customer-owned VM onboarding. For GCP and legacy AWS broker deployments the upload creates a customer source
secret in the operator's GCP Secret Manager; it does **not** merge with the live
console environment. For direct AWS, verify customer authorization and AWS
access first, then upload to the customer's own AWS Secrets Manager. An existing source is never overwritten by this form. Remove file
clears the browser selection only; it does not delete a stored secret. After
a confirmed upload, verify access (the console refreshes an existing check) to
enable the build.

For customer-owned GCP, an existing enabled `FIRM_ADDRESS-base-env` version is
used unchanged; otherwise the worker copies the customer source configuration.
For AWS broker deployments, the worker uses the per-account source secret
and separate Google federation configuration. The direct AWS managed-Gemini flow optionally uploads the file straight to the
firm-specific secret in the approved AWS account, retaining filtered managed
AI settings. The worker reads only metadata during Terraform adoption; no
customer environment values are stored in GCP, PocketBase or Terraform state.

Supply the credentials, provider/model settings and integrations needed by
the intended firm. Missing settings use only application defaults where
defined; required credentials can prevent startup or break the relevant
feature. The main console's production credentials are never an implicit
fallback. See [GCP onboarding](docs/TYPE3-CUSTOMER-OWNED-GCP.md) and
[AWS onboarding](docs/TYPE3-CUSTOMER-AWS.md).
 
## AWS direct authorization: missing configuration

If the console reports **AWS direct authorization is not configured** and lists
`TYPE3_AWS_AI_POOL`, `TYPE3_AWS_AI_EMAIL` or `TYPE3_AWS_GOOGLE_SUBJECT`, complete
this one-time operator setup for the **direct AWS managed-Gemini** flow. These
are Google identity settings, not AWS access keys or per-customer credentials.

### 1. Find the actual worker identity

On the main console GCE VM (not the customer VM), run:

```bash
curl -fsS -H 'Metadata-Flavor: Google' \
  http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email
```

Use the returned service account email as WORKER_EMAIL. It must match the
identity that obtains the Google identity token for the Terraform worker.

### 2. Generate the configuration values

Review [AWS direct approval](docs/AWS-DIRECT-APPROVAL.md) and
[setup-managed-aws.sh](deploy/nyayasetu/setup-managed-aws.sh) first. In an
authorized GCP administrator's Cloud Shell with this release checked out, run
the following, replacing the two example values with the actual dedicated AI
test project and the worker email from step 1:

```bash
export AI_PROJECT="your-operator-ai-project"
export WORKER_EMAIL="your-worker@your-project.iam.gserviceaccount.com"
bash deploy/nyayasetu/setup-managed-aws.sh
```

The script enables the required Google APIs and creates the dedicated pool,
runtime service account and scoped IAM grants if needed. It prints the actual
three settings to add to the server. Their format is:

```dotenv
TYPE3_AWS_AI_POOL=projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/ns-managed-aws
TYPE3_AWS_AI_EMAIL=ns-aws-runtime@AI_PROJECT.iam.gserviceaccount.com
TYPE3_AWS_GOOGLE_SUBJECT=NUMERIC_SERVICE_ACCOUNT_UNIQUE_ID
```

Use the script's output, not these placeholders. The project number is numeric
and the Google subject is the worker service account's numeric unique ID, not
its email or the VM's instance ID. Do not grant administrator permissions to the
worker just to run setup. Keep the pool dedicated to this workflow.

### 3. Update the console environment

On the main console server, edit `/opt/nyayasetu/console/.env` and add or replace
the three lines with the actual values. Preserve the existing worker signing
key, state bucket, database credentials, SMTP settings and all other
configuration.

The managed AI source must be a worker-readable Secret Manager resource
(`TYPE3_AWS_AI_ENV` or `TYPE3_SOURCE_BASE_ENV_SECRET`) containing the reviewed
Gemini test configuration. Do not point it to unrelated production secrets.
Manual authorization uses a private, downloadable CloudFormation template and
explicit AWS verification, with no SMTP dependency. The optional authorization
email uses the console's existing PocketBase SMTP settings. The console URL
must use HTTPS. First-admin and application email still need mail setup if used.
See the direct approval guide for the full configuration and IAM requirements.

### 4. Apply settings and verify

Back up the console database and wait for active Terraform jobs to finish.
If the latest code images are already built, changing environment variables
alone does not require rebuilding them. On the console VM:

```bash
cd /opt/nyayasetu/src
export NS_HOME=/opt/nyayasetu

./deploy/nyayasetu/ns console-up "$(cat .ns-version)"

docker compose \
  --env-file /opt/nyayasetu/console/.env \
  -f deploy/nyayasetu/terraform-worker/compose.yml \
  up -d --force-recreate

bash deploy/nyayasetu/terraform-worker/check-config.sh \
  /opt/nyayasetu/console/.env --aws-manual

docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
```

Use `--aws` instead of `--aws-manual` if you intend to send authorization emails.

If updating the code as well, first pull the reviewed feature branch, write
`git rev-parse --short=12 HEAD > .ns-version`, run `./deploy/nyayasetu/ns build`,
and use `up -d --build --force-recreate` for the worker. Ensure
`TYPE3_GIT_REF` points to that reviewed branch or release for new customer VMs.
Never run `docker compose down -v` for an upgrade.

Refresh the browser, fill the required firm and AWS fields, and send the
authorization request. A readiness check confirms configuration presence, not
live IAM permissions or email delivery. Customer approval and successful
access verification are still required before VM creation. This setup does
not modify the production LLM settings. Direct AWS customer environment uploads
become available after the customer grants access and AWS verification succeeds.
See [AWS direct approval](docs/AWS-DIRECT-APPROVAL.md#optional-customer-environment-file).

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
