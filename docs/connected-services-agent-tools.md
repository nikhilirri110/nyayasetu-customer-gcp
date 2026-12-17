# Connected Services Agent Tools

## Purpose

Allow the LISA agent worker to use a user's connected Google and Microsoft
services while preventing the agent from taking any action that leaves LISA
without that user's confirmation.

This document is the implementation task and safety contract. Connector tools
must not be added in a weaker form.

### Amendment, 2026-08-04 — reads are direct, actions stay gated

This branch was merged into `predev`, which had independently shipped a direct
connector tool set (`agent-worker/src/tools/connector-tools.ts`). Rather than
keep two overlapping systems — which would have left an ungated
`gmail_send_message` sitting next to the gate and made the gate bypassable —
the two were split by direction of data flow:

- **Reads are direct and unconfirmed.** Searching and reading mail, calendar,
  Drive and Sheets go through `connector-tools.ts` with no card. Reading is
  reversible, and a confirmation click in front of every lookup made the agent
  unusable for the "check what opposing counsel sent" case that motivated
  connectors.
- **Everything outbound stays gated.** Sending, drafting, calendar/meeting
  creation and spreadsheet updates go through this document's flow, unchanged.
  So do OneDrive/SharePoint and Teams reads, which have no direct tool.

`connector-tools.ts` still *defines* its send/create handlers — they are what
`scripts/smoke-connectors.mts` exercises — but `buildConnectorToolList` filters
them out by default, so the agent is never handed one. Safety rule 2 below is
amended accordingly; every other rule holds as written.

## Implementation Status

As of 2026-07-31, the first end-to-end implementation is present on the
`predev-microsoft` branch:

- The custom `connected-services` in-process MCP is implemented and registered.
- Request and approved-execution tools are conditionally allowlisted; they are
  never available in the same run.
- The request tool stores an exact normalized action and performs no provider
  API call.
- The approval/rejection API and web confirmation card are implemented.
- The approved execution run has no editable tool arguments.
- Ownership, expiry, integrity, and single-execution locking are enforced before
  token lookup.
- Google Workspace and Microsoft Graph adapters are implemented for the initial
  operation catalog below.
- The complete agent-worker test suite passes (167 tests, including 12 new
  connector tests).

Not deployed yet:

- The agent-worker Cloud Run service still needs the Google/Microsoft OAuth
  client secrets documented in `agent-worker/.env.example`.
- Live staging tests against real Google and Microsoft accounts are still
  required before enabling the feature for users.

Runtime checkpoint on 2026-07-31:

- `connector_action_requests` and `connector_action_executions` were created and
  verified in staging PocketBase.
- The local Next.js app is running on `http://localhost:3000`.
- The local agent worker is running on `http://localhost:8080` and its health
  endpoint returns HTTP 200.
- The local worker process received the Microsoft connector credentials from the
  existing root environment without copying secret values into source files.

## Situation Today

Google and Microsoft connection setup exists in the Next.js app. The
`connected-services` MCP now makes it available to the agent only through the
confirmation flow described below.

Current agent MCP servers:

| MCP server | File | Current function |
| --- | --- | --- |
| `councilgpt` | `agent-worker/src/tools/pocketbase-tools.ts` | Case vault search, file reading, document saving, and plan presentation |
| `courtlistener` | `agent-worker/src/tools/courtlistener-tools.ts` | U.S. case-law search and citation verification |
| `indiankanoon` | `agent-worker/src/tools/indiankanoon-tools.ts` | Indian case-law search (caller-written keywords) and document fetch |
| `indiacode` | `agent-worker/src/tools/indiacode-tools.ts` | Cross-checks an Act section against India Code (official government repository) — separately toggleable so it can be turned off without disabling Indian Kanoon search |
| `connected-services` | `agent-worker/src/tools/connected-services-tools.ts` | Confirmation requests and exact approved Google/Microsoft execution |
| `connectors` | `agent-worker/src/tools/connector-tools.ts` | Direct, unconfirmed READS of the user's connected Gmail / Calendar / Drive / Sheets / Outlook (see the 2026-08-04 amendment) |

Current connector code:

| Path | Current function |
| --- | --- |
| `lib/connectors/shared.ts` | Shared provider IDs, OAuth state signing, and Google/Microsoft provider mapping |
| `lib/connectors/google-connectors.ts` | Google OAuth URL, callback token exchange, refresh, and revoke logic |
| `lib/connectors/microsoft-connectors.ts` | Microsoft OAuth URL, callback token exchange, refresh, and Graph account lookup |
| `app/api/connectors/google/*` | Google connect and callback routes |
| `app/api/connectors/microsoft/*` | Microsoft connect and callback routes |
| `app/api/connectors/[provider]/disconnect/route.ts` | User-initiated connector disconnect; this is not an agent tool |
| `app/api/connectors/route.ts` | Returns connected-service status to the authenticated settings UI |
| `components/settings/connectors-panel.tsx` | Connect/disconnect user interface |
| `pocketbase/connectors_collection.json` | Per-user connector records and server-only token fields |
| `agent-worker/src/agent.ts` | Registers all MCP servers and conditionally exposes connector request or execution |

The Next.js Google and Microsoft OAuth helpers are not MCPs. OAuth connection
and agent tool access remain separate layers; the agent-worker's custom MCP
calls internal vendor adapters after approval.

## Non-Negotiable Safety Rules

1. There are no delete operations in the connector MCP, adapters, schemas, or
   tool descriptions.
2. ~~Every external content read requires confirmation before vendor data is
   fetched.~~ **Amended 2026-08-04** (see the amendment above): reads of mail,
   calendar, Drive and Sheets go through the direct read tools without a
   confirmation. Reads of OneDrive/SharePoint files and Teams messages still
   require confirmation, because they have no direct tool. No read tool of
   either kind may send, create, or modify anything.
3. Every external action requires confirmation before execution. This includes
   drafts, sends, uploads, calendar changes, spreadsheet changes, and meeting
   creation.
4. A prompt instruction is not a confirmation gate. The server must reject an
   unapproved operation even if the agent calls the execution tool.
5. OAuth access and refresh tokens never enter the model context, tool input,
   tool output, UI event stream, or audit log.
6. An approval is bound to one user, one provider, one operation, and one exact
   normalized argument payload. The agent cannot change recipients, query,
   file ID, date range, message body, or any other argument after approval.
7. Approval expires and is single-use. A failed or expired action requires a new
   confirmation. It must never silently retry a send or write.
8. Tool execution resolves connectors with the run's trusted `user_id`; the
   model cannot supply a different user ID.
9. Connected/not-connected status may be supplied to the worker as non-content
   metadata. Account email addresses and provider content are not exposed by
   that status.

## Simplified Flow

```mermaid
flowchart TD
    U[User assigns a task] --> A[Agent runner]
    A --> R[request_connected_service_action]
    R --> V[Validate operation and exact arguments]
    V --> P[(Pending connector action in PocketBase)]
    P --> C[Confirmation card in chat]
    C -->|Reject| X[Action cancelled; no provider API call]
    C -->|Approve| Q[New approved agent run]
    Q --> E[execute_approved_connected_service_action]
    E --> G{Server checks user, approval, expiry, and single-use lock}
    G -->|Invalid| X
    G -->|Valid| T[Token broker loads this user's connector]
    T --> F[Refresh token server-side if required]
    F --> D{Provider adapter}
    D -->|Google| GA[Google Workspace REST APIs]
    D -->|Microsoft| MS[Microsoft Graph REST API]
    GA --> N[Normalized limited result]
    MS --> N
    N --> O[Agent completes the task or answers the user]
```

There are two separate runs:

1. The request run can only propose the exact connector operation. It cannot
   fetch provider data or execute an action.
2. After the user approves, a new run receives a trusted approved-action ID.
   Only that run gets the execution tool. The execution tool has no editable
   action arguments; it executes the payload already approved by the user.

## MCP Decision

One custom in-process MCP server named `connected-services` is implemented in
the agent worker. It does not depend on a third-party Google or Microsoft MCP
server.

The MCP exposes only these two control tools:

| Tool | Function | Calls provider API? |
| --- | --- | --- |
| `request_connected_service_action` | Validates and stores a proposed operation, then returns a confirmation-card payload | No |
| `execute_approved_connected_service_action` | Loads and executes the exact approved operation bound to the current run | Yes, only after server validation |

Google and Microsoft operation handlers are internal adapter functions, not
individually exposed agent tools. This prevents the agent from bypassing the
confirmation flow by calling `read_email` or `send_email` directly.

## Approved Operation Catalog

All operations below pass through the same confirmation gate. `Delete` is not
an operation type.

| Service | Operation | Google implementation | Microsoft implementation |
| --- | --- | --- | --- |
| Email | Search messages | Gmail messages list/search | Graph mail messages search/list |
| Email | Read one message | Gmail message get | Graph message get |
| Email | Create draft | Gmail drafts create | Graph create draft message |
| Email | Send exact approved draft/message | Gmail drafts/messages send | Graph send message/draft |
| Calendar | List events in an exact date range | Google Calendar events list | Graph calendar view |
| Calendar | Create event | Google Calendar events insert | Graph calendar event create |
| Files | Search files | Google Drive files list | Graph DriveItem search |
| Files | Read one exact file | Google Drive export/download | Graph DriveItem content |
| Sheets | Read exact spreadsheet range | Google Sheets values get | Microsoft workbook range get |
| Sheets | Update exact spreadsheet range | Google Sheets values update | Microsoft workbook range update |
| Meetings | Create meeting link | Google Meet spaces create | Graph online meeting/calendar event |
| Teams | List exact team/chat/channel metadata | Not applicable | Graph Teams/chat/channel list |
| Teams | Read messages from one approved location | Not applicable | Graph channel/chat messages list |

Calendar update, file upload, and Teams send are intentionally not registered
in the initial operation enum. Adding any of them requires its own exact schema,
confirmation preview, adapter implementation, and enforcement tests. No delete
operation will be added.

The confirmation card must show a human-readable preview. For reads it shows
the service, account/provider, query or object, date range, and result limit. For
sends and writes it shows recipients/destination, subject/title, body/content
preview, file name, date/time, and all other consequential fields.

## Microsoft Task

Microsoft Graph is now called through the custom `connected-services` MCP. It
does not have a separate MCP server.

Current scopes are sufficient for:

- Outlook message reading, drafts, and sending.
- Outlook calendar reading and writing.
- OneDrive and SharePoint file reading and writing.
- Teams chat and channel message reading.

Teams sending is not currently authorized. Before enabling that operation, add
the least-privileged delegated send scopes to the Microsoft connector OAuth
configuration and obtain any required tenant consent. Until then, the operation
catalog must report Teams send as unavailable; it must not attempt a Graph call.

Microsoft adapter responsibilities:

1. Resolve `outlook_mail`, `outlook_calendar`, `microsoft_files`, or
   `teams_messages` for the trusted run user.
2. Refresh expired tokens through the Microsoft v2 token endpoint.
3. Call only allowlisted Microsoft Graph v1.0 endpoints.
4. Apply fixed response field selection and result limits.
5. Strip HTML and omit unnecessary personal data before returning results to the
   model.
6. Return a reconnect-required error when consent or refresh is invalid.

## Google Task

Google Workspace APIs are now called through the same custom
`connected-services` MCP. Google does not have a separate MCP server.

Current scopes support Gmail, Calendar, Meet, Drive, and Sheets operations, but
the adapter must check the specific connected provider before each operation.
For example, a Sheets token cannot be assumed to include Drive file-search
access.

Google adapter responsibilities:

1. Resolve `gmail`, `google_calendar`, `google_meet`, `google_drive`, or
   `google_sheets` for the trusted run user.
2. Refresh expired access tokens through Google's token endpoint.
3. Call only allowlisted Google Workspace endpoints.
4. Apply fixed response fields and result limits.
5. Decode email/file content safely and return bounded normalized text.
6. Return a reconnect-required error when consent or refresh is invalid.

## Implementation Files

| Path | Change |
| --- | --- |
| `agent-worker/src/tools/connected-services-tools.ts` | New MCP server containing only request and approved-execution tools |
| `agent-worker/src/connectors/types.ts` | New provider, operation, normalized input, and result types; deliberately no delete variant |
| `agent-worker/src/connectors/token-broker.ts` | New per-user connector lookup, refresh, token redaction, and refresh de-duplication |
| `agent-worker/src/connectors/google-api.ts` | New internal Google operation adapter |
| `agent-worker/src/connectors/microsoft-graph.ts` | New internal Microsoft Graph operation adapter |
| `agent-worker/src/connectors/http.ts` | New bounded provider-response and safe error helpers |
| `agent-worker/src/connectors/execute-action.ts` | New request persistence, integrity checks, execution lock, and provider dispatch |
| `agent-worker/src/agent.ts` | Modify MCP registration and allowlist tools according to request-run versus approved-run state |
| `agent-worker/src/server.ts` | Modify run parsing to accept a server-trusted approved connector action ID |
| `agent-worker/src/config.ts` | Add worker connector OAuth client configuration and approval expiry settings |
| `agent-worker/.env.example` | Document worker connector secrets and safe defaults |
| `pocketbase/connector_action_requests_collection.json` | New pending/approved/executing/completed action request schema with ownership and expiry fields |
| `pocketbase/connector_action_executions_collection.json` | New unique execution-lock schema to prevent replay or duplicate sends |
| `app/api/connector-actions/[id]/approve/route.ts` | New authenticated approval endpoint; validates action ownership |
| `app/api/connector-actions/[id]/reject/route.ts` | New authenticated rejection endpoint |
| `lib/agent-runs-server.ts` | Add approved-action side-channel data when creating the follow-up run |
| `app/api/assistant/route.ts` | Accept validated connector-action approval data from the web client |
| `app/api/mobile/assistant/route.ts` | Accept approved connector action IDs for mobile streaming runs |
| `app/api/mobile/assistant/send/route.ts` | Accept approved connector action IDs for mobile background runs |
| `components/connector-action-approval-card.tsx` | New exact read/send/write confirmation card |
| `components/assistant-chat.tsx` | Render the card and dispatch the approved follow-up run |
| `agent-worker/__tests__/connector-token-broker.test.ts` | Test provider-to-connector selection and Google/Microsoft isolation |
| `agent-worker/__tests__/connected-services-tools.test.ts` | Test confirmation enforcement, ownership, expiry, exact stored input, replay locking, and absence of delete operations |

If Teams sending is enabled later, also modify
`lib/connectors/microsoft-connectors.ts` to request the delegated send scopes.
That scope change must be released separately because existing users must grant
new consent.

## Enforcement Verification

Automated and passing:

- No registered operation enum contains a destructive operation.
- The request path performs zero Google or Microsoft HTTP requests.
- Pending, expired, or cross-user actions fail before token lookup.
- Execution uses the exact input stored before approval.
- A unique execution lock allows only one concurrent execution.
- Google and Microsoft operations resolve only to their matching per-user
  connector records.

Still required in staging:

- Verify rejected actions and expired cards remain non-actionable after refresh.
- Inspect persisted run events and production logs to verify tokens never appear.
- Verify provider results are bounded with large mailboxes/files.
- Verify missing or revoked consent returns a reconnect-required response.
- Verify exact recipient/body binding with real Gmail and Outlook sends to
  dedicated staging inboxes.

## Remaining Delivery Order

1. Add connector OAuth client secrets to the staging agent-worker Cloud Run service.
2. Run live confirmation, read, draft, calendar, file, spreadsheet, meeting, and
   email-send tests with dedicated staging accounts.
3. Verify confirmation-card behavior after refresh and on the mobile client.
4. Add calendar update or file upload only as separately reviewed operations.
5. Request new Microsoft consent and consider Teams sending only after the rest
   is verified in staging.
