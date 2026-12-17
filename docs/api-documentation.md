# API Documentation

LISA leverages the **Next.js App Router API** bounds to proxy interactions between heavy background tasks, the third-party AI layer, and the core database layer (PocketBase). These routes are split primarily into Internal Next.js APIs (handling the web dashboard) and Mobile APIs (handling external decoupled clients).

## Internal API Routes (`/app/api`)

These APIs serve the web client directly, securely managing secrets like AI Provider credentials.

### `POST /api/assistant/route.ts`
The primary interaction stream for the web application AI assistant. 
- Receives standard AI SDK `messages`, `caseId` contexts.
- Forwards prompts into the Orchestrator. 
- Dispatches tool invocations and merges state down back to PocketBase securely.

### `/api/ai/*`
Helper generative endpoints dedicated to quick operations that don't need persistent chat histories:
- **`GET/POST /api/ai/suggest-questions`**: Evaluates chat history in realtime context yielding 3 likely follow-up query suggestions gracefully.

### `/api/review/*`
Handles complex, headless document processing logic:
- **`POST /api/review/extract`**: Invokes the configured Playbook structures to extract customized keys across unstructured text blobs.
- **`GET /api/review/docx-preview`**: Creates reliable intermediate HTML/Markdown renditions of complex legal .docx uploaded files for quick client-side previews without triggering full downloads. 

### `/api/intake/*`
Handles Intake capturing behaviors, mapping structured results asynchronously back into PocketBase "cards".

## Realtime Interactions (Server-Sent Events)
Instead of standard long-polling, endpoints leverage standard Server-Sent Event implementations across `lib/sse-handler.ts` allowing push subscriptions. Commonly used globally to notify document processing state completions to Vault clients instantly.

---

## The Mobile API

A separate, strictly-versioned boundary exists under `/api/mobile/*` allowing Flutter/Swift applications native, RESTful access via standard Bearer Tokens pointing back to PocketBase. 
*(For in-depth integration guides on mobile tokens, see [`MOBILE.md`](./MOBILE.md)).*

### Shared Principles:
1. **Case-Linked Filtering**: Mobile requests actively specify case boundaries natively (e.g., `/api/mobile/cases/list` and associating a `caseId` when opening conversational websockets).
2. **Standard Vercel AI Stream Protocol**: Mobile routes like `/api/mobile/assistant` strictly abide by the newline-delimited UI message stream structures ensuring native apps parse components (like Tool Calling `"a:"`, Text `"0:"`, Reasoning `"6:"`) correctly without business-logic rework.

See the dedicated [Mobile API Guide](./MOBILE.md) for full endpoint structures.