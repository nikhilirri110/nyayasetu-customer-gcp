# CouncilGPT — 8-minute matter demo

**Setup (before the meeting):** `docker compose -f docker-compose.v5.yml up -d pocketbase`, then `cd engine && npx tsx src/index.ts`, then `npx next dev -p 3100`. Open http://localhost:3100 and sign in as **Jordan Smith** (partner). The Meridian matter is pre-run and holds one pending approval. Heska (real SEC documents) is waiting on a lawyer decision.

> Principle: never demo a chat box first. Open the matter.

| # | Beat | Click | Say |
|---|---|---|---|
| 1 | **Landing** (optional, 30 s) | `/` | "Give Lisa the objective. Keep the judgment." |
| 2 | **Today** | Sidebar → Today | "Here's what changed overnight, what Lisa did, and what needs me. Nothing else." |
| 3 | **Matter cockpit** | Meridian Acquisition | Goal, health, Lisa's plan with ✓ ● ○ 🔒. "Lisa compiled this plan from one sentence. Every step has a risk class, and the policy engine decides what runs automatically." |
| 4 | **Plan tab** | Plan | Show the policy column: *External communication, requires attorney approval.* "The model can't talk its way past this. The policy is code, not a prompt." |
| 5 | **Evidence** | Issues → Kestrel MSA §9.2 → clause chip | The drawer opens with the exact span highlighted, **"Verbatim · verified against source"**, the version hash, the client playbook next to the contract, and the Council's view. "Lisa doesn't ask you to trust a confidence score. She shows you the record." |
| 6 | **Judgment** | Issues → filter "Resolved" | "Lisa brought me 6 decisions, not 36. Four came from two independent model families *disagreeing*. That's exactly when a lawyer should look." |
| 7 | **Work product** | Work → Diligence memo | Every footnote chip opens its source. "41 of 41 citations resolve character-for-character. Anything that can't be proven is excluded." Download the Word file. |
| 8 | **Approval** | Approvals → "Send external email" | Consequence card: recipients, basis, unresolved issues, policy. Edit one line, then **Approve & send**. "What's sent is exactly what I approved. It's hashed and audited." |
| 9 | **What changed** | Documents → drop `demo/meridian/incoming/*` (Northwind amendment, Whitfield email, disclosure supplement) | Watch Lisa start an update run: Northwind goes low → high, a new closing condition lands on the calendar, a reply is drafted and held for approval. The supplement is flagged: *"Contains instruction-like text — treated as data."* |
| 10 | **Audit** | Activity tab → "Chain verified ✓" → Export CSV | "Every action — Lisa's, the policy engine's, mine — is in a tamper-evident chain." |
| 11 | **Real data + proof** | Heska matter; Admin → Evaluations | "Same engine on the real Mars–Heska deal from SEC EDGAR. On CUAD, 320 expert-labelled judgments across 40 real contracts: F1 0.936, and 98% of quotes verified verbatim." |
| 12 | **Governance** | Admin → Model governance / Compliance | Approved models, ZDR routing, fail-closed residency (show the India matter blocked), and your 52-control go-live checklist, live. |
| 13 | **Ethical wall** | Switch user → Daniel Cho → Meridian | "Screened from this matter." The attempt is in the audit log. |

**If asked "How is this different from Harvey or Legora?"** They have agents, workflows and checkpoints. We make three things provable. (1) A quote is either verified against the source version by code or it is excluded. (2) The policy is deterministic and outside the model. (3) The matter's state and audit trail persist and can be verified. Also: two independent model families, and the lawyer sees only real disagreements.

**Fallbacks:**
- If a live model call is slow, stay on the pre-run Meridian.
- If you can't be online, everything except research and the Council's second family runs locally against your subscription.
