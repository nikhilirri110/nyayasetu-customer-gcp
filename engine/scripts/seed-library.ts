// Seed the firm library for Ashford Keane:
//  1. the clause library (agent-worker/skills/clause-library/clauses/*.md) → `clauses`
//  2. the firm-standard buy-side M&A diligence playbook (neutral; no deal names)
//     — updates the existing playbook record in place so linked matters keep working.
// Idempotent: clauses upsert on (firm, key).
// Usage: cd engine && npx tsx scripts/seed-library.ts
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../src/pb.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLAUSE_DIR = join(ROOT, 'agent-worker', 'skills', 'clause-library', 'clauses');
const FIRM_SLUG = process.env.FIRM_SLUG || '';
// House style: no em dashes in anything a lawyer reads.
const dd = (s: string) => s.replace(/\s+—\s+/g, ', ').replace(/\*\*\s*—\s*/g, '**: ').replace(/(\w)—(\w)/g, '$1, $2').replace(/—/g, '-');

type Variant = { label: string; text: string };
type Clause = { key: string; title: string; category: string; description: string; tags: string[]; notes: string; body: string; variants: Variant[]; file: string };

function field(block: string, name: string): string {
  const m = block.match(new RegExp(`^- \\*\\*${name.replace(/[/]/g, '\\/')}:\\*\\*\\s*(.*)$`, 'mi'));
  return (m?.[1] || '').trim().replace(/^`|`$/g, '');
}

function parseFile(file: string): Clause[] {
  const md = readFileSync(join(CLAUSE_DIR, file), 'utf8').replace(/\r\n/g, '\n');
  const parts = md.split(/^## /m).slice(1);
  return parts.map((p) => {
    const nl = p.indexOf('\n');
    const title = p.slice(0, nl).trim();
    const rest = p.slice(nl + 1);
    // Text and variant blocks start with a bold line on its own.
    const blocks = rest.split(/^\*\*(.+?)\*\*\s*$/m); // [meta, label1, text1, label2, text2, ...]
    let body = '';
    const variants: Variant[] = [];
    for (let i = 1; i < blocks.length; i += 2) {
      const label = blocks[i].trim();
      const text = (blocks[i + 1] || '').trim();
      if (/^text$/i.test(label)) body = text;
      else variants.push({ label: label.replace(/^Variant\s*[—-]\s*/i, ''), text });
    }
    return {
      key: field(rest, 'id'),
      title,
      category: field(rest, 'category'),
      description: field(rest, 'description'),
      tags: field(rest, 'tags').split(',').map((t) => t.trim()).filter(Boolean),
      notes: field(rest, 'When to use / negotiation notes'),
      body,
      variants,
      file,
    };
  }).filter((c) => c.key && c.body);
}

const JURISDICTIONS: [RegExp, string][] = [
  [/Delaware/i, 'Delaware'], [/New York/i, 'New York'], [/California/i, 'California'],
  [/England and Wales/i, 'England & Wales'], [/Singapore|SIAC/i, 'Singapore'], [/India/i, 'India'],
  [/\bICC\b|international/i, 'International'], [/United States|AAA|JAMS/i, 'United States'],
];
function jurisdictionOf(c: Clause) {
  for (const [re, j] of JURISDICTIONS) if (re.test(c.title)) return j;
  return 'General';
}
function positionOf(c: Clause): 'favorable' | 'balanced' | 'concessive' | 'fallback' {
  if (/mutual|either party|each party|both parties/i.test(c.title + ' ' + c.description)) return 'balanced';
  if (/most favored|exclusivity|audit rights|non-compete|work for hire|trade secret|non-infringement|insurance/i.test(c.title)) return 'favorable';
  if (/disclaimer|limitation of liability|price adjustment/i.test(c.title)) return 'concessive';
  return 'balanced';
}
const CATEGORY_LABEL: Record<string, string> = {
  'dispute-resolution': 'Dispute resolution', 'governing-law': 'Governing law', boilerplate: 'Boilerplate',
  confidentiality: 'Confidentiality', 'force-majeure': 'Force majeure', indemnification: 'Indemnification',
  'intellectual-property': 'Intellectual property', 'limitation-of-liability': 'Limitation of liability',
  'payment-and-commercial': 'Payment & commercial', 'restrictive-covenants': 'Restrictive covenants',
  'data-protection': 'Data protection', termination: 'Termination', warranties: 'Warranties', insurance: 'Insurance',
  compliance: 'Compliance', 'risk-allocation': 'Risk allocation',
};
const label = (cat: string) => CATEGORY_LABEL[cat] || cat.replace(/-/g, ' ').replace(/^\w/, (x) => x.toUpperCase());

// ── Firm-standard buy-side M&A diligence playbook (neutral) ─────────────────
const PLAYBOOK_NAME = 'Buy-side M&A diligence: firm standard';
const PLAYBOOK_MD = `# Buy-side M&A diligence: firm standard

**Practice:** Corporate / M&A (buy-side)
**Owner:** Knowledge management, Corporate group
**Status:** Firm-standard positions. Adapt thresholds to the deal and record client-specific positions on the matter. Terms worse than the fallback go to the responsible partner before signing.

---

## How to use this playbook

For each target contract or document, compare the operative clause to the positions below:

- **Preferred** — what the buyer wants. Confirm and move on.
- **Fallback** — the weakest term the buyer accepts without escalation. Record it in the diligence report.
- **Escalate if** — any term worse than the fallback, or any listed fact pattern. Escalate the same day.
- **Severity** — how to rate the issue in the diligence report (High / Medium / Low).

Structure matters. In a **stock purchase** the target remains the same legal entity: a clause that restricts only "assignment" is generally not triggered by a sale of equity (confirm under the governing law). A clause that expressly covers "change of control", "change in control", a "merger or sale of equity", or a transfer of more than 50% of the equity **is** triggered. Where drafting is unclear (for example, "assign … by operation of law or otherwise" with no change-of-control language), treat the clause as **ambiguous**: rate it at least Medium and flag it for a consent-strategy decision. In an **asset purchase** or a **merger**, treat anti-assignment clauses as triggered unless the contract says otherwise.

Default thresholds (replace per deal): material contract = annual value at or above **$5M**, a top-10 customer or supplier, or a sole-source supplier; material litigation = claims above **$1M**.

---

## 1. Change of control / consent requirements

| | |
|---|---|
| **Preferred** | No change-of-control provision; anti-assignment clause limited to assignment, which a stock sale does not trigger. |
| **Fallback** | Counterparty consent required on change of control, provided consent "shall not be unreasonably withheld" and the contract is not material. |
| **Escalate if** | Consent is required for a material contract; consent is in the counterparty's "sole discretion"; or the contract terminates automatically without consent. |
| **Severity** | High: consent in sole discretion, automatic termination, or a material contract. Medium: consent not to be unreasonably withheld on a non-material contract, or ambiguous drafting. Low: assignment-only restriction not triggered by the deal structure. |

## 2. Termination rights triggered by change of control

| | |
|---|---|
| **Preferred** | No counterparty termination right on change of control. |
| **Fallback** | Termination right on change of control only with at least 90 days' notice and no termination fee above 6 months' average fees. |
| **Escalate if** | Notice under 90 days; any fee above 6 months' average fees; or a termination right held by a customer representing more than 10% of target revenue. |
| **Severity** | High: short notice combined with a fee above 6 months, or a right held by a customer above 10% of revenue. Medium: termination right within the fallback. Low: right limited to acquisitions by named competitors when the buyer is not one (flag and confirm). |

## 3. Termination fees and change-of-control payments to counterparties

| | |
|---|---|
| **Preferred** | None. |
| **Fallback** | Fee payable only on termination for convenience, capped at 6 months' average fees. |
| **Escalate if** | Any fee above 6 months' average fees, or any fee payable because of a change of control. |
| **Severity** | High: fee above 6 months, or aggregate exposure material to price. Medium: fee within the fallback. Low: fee payable only in circumstances within the buyer's control. |

## 4. Exclusivity

| | |
|---|---|
| **Preferred** | No exclusivity granted by the target, or exclusivity that binds only the target. |
| **Fallback** | Exclusivity limited to a defined territory and product set that binds only the target and its subsidiaries. |
| **Escalate if** | Exclusivity or a non-compete binds the target's "Affiliates" as defined to include future controlling entities, which would reach the buyer's group after closing. |
| **Severity** | High: binds the buyer group-wide with no carve-out and no termination right. Medium: binds affiliates, but the target can terminate or convert the exclusivity. Low: binds the target only. |

## 5. Non-compete / non-solicit restrictions on the target

| | |
|---|---|
| **Preferred** | None. |
| **Fallback** | Customary employee non-solicit of 12 months or less. |
| **Escalate if** | Any non-compete binding the target or its affiliates beyond closing. |
| **Severity** | High: binds buyer affiliates. Medium: target-only, 2 years or less. Low: employee non-solicit only. |

## 6. IP ownership and IP rights on change of control

| | |
|---|---|
| **Preferred** | The target owns all IP it uses, or holds perpetual, irrevocable licenses that survive a change of control. |
| **Fallback** | Jointly owned IP with free, unrestricted rights of use for each owner that survive a change of control. |
| **Escalate if** | A counterparty has an option, buy-out right, reversion or license termination over target-owned or jointly owned IP triggered by a change of control; or a core product relies on non-transferable in-licensed IP whose license is silent on change of control. |
| **Severity** | High: a change-of-control buy-out or reversion right over core or joint IP. Medium: a non-assignable in-license silent on change of control for a material product line. Low: the same for a non-core product, or a patent expiring within 12 months. |

## 7. Indebtedness — change-of-control defaults

| | |
|---|---|
| **Preferred** | All funded debt repaid at closing under a customary payoff letter with lien releases. |
| **Fallback** | Lender consent to the change of control, obtained before signing, with no repricing. |
| **Escalate if** | Change of control is an event of default and no payoff letter or consent is in hand 5 business days before closing; or any prepayment premium or make-whole applies. |
| **Severity** | High: change-of-control default with payoff or consent not arranged. Medium: payoff mechanics agreed but not documented. Low: negative covenants that fall away on payoff. |

## 8. Employment — change-of-control payments and Section 280G

| | |
|---|---|
| **Preferred** | Double-trigger severance of no more than 1x (salary + target bonus); no excise-tax gross-ups; 280G stockholder vote obtained before closing (private targets). |
| **Fallback** | Double-trigger severance up to 2x (salary + target bonus) for the CEO only, with a 280G "best-net" cutback. |
| **Escalate if** | Any 280G excise-tax gross-up; any single-trigger payment; or aggregate change-of-control payments not borne by the seller as transaction expenses. |
| **Severity** | High: a 280G gross-up, or material single-trigger payments. Medium: double-trigger severance at the fallback level. Low: standard accrued obligations. |

## 9. Real estate — transfer and change-of-control consents

| | |
|---|---|
| **Preferred** | Lease silent on change of control, or expressly permitting a transfer of equity. |
| **Fallback** | Landlord consent required, "not to be unreasonably withheld", with no recapture right and a nominal fee. |
| **Escalate if** | The lease treats a change in control or transfer of equity as a transfer for a principal operating site; the landlord has a recapture right; or the landlord may require a parent guaranty. |
| **Severity** | High: consent required for a principal operating site. Medium: consent required for an office or non-critical site. Low: notice only. |

## 10. Litigation and disputes

| | |
|---|---|
| **Preferred** | No pending or threatened claims above $250,000. |
| **Fallback** | Pending or threatened claims up to the material-litigation threshold, fully disclosed and covered by a specific indemnity. |
| **Escalate if** | Any pending or threatened claim above the material-litigation threshold, or any dispute with a counterparty that also holds a change-of-control right. |
| **Severity** | High: claim above the threshold. Medium: claim between $250,000 and the threshold. Low: claim below $250,000. |

## 11. Regulatory filings and approvals

| | |
|---|---|
| **Preferred** | No filings required, or filings made before signing. |
| **Fallback** | HSR (or local merger-control) filing within 10 business days after signing, with an outside date allowing at least 90 days beyond the initial waiting period. |
| **Escalate if** | Merger-control filing required and not yet made; a CFIUS or foreign-investment filing required; ITAR registration or DDTC notice required; or export licenses that do not survive the transaction. |
| **Severity** | High: a CFIUS / foreign-investment filing or second-request risk. Medium: merger-control filing required and not yet made. Low: export-controlled items with licenses that survive the deal structure. |

---

## Reporting format

For each issue, give: document, section, topic, severity, consent required (yes / no / ambiguous), a verbatim excerpt, the playbook rule applied, and the recommended action (obtain consent, seek a waiver, negotiate a specific indemnity, add a closing condition, or adjust price or escrow).
`;

function parsePositions(md: string) {
  const out: { topic: string; preferred: string; fallback: string; escalate: string; severity: 'high' | 'medium' | 'low' }[] = [];
  for (const sec of md.split(/^## /m).slice(1)) {
    const heading = sec.slice(0, sec.indexOf('\n')).trim();
    const m = heading.match(/^\d+\.\s+(.*)$/);
    if (!m) continue;
    const row = (k: string) => (sec.match(new RegExp(`\\|\\s*\\*\\*${k}\\*\\*\\s*\\|\\s*(.*?)\\s*\\|\\s*$`, 'm'))?.[1] || '').trim();
    const sev = row('Severity');
    out.push({
      topic: m[1],
      preferred: row('Preferred'),
      fallback: row('Fallback'),
      escalate: row('Escalate if'),
      // The topic's worst case drives the default rating.
      severity: /^High:/i.test(sev) ? 'high' : /^Medium:/i.test(sev) ? 'medium' : 'low',
    });
  }
  return out;
}

async function main() {
  const pb = await db();
  // Default: the workspace's firm (production has exactly one, created at /setup).
  const firm = FIRM_SLUG
    ? await pb.collection('firms').getFirstListItem<any>(pb.filter('slug = {:s}', { s: FIRM_SLUG }))
    : (await pb.collection('firms').getList<any>(1, 1, { sort: 'created' })).items[0];
  if (!firm) throw new Error('No firm yet — complete /setup first.');

  // 1. Clauses
  const files = readdirSync(CLAUSE_DIR).filter((f) => f.endsWith('.md') && f !== 'INDEX.md').sort();
  const clauses = files.flatMap(parseFile);
  let created = 0; let updated = 0;
  for (const c of clauses) {
    const guidance = [c.description, c.notes].filter(Boolean).join('\n\n');
    const data = {
      firm: firm.id, key: c.key, title: dd(c.title), category: label(c.category), jurisdiction: jurisdictionOf(c),
      position: positionOf(c), body: dd(c.body), guidance: dd(guidance), variants: c.variants.map((v) => ({ label: dd(v.label), text: dd(v.text) })), tags: c.tags,
      source: `Firm clause library · ${c.file}`, approved: true,
    };
    const existing = await pb.collection('clauses').getList(1, 1, { filter: pb.filter('firm = {:f} && key = {:k}', { f: firm.id, k: c.key }) });
    if (existing.items[0]) { await pb.collection('clauses').update(existing.items[0].id, data); updated++; }
    else { await pb.collection('clauses').create({ ...data, usage_count: 0 }); created++; }
  }
  console.log(`clauses: ${clauses.length} parsed from ${files.length} files · ${created} created · ${updated} updated`);

  // 2. Firm-standard playbook — update the existing record in place.
  const md = dd(PLAYBOOK_MD);
  const positions = parsePositions(md);
  const data = {
    firm: firm.id, name: PLAYBOOK_NAME, practice: 'Corporate / M&A',
    description: 'Firm-standard buy-side diligence positions: consents, change of control, IP, debt, employment, real estate, litigation, regulatory.',
    content: md, positions, owner: 'Knowledge management', effective_date: new Date().toISOString(),
  };
  const all = await pb.collection('playbooks').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: firm.id }), sort: 'created' });
  const target = all.find((p) => p.name === PLAYBOOK_NAME) || all.find((p) => /diligence/i.test(p.name));
  if (target) {
    await pb.collection('playbooks').update(target.id, data);
    console.log(`playbook updated in place: ${target.id} "${target.name}" → "${PLAYBOOK_NAME}" (${positions.length} positions)`);
  } else {
    const rec = await pb.collection('playbooks').create(data);
    console.log(`playbook created: ${rec.id} (${positions.length} positions)`);
  }
  const leak = /meridian|halcyon|kestrel|motion solutions/i.test(PLAYBOOK_MD);
  if (leak) throw new Error('Neutral playbook still references a fictional party');
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
