# LISA — Mobile Integration & Endpoints

Everything the Flutter/Swift team needs to build an iOS/Android experience at parity with
the web app: streaming text, extended thinking (reasoning blocks), tool-use steps,
cross-device session continuity, plan approval, presence-gated push, and the vault.

All mobile endpoints live under **`/api/mobile/*`** in the Next.js app
(`app/api/mobile/**`). They are a thin, JWT-authenticated REST layer in front of the same
durable-run pipeline the web app uses — see `docs/INFRASTRUCTURE.md` for the worker/Cloud
Tasks/PocketBase plumbing.

> Source of truth: the route handlers in `app/api/mobile/**` and `lib/agent-runs-server.ts`.
> If this doc and the code disagree, the code wins — update this doc.

---

## Architecture overview

```
Flutter App
    │  Authorization: Bearer <PocketBase JWT>
    ▼
Next.js API  /api/mobile/*
    │
    ├── POST /assistant/send  → { runId, chatId }   (immediate JSON)
    │       │  createRun → agent_runs row → Cloud Tasks enqueue
    │       ▼
    │   Agent Worker (Cloud Run, Claude Agent SDK)
    │       │  writes partial_text + events every ~250 ms
    │       ▼
    │   PocketBase
    │
    ├── GET /runs/:runId/events  → plain SSE stream (text / reasoning / tools / status)
    └── pb.collection('agent_runs').subscribe()  → realtime fallback (status / resume)
```

The worker runs **independently of the client connection**. Locking the phone, killing the
app, or switching to web does not stop the agent — the run persists to completion
server-side and the app re-attaches when it returns.

---

## Authentication

Every `/api/mobile/*` route requires a PocketBase-issued JWT:

```
Authorization: Bearer <pocketbase_jwt>
```

How it's validated (`app/api/mobile/_lib/auth.ts`): the route base64-decodes the JWT
payload to extract the user id, then constructs a PocketBase client with that token. **Real
signature/expiry validation is deferred to PocketBase** — every DB call the route makes
carries the token, so an expired or revoked token fails at the data layer (surfacing as a
401/error). There is no separate API key. Ownership is enforced by PocketBase collection
rules (`user_id = @request.auth.id`), not by per-route checks.

Error convention: JSON `{ "error": "<message>" }` with status `400` / `401` / `404` / `500`.
Quota-exceeded responses use **`402`** (wired into `/assistant/send`).

```dart
final pb = PocketBase('https://us.councilgpt.com');
await pb.collection('users').authWithPassword(email, password);
final token = pb.authStore.token; // → Bearer token for all /api/mobile/* calls
```

Base URL for the REST surface: `https://app.councilgpt.com/api/mobile`
(staging: `https://staging.app.councilgpt.com/api/mobile`).

---

## Endpoint catalog

| Method | Path | Purpose |
|---|---|---|
| POST | `/assistant/create` | Create a chat |
| GET | `/assistant/list?page=&perPage=` | List chats |
| GET | `/assistant/:chatId` | Chat + full message history |
| PATCH | `/assistant/:chatId` | Rename chat |
| DELETE | `/assistant/:chatId` | Delete chat + its messages |
| POST | `/assistant/send` | **Send a message (Flutter path)** → `{runId, chatId}` |
| POST | `/assistant` | Send a message (web/AI-SDK streaming path) |
| GET | `/assistant/:chatId/stream` | Resume an in-flight run as an AI-SDK stream |
| POST | `/assistant/:chatId/cancel` | Cancel the active run for a chat |
| GET | `/runs/:runId/events` | **Plain SSE event stream for a run** |
| GET | `/runs/:runId` | Run metadata (status, usage, cost) |
| POST | `/presence` | Presence heartbeat (gates push) |
| POST | `/push-tokens` | Register an FCM device token |
| DELETE | `/push-tokens` | Unregister a device token |
| GET | `/cases/list` | List the user's cases |
| GET | `/cases/:caseId` | Case detail |
| POST | `/cases/create` | Create a case |
| GET | `/vault/list?caseId=&parent=&page=&perPage=&search=` | List vault docs/folders |
| GET | `/vault/search?caseId=&q=` | Search vault (files only) |
| GET | `/vault/download?id=` | Get a direct file URL |
| GET | `/vault/:docId` | Doc metadata |
| PATCH | `/vault/:docId` | Rename |
| DELETE | `/vault/:docId` | Delete (recursive for folders) |
| POST | `/vault/:docId/approve` | Approve / un-approve a doc |
| POST | `/vault/upload` | Upload a file (multipart, ≤50 MB) |
| POST | `/vault/folder` | Create a folder |

---

## Assistant (chat CRUD)

### Create a chat

```
POST /assistant/create
Body: { "id"?: "client-uuid", "title"?: "...", "caseId"?: "case-id" }
→ 200 { "id": "chat_id", "title": "New Chat", "createdAt": "..." }
```

Leave `title` unset and the server names the chat from the first message.

```dart
final res = await http.post(
  Uri.parse('$base/assistant/create'),
  headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
  body: jsonEncode({'caseId': caseId}),
);
final chatId = (jsonDecode(res.body) as Map)['id'] as String;
```

### List chats

> **v3:** each item now also carries `caseSearchEnabled` (bool) and `assistantMode`
> (`quick` | `standard` | `deep`, default `standard`) so the composer can initialize its
> pills without a second read of the PocketBase record.

```
GET /assistant/list?page=1&perPage=20
→ 200 {
  "chats": [{ "id", "title", "caseId", "caseName", "createdAt", "updatedAt" }],
  "page": 1, "perPage": 20, "totalItems": 42, "totalPages": 3
}
```

### Load a chat (full history)

```
GET /assistant/:chatId
→ 200 { "id", "title", "caseId", "createdAt", "updatedAt", "messages": [...] }
```

Each message is `{ id, role, parts: [...], createdAt }`. Part types:

| `type` | Meaning |
|---|---|
| `"reasoning"` | Extended thinking — render as a collapsible block |
| `"tool-<toolName>"` | Tool step — render as a status chip (has `toolName`, `toolCallId`, `state`, `input`, `output`) |
| `"text"` | Final assistant response text |

### Rename / delete

```
PATCH  /assistant/:chatId   Body: { "title": "New title" }   → { "id", "title" }
DELETE /assistant/:chatId                                     → { "success": true }
```

---

## Sending a message — the Flutter two-step flow

Flutter uses a **two-step flow** so it never has to parse the Vercel AI-SDK wire protocol:

```
1. POST /assistant/send       → { runId, chatId }   (instant JSON)
2. GET  /runs/:runId/events   → plain SSE stream
```

> The alternative `POST /assistant` returns a Vercel AI-SDK UI-message stream (the web
> path). Use it only if your client already speaks that protocol. Everything below uses
> the simpler `send` + `events` path.

### Step 1 — send

```
POST /assistant/send
Body:
{
  "id": "chat_id",                                       // required
  "message": { "role": "user", "parts": [{ "type": "text", "text": "..." }] },
  "caseId": "case_id",                                   // links the run to a case
  "attachedDocs": [{ "id": "vault_doc_id", "name": "complaint.pdf" }],
  "editCutoff": null,                                    // edit mode: branch at index
  "planFirst": false,                                    // propose a plan before executing
  "approvedPlan": null,                                  // execute a previously approved plan
  "planRunId": null,                                     // id of the planning run (audit)
  "mode": "standard",                                    // v3: quick | standard | deep (this turn only; see "Assistant mode")
  "model": null                                          // v3: explicit Claude model override (advanced; normally omit)
}
→ 200 { "runId": "run_abc123", "chatId": "chat_xyz" }
→ 402 { "error": "..." }   // monthly spend cap exceeded
```

> **v3:** `mode` is optional. When omitted the worker uses the chat's stored
> `assistant_mode` (default `standard`). Send it only when the user changed the mode
> pill for this message, or always send the current pill value — both are fine.

```dart
final res = await http.post(
  Uri.parse('$base/assistant/send'),
  headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
  body: jsonEncode({
    'id': chatId,
    'message': {'role': 'user', 'parts': [{'type': 'text', 'text': userText}]},
    if (caseId != null) 'caseId': caseId,
  }),
);
final runId = (jsonDecode(res.body) as Map)['runId'] as String;
```

### Step 2 — stream events

```
GET /runs/:runId/events     →  Content-Type: text/event-stream
```

Each event is a line `data: <json>\n\n`. The run keeps going server-side even if this
stream drops; reconnect any time.

---

## SSE event reference (`GET /runs/:runId/events`)

| `type` | Fields | When |
|---|---|---|
| `status` | `status`: `queued`/`running`/`completed`/`failed`/`cancelled` | Every status transition |
| `reasoning` | `delta: string` | Each chunk of extended thinking |
| `tool_start` | `toolCallId, toolName, input: {}` | Agent begins a tool call |
| `tool_end` | `toolCallId, output: string` | Tool returns |
| `text` | `delta: string` | Each chunk of the final response |
| `done` | `status, runId` | Run reached a terminal state |
| `error` | `message` | Run failed |

Example:

```
data: {"type":"status","status":"running"}

data: {"type":"reasoning","delta":"I need to check the complaint's claims..."}

data: {"type":"tool_start","toolCallId":"tc-1","toolName":"search_case_files","input":{"query":"complaint claims"}}

data: {"type":"tool_end","toolCallId":"tc-1","output":"Found complaint.pdf, exhibits.pdf"}

data: {"type":"text","delta":"DEFENDANT'S MOTION TO DISMISS...\n"}

data: {"type":"done","status":"completed","runId":"run_abc123"}
```

### Dart SSE parser

```dart
class LisaRunEvent {
  final String type;
  final Map<String, dynamic> data;
  const LisaRunEvent(this.type, this.data);
}

Stream<LisaRunEvent> streamRunEvents({
  required String baseUrl,
  required String runId,
  required String token,
}) async* {
  final client = http.Client();
  try {
    final request = http.Request('GET', Uri.parse('$baseUrl/runs/$runId/events'))
      ..headers['Authorization'] = 'Bearer $token'
      ..headers['Accept'] = 'text/event-stream'
      ..headers['Cache-Control'] = 'no-cache';

    final response = await client.send(request);
    if (response.statusCode != 200) {
      throw Exception('SSE connect failed: HTTP ${response.statusCode}');
    }

    var buffer = '';
    await for (final chunk in response.stream.transform(utf8.decoder)) {
      buffer += chunk;
      while (buffer.contains('\n\n')) {          // events separated by blank line
        final idx = buffer.indexOf('\n\n');
        final block = buffer.substring(0, idx).trim();
        buffer = buffer.substring(idx + 2);
        for (final line in block.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          final payload = line.substring(6).trim();
          if (payload.isEmpty) continue;
          try {
            final json = jsonDecode(payload) as Map<String, dynamic>;
            yield LisaRunEvent(json['type'] as String? ?? '', json);
          } catch (_) {/* ignore malformed lines */}
        }
      }
    }
  } finally {
    client.close();
  }
}
```

### ViewModel wiring

```dart
void _onEvent(LisaRunEvent e) {
  switch (e.type) {
    case 'status':    status = RunStatus.fromString(e.data['status']); break;
    case 'reasoning': reasoningChunks.add(e.data['delta'] ?? ''); break;
    case 'tool_start':
      toolSteps.add(ToolStep(
        id: e.data['toolCallId'], name: e.data['toolName'],
        input: e.data['input'] ?? {}, state: ToolStepState.running));
      break;
    case 'tool_end':
      final i = toolSteps.indexWhere((t) => t.id == e.data['toolCallId']);
      if (i >= 0) toolSteps[i] = toolSteps[i]
          .copyWith(output: e.data['output'] ?? '', state: ToolStepState.done);
      break;
    case 'text':  streamingText += e.data['delta'] ?? ''; break;
    case 'error': status = RunStatus.failed; break;
    case 'done':  status = RunStatus.fromString(e.data['status']); break;
  }
  notifyListeners();
}
```

---

## Tool names

`toolName` values you'll see in `tool_start`:

| `toolName` | Display label |
|---|---|
| `search_case_files` | Searching case files |
| `fetch_file_content` | Reading document |
| `save_to_vault` | Saving document |
| `web_search` | Searching the web |
| `search_files`, `read_file`, `bash` | Searching / reading / running script |
| `search_case_law` | Searching case law |
| `get_case_law_opinion` | Reading opinion |
| `lookup_citations` | Verifying citations |
| `present_plan` | Preparing plan |
| `case_file_research_agent` | Case File Researcher *(subagent)* |
| `web_research_agent` | Web Researcher *(subagent)* |
| `case_law_research_agent` | Case Law Researcher *(subagent)* |

Names ending in `_agent` are **research subagents** — they run in isolated context and emit
their own nested `tool_start`/`tool_end` events. Display them as "Consulted Case File
Researcher," etc.

---

## Session resumption (cross-device continuity)

The worker keeps running regardless of the client. Lifecycle:

```
1. Send on iPhone        → POST /assistant/send → { runId }
2. Lock phone            → SSE drops; worker keeps writing to PocketBase
3. Push arrives          → user taps → app opens the chat
4. GET /assistant/:chatId → last message is "user" (no reply yet)
5. Find active run       → status "running"
6. GET /runs/:runId/events → SSE resumes
7. Run completes         → "done" event; reload history
```

```dart
Future<void> onChatOpen(String chatId) async {
  final messages = (await loadChat(chatId))['messages'] as List; // GET /assistant/:chatId
  setMessages(messages);
  final last = messages.isNotEmpty ? messages.last : null;
  if (last == null || last['role'] != 'user') return;            // history complete

  final run = await findActiveRun(chatId);                       // query PocketBase
  if (run == null) {                                             // completed mid-load
    await Future.delayed(const Duration(seconds: 1));
    await refreshMessages(chatId);
    return;
  }
  connectToRunStream(run['id'] as String);                       // re-attach
}

Future<Map<String, dynamic>?> findActiveRun(String chatId) async {
  final r = await pb.collection('agent_runs').getList(page: 1, perPage: 1,
    filter: 'chat_id = "$chatId" && (status = "queued" || status = "running")',
    sort: '-created');
  return r.items.isNotEmpty ? r.items.first.data : null;
}
```

PocketBase realtime is the low-overhead fallback for status display when you don't want to
hold an SSE stream open (e.g. background fetch):

```dart
await pb.collection('agent_runs').subscribe(runId, (event) {
  final run = event.record!.data;
  final status = run['status'] as String;
  updateStatusIndicator(status);
  if (['completed','failed','cancelled'].contains(status)) {
    pb.collection('agent_runs').unsubscribe(runId);
    onRunComplete(status);
  }
});
```

Use both: SSE for full streaming text, realtime as the resume/background fallback.

---

## Cancel a run

```
POST /assistant/:chatId/cancel
→ 200 { "success": true, "runId": "..." }   |   404 { "error": "No active run to cancel" }
```

Sets `agent_runs.cancel_requested = true`; the worker polls it (~every 3s) and stops.

---

## Run metadata (usage & cost)

```
GET /runs/:runId
→ 200 {
  "id", "chatId", "status",
  "model": "claude-opus-5",                       // v3: the model the router chose
  "routing": {                                    // v3: the router's decision (null on pre-v3 runs)
    "label": "Opus 5 · high effort",              // display-ready
    "mode": "standard", "intent": "draft",        // quick|standard|deep × chat|research|review|draft
    "tier": "opus", "effort": "high",
    "reason": "mode=standard intent=draft"
  },
  "usage": { "input_tokens", "output_tokens", "cache_read_input_tokens",
             "cache_creation_input_tokens", "context_tokens" },
  "costUsd": 0.00412,
  "error": null, "createdAt", "updatedAt"
}
```

`context_tokens` = peak single-call context-window occupancy (how full the context got — a
peak, not a cumulative sum). Fetch this after the `done` event to show usage/cost.

Show `routing.label` under the assistant's message (small, muted) — lawyers want to know
whether a draft came from Opus 5 or a quick answer from Sonnet 5. The same object is also
persisted on the assistant `chat_messages` row as `usage.routing`, so history renders it
without an extra call.

---

## Assistant mode (v3)

Three modes, chosen by the lawyer, mirror the web "Mode" pill next to "Case search":

| Mode | What the worker does |
|---|---|
| `quick` | Sonnet 5 at low/medium effort; no expensive escalation researcher. Fast answers, follow-ups. |
| `standard` (default) | Sonnet 5 for questions and research; **Opus 5 at high effort for drafting and document review**. |
| `deep` | Opus 5 at extra-high effort with a larger research budget for everything. Slower, costlier, most rigorous. |

The mode is **per chat**, stored on `chats.assistant_mode` (select: quick | standard |
deep), so web and mobile see the same value. Two ways to set it:

```dart
// 1. Directly on the PocketBase record (same pattern as case_search_enabled)
await pb.collection('chats').update(chatId, body: {'assistant_mode': 'deep'});

// 2. Through the app API (validates the value)
await http.patch(Uri.parse('$base/assistant/$chatId'),
  headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
  body: jsonEncode({'assistantMode': 'deep'}));
```

Read it when opening a chat: `chatRecord['assistant_mode'] ?? 'standard'`. You may also
pass `mode` in the send body for a single message (it wins over the stored value for that
turn). Within a chat the worker keeps the same model across consecutive turns where it can
(prompt-cache continuity), so the label on a light follow-up may still read "Opus 5".

UI suggestion: a three-state segmented control (Quick / Standard / Deep) in the composer
bar, colored amber / neutral / violet like the web pill, with the hint text above as the
tooltip or a one-line caption.

---

## Plan-first flow

Mirrors the web "Plan first" toggle.

**Step 1 — request a plan:** send with `"planFirst": true`. The SSE stream delivers a
`present_plan` tool step whose `input` carries the plan:

```
data: {"type":"tool_start","toolCallId":"tc-p","toolName":"present_plan","input":{
  "title":"Motion to Dismiss Draft",
  "summary":"Research complaint then draft motion.",
  "todos":[
    {"title":"Read complaint.pdf","detail":"Extract key claims"},
    {"title":"Find 12(b)(6) authority","detail":"Twombly/Iqbal"},
    {"title":"Draft motion","detail":"Follow local court format"}
  ]
}}
```

Render that `input` as an approval card with Approve / Reject.

**Step 2 — execute the approved plan:** send again with `approvedPlan` (the plan object)
and `planRunId` (the planning run's id). During execution, `TodoWrite` tool events tick off
each step — watch for `tool_start` with `toolName: "TodoWrite"` and `input.isCompleted ==
true` to animate the checkboxes.

```dart
await http.post(Uri.parse('$base/assistant/send'),
  headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
  body: jsonEncode({
    'id': chatId,
    'approvedPlan': plan,        // the present_plan input object
    'planRunId': planRunId,
  }),
);
```

---

## Case-search toggle (per-chat preference)

Mirrors the web "Case search" toggle in the chat input bar. The preference is **per chat**,
living on the PocketBase `chats` record as `case_search_enabled` (bool), so the web and
mobile apps automatically see the same value for a given chat — there is no separate REST
endpoint. Every chat is isolated: **a new chat always starts OFF**, and toggling it in one
chat never affects another chat.

- **Read** (to initialize the toggle for a chat): `chatRecord['case_search_enabled'] == true`
  → toggle is ON. Absent/false → OFF (the default).
- **Write** (when the user flips the toggle):

```dart
await pb.collection('chats').update(chatId, body: {
  'case_search_enabled': enabled, // toggle ON ⇒ true, OFF ⇒ false
});
```

No change to `/assistant/send` is needed: the agent worker re-reads the chat record at the
start of **every run**, so a flip applies from the next message. When off (the default),
the case-law search tools (CourtListener / Indian Kanoon / India Code) are removed from the
agent for that chat's runs, and the agent will tell the user case search is off if they ask
for case law.

---

## Presence (drives push gating)

The worker only sends a push when the user is **away** from the chat. To make that work,
the app must heartbeat its presence:

```
POST /presence
Body: { "chatId"?: "chat_id", "platform"?: "ios"|"android"|"web", "clientId": "device-uuid" }
→ 200 { "success": true }
```

- `clientId` is **required** — a stable per-install UUID. One `chat_presence` row is kept
  per `(user, clientId)`.
- Heartbeat **~every 25s** while a chat screen is foregrounded, sending that `chatId`.
- On background / leaving the chat / logout, send `chatId: ""` (or null) → "away."

The worker treats the user as present on a chat if a heartbeat landed within the last 60s
(see `agent-worker/src/notify.ts`). Present → **no push** (the answer is already on screen).

```dart
Timer.periodic(const Duration(seconds: 25), (_) {
  if (!chatIsForeground) return;
  http.post(Uri.parse('$base/presence'),
    headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
    body: jsonEncode({'chatId': currentChatId, 'platform': platformName, 'clientId': deviceId}));
});
```

---

## Push notifications

> **Backend status: fully implemented and deployed.** Both the token endpoints and
> the server-side sender exist in `main`/`dev` and ship with the standard app + worker
> deploys. If pushes aren't arriving, it is **not** a missing-endpoint problem — work the
> troubleshooting checklist below.
>
> | Reported "gap" | Reality |
> |---|---|
> | `POST`/`DELETE /api/mobile/push-tokens` "DOES NOT EXIST" (404) | **Exists:** `app/api/mobile/push-tokens/route.ts`. Same `Authorization: Bearer <JWT>` auth as every other `/api/mobile/*` route. Upserts/deletes into the `push_tokens` PB collection. |
> | "No server-side push sending / no `firebase-admin`" | **Exists:** `agent-worker/src/notify.ts` sends multicast FCM via `firebase-admin`, called from `agent-worker/src/server.ts` on every run completion **and** failure, with `chatId`/`runId` in the payload. |
>
> **If a real `POST /push-tokens` returns 404**, the app is pointed at a deploy that predates
> the push work — the route is in the codebase. Confirm the client base URL and that the
> latest app build is live (the app backend auto-deploys on push to `dev`; the worker is
> deployed separately via `gcloud run deploy`). A **500** here instead means the
> `push_tokens` PocketBase collection hasn't been created yet — run
> `agent-worker/scripts/setup-pocketbase.mjs` (idempotent).

### Deployment checklist (answers to the mobile team's "Also verify")

- **APNs environment (sandbox vs production):** the entitlement `aps-environment` must match
  the build channel. Dev/debug builds use `development` (APNs sandbox); **TestFlight / App
  Store builds must be `production`**, or APNs silently drops the push. The backend sends
  through **FCM**, which auto-routes to the correct APNs environment based on the token's
  origin — so the failure mode is a mismatch on the **app build/provisioning** side, not the
  backend. Verify the archived build's entitlement and provisioning profile.
- **APNs auth key (.p8) in Firebase:** FCM→APNs delivery requires the APNs **.p8 auth key**
  (or cert) uploaded under the `lisa-councilgpt` Firebase project → *Cloud Messaging* → *Apple
  app configuration*. Without it FCM accepts the send and reports success but APNs never
  delivers. This is a one-time Firebase console step — confirm it's done for the
  `com.councilgpt.mobile` bundle id.
- **Worker SA permission:** the Cloud Run worker authenticates to FCM with Application Default
  Credentials (its runtime service account, no key file). That SA needs the Firebase Cloud
  Messaging API enabled/usable on `lisa-councilgpt` (`ENABLE_PUSH=1`, `FIREBASE_PROJECT_ID`
  set — see `docs/INFRASTRUCTURE.md`).

### Register / unregister

```
POST   /push-tokens   Body: { "token": "<fcm_token>", "platform": "ios"|"android"|"web" }
DELETE /push-tokens   Body: { "token": "<fcm_token>" }
→ 200 { "success": true }
```

```dart
final fcmToken = await FirebaseMessaging.instance.getToken();
await http.post(Uri.parse('$base/push-tokens'),
  headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
  body: jsonEncode({'token': fcmToken, 'platform': Platform.isIOS ? 'ios' : 'android'}));

FirebaseMessaging.instance.onTokenRefresh.listen(registerToken); // re-POST on rotation
```

Call `DELETE /push-tokens` on logout / OS revoke.

### Payload

When a run completes (and the user is away — see presence gating), every registered device
receives:

```json
{
  "notification": { "title": "Your LISA answer is ready", "body": "<answer preview>" },
  "data": { "type": "run_completed", "chatId": "chat_id", "runId": "run_id" }
}
```

- **Plan ready:** title `"LISA prepared a plan for your approval"`.
- **Failure:** `data.type` = `"run_failed"`, title `"LISA run failed"`.
- **iOS:** `apns.aps` carries `sound: "default"`, `badge: 1`; `chatId`/`runId` are in the
  APNS payload for the notification service extension.
- **Android:** sent `priority: "high"` to wake from Doze.
- **Web deep link:** `/dashboard/assistant/${chatId}`.

### Handling taps

```dart
FirebaseMessaging.onMessage.listen((m) {                 // foreground
  final chatId = m.data['chatId']; if (chatId != null) showInAppBanner(chatId: chatId);
});
FirebaseMessaging.onMessageOpenedApp.listen((m) {        // background tap
  final chatId = m.data['chatId']; if (chatId != null) navigateToChat(chatId);
});
final initial = await FirebaseMessaging.instance.getInitialMessage(); // cold start
if (initial != null) {
  final chatId = initial.data['chatId']; if (chatId != null) navigateToChat(chatId);
}
```

After navigating, run the resume algorithm to re-attach to any in-flight run.

---

## Cases

```
GET  /cases/list
→ 200 { "cases": [{ "id","name","caseType","status","description","clientName",
                    "lawyerId","lawyerName","created","updated" }] }

GET  /cases/:caseId
→ 200 { ...case fields..., "summary", "nextSteps",
        "collaborators": [{ "id","name","email" }], "lawyerName" }   | 404

POST /cases/create
Body: { "name": "...", "caseType": "...", "clientName"?: "...", "description"?: "..." }
→ 200 { "id","name","caseType","status":"Open","clientName","description","created" }
```

`name` + `caseType` are required on create (else `400`). Listed cases are those where the
user is the assigned lawyer or a collaborator.

---

## Vault (case documents)

Backed by the PocketBase `documents` collection. Folders are rows with
`fileType: "folder"`.

| Method | Path | Notes |
|---|---|---|
| GET | `/vault/list?caseId=&parent=&page=&perPage=&search=` | `caseId` required; `parent=""` for root, or a folder id; optional `search` (name); folders sort first |
| GET | `/vault/search?caseId=&q=` | Files only; matches name/summary |
| GET | `/vault/download?id=` | Returns `{ id, name, url, fileType, fileSize }`; the `url` is a direct PB file URL (no auth header needed); `400` for a folder |
| GET | `/vault/:docId` | Metadata + `uploadedBy`, `approvedByUser` |
| PATCH | `/vault/:docId` | Body `{ "name" }` |
| DELETE | `/vault/:docId` | Recursive for folders |
| POST | `/vault/:docId/approve` | Body `{ "approved": true\|false }` |
| POST | `/vault/upload` | `multipart/form-data`: `file`, `name`, `caseId` (req); `fileType`, `parent` (opt); **≤50 MB** |
| POST | `/vault/folder` | Body `{ "name", "caseId", "parent"? }` |

List item shape: `{ id, name, file, fileType, fileSize, caseId, parent, approved,
approvedBy, approvedAt, created, updated, uploadedBy }`.

---

## PocketBase collections (mobile-relevant)

| Collection | Key fields | Purpose |
|---|---|---|
| `chats` | `id`, `userId`, `caseId`, `metadata.title` | One per conversation |
| `chat_messages` | `chat_id`, `role`, `content_json.parts` | Immutable turn history |
| `agent_runs` | `chat_id`, `status`, `partial_text`, `events`, `usage`, `cost`, `cancel_requested` | Live run state — the source of truth for a run |
| `documents` | `caseId`, `name`, `parent`, `fileType` | Vault files & folders |
| `cases` | `id`, `name`, `caseType`, `status`, `lawyerId`, `collaborators` | Legal cases |
| `push_tokens` | `user_id`, `token`, `platform` | FCM tokens per device |
| `chat_presence` | `user_id`, `client_id`, `chat_id`, `platform` | Drives push gating |

Subscribe to `agent_runs` via PocketBase realtime for the lowest-latency status display
when holding an SSE stream open isn't practical.

---

## Feature parity checklist

| Feature | Mobile API |
|---|---|
| Streaming text | ✅ `text` SSE events |
| Extended thinking / reasoning | ✅ `reasoning` SSE events |
| Tool-use step display | ✅ `tool_start` / `tool_end` |
| Subagent delegation display | ✅ `*_agent` tool names |
| Plan-first / approval | ✅ `planFirst` → `present_plan` → `approvedPlan` |
| Case-search toggle | ✅ `chats.case_search_enabled` (per-chat PB record, worker reads per run; default OFF) |
| Assistant mode (v3) | ✅ `chats.assistant_mode` / `PATCH /assistant/:id {assistantMode}` / `mode` in send body |
| Model + effort used per answer (v3) | ✅ `GET /runs/:runId` → `routing.label`; `chat_messages.usage.routing` |
| Conversation continuity / prompt-cache reuse (v3) | ✅ server-side, transparent (same chat, same model, unedited history) |
| Attached vault docs | ✅ `attachedDocs` in send body |
| Message edit + branch | ✅ `editCutoff` in send body |
| Cross-device resume | ✅ reconnect via `/runs/:runId/events` |
| Cancel in-flight run | ✅ `POST /assistant/:chatId/cancel` |
| Usage / cost | ✅ `GET /runs/:runId` |
| Presence-gated push (iOS/Android) | ✅ `/presence` + `/push-tokens` |
| Conversation compaction & infinite history | ✅ server-side, transparent |

---

## Flutter packages

```yaml
dependencies:
  http: ^1.2.0           # streaming HTTP
  pocketbase: ^0.18.0    # PocketBase Dart SDK (realtime + CRUD)
  firebase_core: ^3.0.0
  firebase_messaging: ^15.0.0
```

---

## v4 — firm tenancy and deep retrieval (server-side only, so far)

v4 added firm tenancy, passage-level vault retrieval and the firm knowledge
library. **No existing mobile endpoint changed shape**, so the Flutter client
keeps working untouched. Three things are worth knowing before the next mobile
release.

### 1. Two new failure codes on any send endpoint

`POST /api/mobile/assistant`, `/assistant/send` and every job producer can now
return **402** with a *firm* budget error alongside the existing per-user quota
error. Both are 402; they differ by `code`:

```json
{ "error": "…", "code": "quota_exceeded",     "cap": 100, "spent": 100 }
{ "error": "…", "code": "org_budget_exceeded", "budget": 4000, "spend": 4000 }
```

The existing 402 handling will already surface `error`, which is written to read
correctly for a user ("Wilson & Cole has reached its firm-wide monthly AI budget.
A firm administrator can raise it in Settings > Firm."). Distinguishing the two
codes only matters if the client offers a "raise my cap" action — that action is
wrong for `org_budget_exceeded`, where the user cannot fix it themselves.

### 2. Capabilities are now firm-scoped

`GET /api/capabilities` returns the same `capabilities` map as before, resolved
as code defaults → platform record → the caller's firm's overrides → plan mask.
It now also returns:

```json
{
  "capabilities": { "...": true },
  "scope": "organization" | "platform",
  "canEdit": false,
  "lockedByPlan": ["sso_saml", "data_residency"],
  "plan": "professional"
}
```

Clients that read only `capabilities` need no change. Two new ids matter for
mobile: `semantic_search` (deep vault retrieval) and `firm_knowledge`.

### 3. Endpoints mobile does not have yet

These exist on web and have **no mobile equivalent**. Worth adding in this order:

| Web route | Why mobile wants it |
|---|---|
| `POST /api/retrieval/search` | Passage search over a matter's documents, returning `{ text, citation, documentId, pageFrom }`. This is the single most useful thing to add to the mobile vault — "what does the lease say about subletting" answered on a phone, with the page number. |
| `GET /api/retrieval/index?caseId=` | Index coverage, so the vault can say "12 of 40 documents indexed" instead of returning nothing and looking broken. |
| `GET /api/org` | The caller's firm, role, seat usage and budget. Returns 200 with `org: null` for a user in no firm — render the personal experience, do not treat it as an error. |

`POST /api/retrieval/index` is triggered automatically after a web upload. Mobile
uploads currently do **not** trigger it, so a document uploaded from the phone is
not searchable until someone opens that vault on the web or the case is indexed
again. Adding the same fire-and-forget call after
`POST /api/mobile/vault/upload` closes that gap — it deduplicates on the case, so
calling it after every upload is safe.

### 4. The add-in pairing flow is reusable

v4 added `/api/addin/pair` and `/api/addin/pair/exchange` for the Word task
pane: a signed-in web session mints a one-time 8-character code, and another
client exchanges it for that session's bearer token
(`lib/addin/pairing.ts`).

That is a better first-run experience than the current mobile sign-in for a
user who is already signed in on their laptop, and it costs nothing to adopt —
pass `{ client: "ios" }` or `{ client: "android" }` when minting. The token
returned is an ordinary PocketBase token, so nothing else in the mobile client
changes.
