# CouncilGPT integrations: Claude Code, Claude.ai, ChatGPT

Lawyers can use CouncilGPT from Claude Code, Claude.ai and ChatGPT through one **remote MCP server** at `<origin>/api/mcp`. Every call runs as a named lawyer, inside that lawyer's matter boundary (team membership and ethical walls), under the matter's client AI policy, and lands in the hash-chained audit trail. **No tool can approve a plan, resolve a judgment call, or approve or send anything.** Those decisions stay in CouncilGPT with a named lawyer.

## Connect

### Claude Code
1. In CouncilGPT, open **Settings → Claude Code** and click **Create token**. The token is shown once.
2. Run the command it shows:
   ```
   claude mcp add --transport http councilgpt https://<origin>/api/mcp --header "Authorization: Bearer cgpt_…"
   ```
3. Ask, for example: "Using councilgpt, summarise the open judgment calls on the Heska matter."

For a one-off run, pass a config file: `claude -p "…" --mcp-config mcp.json --allowedTools "mcp__councilgpt__*"`, where `mcp.json` is `{ "mcpServers": { "councilgpt": { "type": "http", "url": "https://<origin>/api/mcp", "headers": { "Authorization": "Bearer cgpt_…" } } } }`.

Claude Code can also connect with OAuth instead of a token: run `claude mcp add --transport http councilgpt https://<origin>/api/mcp` with no header, then `/mcp` → Authenticate.

### Claude.ai
Go to Settings → Connectors → **Add custom connector** and paste `https://<origin>/api/mcp`. Claude registers itself, sends you to the CouncilGPT consent page, and you sign in and approve.

### ChatGPT
Go to Settings → Apps & Connectors → **Create** (developer mode) and paste `https://<origin>/api/mcp` with OAuth authentication. The flow is the same as Claude.ai.

### Word and Outlook
Go to **Settings → Word & Outlook → Get pairing code**. You get a one-time code that is valid for 10 minutes; enter it in the add-in. Manifests are at `/addins/word/manifest.xml` and `/addins/outlook/manifest.xml` (see `OFFICE.md`).

The connectors need a public HTTPS origin. `localhost` works for Claude Code only. Behind a proxy that rewrites `Host`, set `OS_PUBLIC_ORIGIN=https://app.example.com`. Otherwise the request origin (including `x-forwarded-host` and `x-forwarded-proto`) is used as the issuer and resource.

## Tools

| Tool | Scope | What it does |
|---|---|---|
| `list_matters` | matters:read | Your matters: name, number, client, phase, Lisa state, health |
| `get_matter` | matters:read | Objective, deal facts, health, current plan steps with status, open judgment calls with readings, pending approvals, next deadlines |
| `search_matter` | lisa:ask | Passages from the matter record, each with document and § locator |
| `list_issues` | matters:read | Issues filtered by severity, status or topic, with up to 3 verified quotes each |
| `get_evidence` | matters:read | All evidence for one issue: quotes, verification match, locator, page, authority type, lawyer-reviewed flag |
| `ask_lisa` | lisa:ask | A grounded answer with `[P1]` citations (10–60 s) |
| `review_text` | lisa:ask | Findings on pasted text against the matter or firm playbook, with verified quotes |
| `draft` | lisa:ask | A draft plus Lisa's notes. Nothing is sent. |
| `propose_objective` | lisa:objective | Creates a plan in `compiling`. It **does not run** until a lawyer approves it in CouncilGPT. Partner, associate or admin only. |
| `search` | matters:read | OpenAI deep-research contract: searches every matter you can see and returns `{results:[{id,title,url}]}`. Ids are `src:<sourceId>#<start>-<end>` for passages (needs lisa:ask) and `issue:<id>` for issues. |
| `fetch` | matters:read | `{id,title,text,url,metadata}`: the passage with its § locator and context, or the issue with its readings and verified quotes. The url deep-links into the matter cockpit. |
| `list_work_product` / `get_work_product` | matters:read | Work product metadata, and the markdown with numbered citations and their verification |

Matters can be referenced by id or by matter number (e.g. `23-0412`). Each tool returns concise text plus `structuredContent`. Read tools are annotated `readOnlyHint`.

## Security model

- **Transport.** Streamable HTTP, stateless, JSON responses (`POST /api/mcp`). `GET` and `DELETE` return 405. CORS is open because the bearer token is the credential and there are no cookies.
- **Authentication.** Only `Authorization: Bearer cgpt_…` is accepted. Browser session tokens are rejected at `/api/mcp`. A missing or invalid token gets `401` with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"` (RFC 9728), which is how Claude and ChatGPT discover OAuth.
- **Tokens.** `cgpt_` plus 32 random bytes. Only the SHA-256 hash is stored in `api_tokens`. Tokens are bound to one user, expire (personal tokens after 90 days, OAuth access tokens after 30), and can be revoked in Settings → Connected apps. `last_used` is tracked.
- **Boundary.** Every tool resolves the matter and enforces same firm, team membership and no ethical wall. The rule is identical to `requireMatter`, and a wall hit writes `access.denied`. Engine calls (`quick`) re-check the client AI policy and residency and meter model use.
- **Scopes.** `matters:read`, `lisa:ask`, `lisa:objective`, chosen at consent and enforced per tool.
- **Audit.** Every call writes `mcp.<tool>` with `actor_type: integration` and label "<lawyer> via <client>" to the per-firm hash chain. The OAuth events are `oauth.consent`, `oauth.denied` and `oauth.token`. The Settings events are `token.created`, `token.revoked`, `addin.pairing`, `user.profile` and `user.password`.
- **Governance.** No MCP tool approves plans, resolves judgment calls, approves work product or sends email. `propose_objective` stops at a compiled plan that waits for a lawyer's approval in the product.

### OAuth 2.1 (MCP authorization spec 2025-06-18)
| Endpoint | Purpose |
|---|---|
| `/.well-known/oauth-protected-resource` (also `…/api/mcp`) | RFC 9728 resource metadata |
| `/.well-known/oauth-authorization-server`, `/.well-known/openid-configuration` | RFC 8414 metadata (issuer is the origin) |
| `POST /api/oauth/register` | RFC 7591 dynamic client registration. Public clients (`none`) are allowed; `client_secret_post` and `client_secret_basic` are supported. Redirects must be HTTPS or HTTP loopback (any port, per RFC 8252). |
| `/oauth/authorize` | Consent page. Signs the lawyer in inline if needed. **PKCE S256 is required.** `resource` must equal `<origin>/api/mcp` when sent. Returns `code`, `state` and `iss`. |
| `POST /api/oauth/token` | `authorization_code` (PKCE verified, single-use code, 10 minutes) and `refresh_token` (rotated and single-use). Accepts form-encoded or JSON bodies. |
| `POST /api/oauth/revoke` | RFC 7009 |

Refresh tokens use a distinct `cgptr_` prefix. The `requireUser` and MCP checks both reject them as bearer tokens. They are stored as `api_tokens` rows named `refresh:<client>`, valid for 90 days and bound to the `client_id`. The authorize endpoint only accepts a real browser session, so an integration token can never mint new access. The same rule applies to `/api/os/tokens/**`.

## Settings (`/settings`)
Settings has five sections: Profile (name, title, password; the current password is required), Connected apps (OAuth apps are grouped per client; revoking one revokes all of that client's tokens), Claude Code (one-click token and command), ChatGPT & Claude.ai (connector URL and steps), and Word & Outlook (pairing code with a countdown, plus manifest links). Routes: `GET/POST/DELETE /api/os/tokens`, `POST /api/os/tokens/pair`, `POST /api/os/tokens/profile`.

## Verified
- The MCP SDK client (Streamable HTTP) called all tools on Heska except `propose_objective`. A non-team user got "You are not on this matter team", and a revoked token got 401.
- Real Claude Code (`claude -p … --mcp-config`, run with `claude-sonnet-5`) listed the matters and summarised all six Heska judgment calls.
- The OAuth flow was run end to end: registration, then consent in Chrome, then code and token. Code replay was refused. The refresh token was refused as a bearer token. Rotation worked. A narrowed scope blocked `propose_objective`.

## Known gaps
- Personal tokens always carry all three scopes, and there is no per-token scope picker yet.
- `/api/oauth/register` and `/api/oauth/token` are rate limited to 20 requests per minute per IP, in memory. That limit is per instance, so add an edge limit for multi-instance deployments.
- Old OAuth access tokens are not revoked when a refresh token is rotated. They expire after 30 days, or immediately when the app is disconnected.
