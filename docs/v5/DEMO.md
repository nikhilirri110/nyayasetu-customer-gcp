# CouncilGPT OS: live demo runbook (for a demo agent)

Follow these steps to demo every module in a browser. All matter data is **real** (SEC EDGAR filings and CUAD). The app runs locally.

## 0. Preconditions (check before starting)

| Service | Check | Expected |
|---|---|---|
| App (Next dev) | `curl -s -o /dev/null -w "%{http_code}" localhost:3100/login` | `200` |
| Lisa engine | `curl -s localhost:8787/healthz` | `{"ok":true,...}` |
| PocketBase | `curl -s localhost:8091/api/health` | `API is healthy` |

If something is down:
- **PocketBase:** `docker compose -f docker-compose.v5.yml up -d pocketbase`
- **Engine:** `cd engine && npx tsx src/index.ts` (run in the background)
- **App:** `npx next dev -p 3100`

**Browser:** use the claude-in-chrome tools on **Browser 1** (Windows, deviceId `533a6532-4f33-4343-b7cd-97ba07e0f2bc`). Load them in one ToolSearch call:
`select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__find,mcp__claude-in-chrome__browser_batch,mcp__claude-in-chrome__get_page_text,mcp__claude-in-chrome__read_console_messages,mcp__claude-in-chrome__tabs_close_mcp`

Then:
- Create **one** tab. More tabs exhaust the browser's 6 connections to localhost and pages hang on skeletons.
- Use `browser_batch`, and take screenshots at `scale: 0.6`.
- Close the tab at the end.

**Sign-in:** go to `http://localhost:3100/login` and click the one-click demo account **Jordan Smith (Partner)**. Do not type passwords. The browser may already be signed in.

| Demo account | Role | Use it to show |
|---|---|---|
| Jordan Smith | Partner | Main demo user |
| Anika Rao | Associate | Approvals are blocked for non-partners |
| Maya Chen | Admin | Admin screens |
| Daniel Cho | Associate | Ethical wall: screened from both matters |

## Live data IDs

| Matter | Number | ID | State |
|---|---|---|---|
| Project Carnation — ChemoCentryx (Amgen, 2022, $3.7B, 25 SEC exhibits) | 22-1020 | `n0iy0njdj0jt3ov` | Waiting on ~5 judgment calls; review grid complete |
| Project Helsinki — Heska (Mars/Antech, 2023, ~$1.3B, 24 SEC exhibits) | 23-0412 | `68rdcc2y0nwu5i0` | Waiting on 6 judgment calls; change-of-control grid complete |

## Talk track

Keep each point to one line. These are the phrases to use:

- "Give Lisa the objective. Keep the judgment."
- "Every quote is checked against the source by code. If it can't be proven, it's excluded."
- "The policy is code, not a prompt. External actions always stop for a named lawyer."
- "Two independent model families review each other. You only see real disagreements."

---

## Modules, in order (~15 min)

### 1. Landing page — `/`
- Wait about 8 s for the hero animation (objective → plan → judgment card).
- Say: the product is built around the matter, not a chat box.
- Note: the marketing example is fictional on purpose. Everything in the product is real.

### 2. Today — `/today`
- **Expect:** "Good morning/afternoon, Jordan", a count of matters needing attention, a **Needs your judgment** list (cards with Reading A / Reading B side by side), Lisa is working, Coming up, and What changed.
- **Click:** "Review evidence" on any card. The Evidence Drawer opens.
- **Close:** press `Escape`.

### 3. Matter Cockpit — `/matters/n0iy0njdj0jt3ov`
- **Overview:** stat tiles, Lisa's plan (✓ done, ⚖ waiting for judgment, ○ queued), and the judgment cards on the right.
- **Plan tab** (`?tab=plan`): the objective, Lisa's summary, her **assumptions** and **questions for you**, and every step with its risk class and policy decision (e.g. "Internal derivation — permitted automatically").

### 4. Issue register and judgment — `?tab=issues`
- **Show:** the dense register (Ref, severity, issue, counterparty, clause, consent, status, Council, Jev check). Filters include "Needs judgment".
- **Click:** a row with **Needs judgment**. The issue panel opens with:
  - Lisa's analysis
  - **Client playbook says / Contract says** side by side, with a verified quote
  - Recommendation and action required
  - The Council (two reviewers)
- **Record a decision:** type a decision in "Your judgment", then click **Resolve**.
  - **Expected:** toast "Decision recorded — Lisa will carry it forward", the status becomes **Decided**, and the judgment count drops.
  - Only do this if the user asks: resolving the last one makes Lisa continue to the memo, which takes minutes.

### 5. Evidence Drawer, "show me why"
- **From:** any clause chip, grid cell or "Review evidence" link.
- **Expect:**
  - The real source passage with the exact span highlighted **green**.
  - A **"Verbatim · verified against source"** pill.
  - Provenance: clause, version, **version hash** and character offsets.
  - A "Mark reviewed" button, which writes to the audit trail.
- **Note:** if the highlight is off-screen, scroll inside the passage box.

### 6. Review grid (tabular review) — `?tab=review`
- **Expect:** "Change-of-Control and Assignment Grid", 25 documents × 6 questions, **"71 of 72 answers verified against source"**, with a sticky document column and header.
- **Click:** the "Collaboration and License Agreement … Vifor … CCX140" row, first column ("Yes, likely met"). The drawer shows the real §1.18 "Change of Control" definition.
- **Optional:** "New grid" opens the composer (templates, question builder, fast screen). Don't start one unless asked (~5 min).

### 7. Documents — `?tab=documents`
- **Show:** the folder tree, status dots (reviewed), and issue counts.
- **Click:** a document. The reader shows § locators in the margin, and clicking an issue scrolls to its highlighted span.
- **Mention:** uploading here triggers a "what changed" re-review automatically.

### 8. Lisa, matter Q&A — `?tab=lisa`
- **Type** a question, e.g. "Which contracts need consent before closing?", then click the **Send** button.
  - **Known bug:** pressing Enter does not send. Use the Send button (`find` "Send button").
- **Expect:** "Lisa is reading the matter record…", then a cited answer with numbered passage chips that open the drawer.
- **Known issue:** this path can take 1–3 minutes (being optimised). While waiting, show modules 12–14 and come back.
- **Faster alternative:** the ⌘K palette (`Ctrl+K`) → pick the matter → "Ask Lisa".

### 9. Work product — `/work` and `/work/<id>`
- **Library table:** kind, version, status, and a "citations verified x/y" bar.
- **Open the grid work product:** use the Table | Document toggle; clause chips open evidence; offer CSV and Word downloads.
- There is no Meridian memo any more. Memos appear on a matter once its judgments are resolved and Lisa drafts one.

### 10. Approvals — `/approvals`
- May be empty. If so, say: "Nothing consequential happens without a named lawyer. Approvals land here with who, what and why before anything leaves the firm."
- If one exists, show the card:
  - action, recipients, basis, unresolved issues, policy
  - "Who must approve" (a partner)
  - editable email and "What happens when you approve"
- Switching to Anika (associate) shows Approve disabled with the reason.

### 11. Library — `/library`
Four tabs:
- **Playbooks:** "Buy-side M&A diligence — firm standard"; inline-editable positions; "Import from a document".
- **Clauses:** 58 real clauses with search and filters. Open one to see its guidance and fallback.
- **Templates & precedents:** the uploaded firm documents and "Draft from this".
- **Search:** try "change of control". Results are grouped: clauses, playbook positions, matter documents across both matters.

### 12. Admin, Governance & trust — `/admin`

| Tab | Show |
|---|---|
| Model governance | Approved models: Claude Opus 5.5 and Sonnet 5, plus GPT-6 Sol as the independent Council (US, ZDR) and Jev for calibrated checks. Say "Fail closed." Toggles for decision checks, independent Council and single-region |
| Policies | Risk classes 0–4 and the capability registry |
| Compliance readiness | The firm's 52 go-live controls from the workbook, with editable status |
| Audit & integrity (`#audit`) | "**Intact — no tampering detected**", event count, 0 mismatches, and the live event feed |
| Evaluations (`#evaluations`) | CUAD: 40 real contracts, 320 expert judgments. Lisa **F1 93.6%**, **98.4% quotes verified verbatim**, 95.4% overlap with the expert span; Jev baseline 91.5% |
| People | Users, roles, invite links, deactivate |

### 13. Settings and integrations — `/settings`
- **Profile**, and **Connected apps** (revocable; the second click confirms within 4 s).
- **Claude Code:** "Create token" shows the `claude mcp add --transport http councilgpt …/api/mcp --header "Authorization: Bearer …"` command. Revoke any token created during the demo.
- **ChatGPT & Claude.ai:** connector URL `…/api/mcp` with OAuth sign-in. There are 13 MCP tools, including ChatGPT deep research `search` and `fetch`. MCP can read, ask and propose; it can never approve.
- **Word & Outlook:** "Get pairing code" (10-minute code).

### 14. Word and Outlook add-ins (preview) — `/addin/word?preview=1`, `/addin/outlook?preview=1`
- Without pairing, you see the "Connect Word to CouncilGPT" pairing screen. **A demo agent must not type the pairing code** (it is a credential). Show the screen and describe the flow instead.
- **Features:**
  - **Word:** Review against the playbook (verified quotes, jump to clause, add as comment), Redline as **tracked changes**, Ask, Draft, clause library, Save to matter.
  - **Outlook:** Summarise, Draft reply (the lawyer sends), Add to matter.
- Real Word and Outlook testing needs the production HTTPS domain.

### 15. Ethical wall (optional)
- User menu → Switch demo user → **Daniel Cho**, then open `/matters/n0iy0njdj0jt3ov`.
- **Expect:** "You're screened from this matter" and no data. The attempt is audited.
- Switch back to Jordan.

### 16. New matter (optional, no spend) — `/matters/new`
- Walk the six steps: identity → people & walls → sources → client AI policy (India single-region shows "fail closed") → execution policy (classes 3 and 4 locked) → objective.
- **Do not submit** unless asked.

---

## Don'ts
- Don't approve or send anything, resolve the last judgment on a matter, start new plans or grids, or upload files unless the user asks. Each of these triggers minutes of model work on the shared subscription.
- Don't type passwords or pairing codes into the browser.
- Don't open multiple app tabs.
- If a page sits on skeletons, close extra tabs and reload.
- If the engine shows "Paused: model capacity reached", the Claude subscription limit was hit. Lisa resumes automatically. Say so and continue with non-AI screens.

## Known issues (as of this build)
1. The Lisa matter chat doesn't send on Enter, only on the Send button. Answers can take 1–3 minutes.
2. Whole-document Review in the Word pane takes 1–2 minutes.
3. The landing page uses a fictional example by design. Real client names in marketing would imply a relationship.
