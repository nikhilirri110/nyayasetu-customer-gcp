// Intake → new-matter draft. Nyaya Setu proposes values (engine/src/intake.ts); this
// maps them onto the form. A field Nyaya Setu filled can be refreshed as the call goes
// on; a field the lawyer typed is never overwritten, the suggestion is offered.
import type { ClientRecord, PlaybookRecord, UserRecord } from '@/lib/os/types';
import { CLASSIFICATION_LABEL, matterTypes, practices, residencyOptions, emptyDraft, stepIndex, type Draft, type DraftFile } from './draft';
import { lawyerWord, terms } from '@/lib/os/country';

export type IntakeField =
  | 'client_name' | 'matter_name' | 'matter_number' | 'practice' | 'matter_type' | 'jurisdictions' | 'region' | 'classification' | 'playbook'
  | 'responsible_partner' | 'team' | 'ai_permitted' | 'consent_reference' | 'vendor_restrictions' | 'residency'
  | 'objective' | 'target_date' | 'buyer' | 'target' | 'seller' | 'price' | 'structure' | 'signing_date' | 'cc_name' | 'cc_firm' | 'cc_email';

export interface IntakeResult {
  reply: string;
  summary: string;
  fields: { field: IntakeField; value: string; confidence: 'high' | 'medium' | 'low'; source: string; source_name?: string; quote: string }[];
  parties: { name: string; role: string; note: string }[];
  facts: string[];
  dates: { what: string; date: string; iso: string; deadline: boolean }[];
  questions: { question: string; why: string }[];
}

/** Label as the form shows it, and the step it lives on. */
const I = stepIndex('identity'), P = stepIndex('people'), O = stepIndex('objective');
export const FIELD_META: Record<IntakeField, { label: string; step: number }> = {
  client_name: { label: 'Client', step: I }, matter_name: { get label() { return `${terms().Matter} name`; }, step: I }, matter_number: { get label() { return terms().MatterNumber; }, step: I },
  practice: { label: 'Practice', step: I }, matter_type: { get label() { return `${terms().Matter} type`; }, step: I }, jurisdictions: { label: 'Jurisdictions', step: I },
  region: { label: 'Data region', step: I }, classification: { label: 'Classification', step: I }, playbook: { label: 'Playbook', step: I },
  responsible_partner: { label: 'Responsible partner', step: P }, team: { get label() { return `${terms().Matter} team`; }, step: P },
  ai_permitted: { get label() { return `Does the client permit generative AI on this ${terms().matter}?`; }, step: I }, consent_reference: { label: 'Consent / engagement-letter reference', step: I },
  vendor_restrictions: { label: 'Vendor restrictions', step: I }, residency: { label: 'Data residency', step: I },
  objective: { label: 'Objective', step: O }, target_date: { label: 'Target date', step: O },
  buyer: { label: 'Buyer', step: O }, target: { label: 'Target', step: O }, seller: { label: 'Seller', step: O }, price: { label: 'Price', step: O },
  structure: { label: 'Structure', step: O }, signing_date: { label: 'Signing date', step: O },
  cc_name: { label: 'Name', step: O }, cc_firm: { label: 'Firm', step: O }, cc_email: { label: 'Email', step: O },
};
export const SHORT_LABEL: Partial<Record<IntakeField, string>> = {
  ai_permitted: 'AI permitted', consent_reference: 'Consent reference', cc_name: 'Opposing counsel', cc_firm: 'Counsel firm', cc_email: 'Counsel email', team: 'Team',
};

export interface Directory { clients: ClientRecord[]; users: UserRecord[]; playbooks: PlaybookRecord[] }

const lc = (s: string) => s.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();
function pick<T>(items: T[], name: string, get: (t: T) => string): T | undefined {
  const n = lc(name);
  if (!n) return undefined;
  return items.find((i) => lc(get(i)) === n)
    || items.find((i) => { const g = lc(get(i)); return g.length > 3 && (g.includes(n) || n.includes(g)); });
}
const listOf = (v: string) => v.split(/;|\n/).map((s) => s.trim()).filter(Boolean);
const DEAL = ['buyer', 'target', 'seller', 'price', 'structure', 'signing_date', 'cc_name', 'cc_firm', 'cc_email'] as const;

/** The field's current value in the form, as text, for comparison and display. */
export function currentValue(d: Draft, f: IntakeField, dir: Directory): string {
  const name = (id: string) => dir.users.find((u) => u.id === id)?.name || '';
  switch (f) {
    case 'client_name': return d.clientMode === 'existing' ? dir.clients.find((c) => c.id === d.clientId)?.name || '' : d.clientName;
    case 'matter_name': return d.name;
    case 'matter_number': return d.number;
    case 'practice': return d.practice;
    case 'matter_type': return d.matterType;
    case 'jurisdictions': return d.jurisdictions.join('; ');
    case 'region': return d.region;
    case 'classification': return d.classification;
    case 'playbook': return dir.playbooks.find((p) => p.id === d.playbook)?.name || '';
    case 'responsible_partner': return name(d.responsiblePartner);
    case 'team': return d.team.map(name).filter(Boolean).join('; ');
    case 'ai_permitted': return d.ai.ai_permitted;
    case 'consent_reference': return d.ai.consent_reference;
    case 'vendor_restrictions': return d.ai.vendor_restrictions;
    case 'residency': return d.ai.residency;
    case 'objective': return d.objective;
    case 'target_date': return d.targetDate;
    default: return (d.deal as any)[f] || '';
  }
}

/** True when the form still shows its starting value: the lawyer has not chosen anything. */
export function isDefault(d: Draft, f: IntakeField, dir: Directory) {
  return currentValue(d, f, dir) === currentValue(emptyDraft(), f, dir);
}

/** A patch for one field, or null when the value does not fit the form. */
function patchFor(d: Draft, f: IntakeField, raw: string, dir: Directory): { patch: Partial<Draft>; shown: string } | null {
  const v = raw.trim();
  if (!v) return null;
  switch (f) {
    case 'client_name': {
      const c = pick(dir.clients, v, (x) => x.name);
      // An existing client brings its AI policy on file, as picking it by hand does.
      const pol = c?.ai_policy && Object.keys(c.ai_policy).length ? { ai: { ...d.ai, ...c.ai_policy, permitted_uses: c.ai_policy.permitted_uses || [], prohibited_uses: c.ai_policy.prohibited_uses || [] } } : {};
      return c ? { patch: { clientMode: 'existing', clientId: c.id, ...pol }, shown: c.name } : { patch: { clientMode: 'new', clientName: v, clientId: '' }, shown: `${v} (new client)` };
    }
    case 'matter_name': return { patch: { name: v }, shown: v };
    case 'matter_number': return { patch: { number: v }, shown: v };
    case 'practice': { const p = pick(practices(), v, (x) => x); return p ? { patch: { practice: p }, shown: p } : null; }
    case 'matter_type': { const t = pick(matterTypes(), v, (x) => x); return t ? { patch: { matterType: t }, shown: t } : null; }
    case 'jurisdictions': { const j = listOf(v); return j.length ? { patch: { jurisdictions: j }, shown: j.join(', ') } : null; }
    // The region is the deployment's country, never taken from intake.
    case 'region': return null;
    case 'classification': {
      const k = (Object.keys(CLASSIFICATION_LABEL) as Draft['classification'][]).find((x) => x === v || lc(CLASSIFICATION_LABEL[x]) === lc(v));
      return k ? { patch: { classification: k }, shown: CLASSIFICATION_LABEL[k] } : null;
    }
    case 'playbook': { const p = pick(dir.playbooks, v, (x) => x.name); return p ? { patch: { playbook: p.id }, shown: p.name } : null; }
    case 'responsible_partner': {
      const u = pick(dir.users.filter((x) => x.role === 'partner' || x.role === 'associate'), v, (x) => x.name);
      return u ? { patch: { responsiblePartner: u.id }, shown: u.name } : null;
    }
    case 'team': {
      const ids = listOf(v).map((n) => pick(dir.users, n, (x) => x.name)?.id).filter((x): x is string => !!x && x !== d.responsiblePartner);
      const all = [...new Set([...d.team, ...ids])];
      return ids.length ? { patch: { team: all }, shown: all.map((id) => dir.users.find((u) => u.id === id)?.name).join(', ') } : null;
    }
    case 'ai_permitted': { const a = (['yes', 'no', 'conditional'] as const).find((x) => lc(v).startsWith(x)); return a ? { patch: { ai: { ...d.ai, ai_permitted: a } }, shown: a === 'yes' ? 'Yes' : a === 'no' ? 'No' : 'Conditional' } : null; }
    case 'consent_reference': return { patch: { ai: { ...d.ai, consent_reference: v } }, shown: v };
    case 'vendor_restrictions': return { patch: { ai: { ...d.ai, vendor_restrictions: v } }, shown: v };
    case 'residency': { const r = pick(residencyOptions(), v, (x) => x); return r ? { patch: { ai: { ...d.ai, residency: r } }, shown: r } : null; }
    case 'objective': return { patch: { objective: v }, shown: v };
    case 'target_date': {
      const iso = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : (() => { const t = Date.parse(v); return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10); })();
      return iso ? { patch: { targetDate: iso }, shown: new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) } : null;
    }
    default:
      if ((DEAL as readonly string[]).includes(f)) return { patch: { deal: { ...d.deal, [f]: v } }, shown: v };
      return null;
  }
}

export interface Applied { field: IntakeField; shown: string; confidence: 'high' | 'medium' | 'low'; quote: string; source: string; step: number }
export interface Suggestion extends Applied { current: string; patch: Partial<Draft> }

/**
 * Apply Nyaya Setu's values. `owned` records what Nyaya Setu last wrote per field: a field
 * still holding Nyaya Setu's value (or empty) may be refreshed; anything the lawyer
 * changed becomes a suggestion instead.
 */
export function applyIntake(d0: Draft, r: IntakeResult, dir: Directory, owned: Partial<Record<IntakeField, string>>) {
  let d = d0;
  const applied: Applied[] = [];
  const suggestions: Suggestion[] = [];
  const nextOwned = { ...owned };
  for (const f of r.fields) {
    if (!FIELD_META[f.field]) continue;
    const cur = currentValue(d, f.field, dir);
    const p = patchFor(d, f.field, f.value, dir);
    if (!p) continue;
    const base = { field: f.field, shown: p.shown, confidence: f.confidence, quote: f.quote, source: f.source_name || '', step: FIELD_META[f.field].step };
    const mine = !cur || owned[f.field] === cur || isDefault(d, f.field, dir);
    if (!mine) {
      const next = currentValue({ ...d, ...p.patch }, f.field, dir);
      if (lc(next) !== lc(cur)) suggestions.push({ ...base, current: cur, patch: p.patch });
      continue;
    }
    d = { ...d, ...p.patch };
    nextOwned[f.field] = currentValue(d, f.field, dir);
    applied.push(base);
  }
  return { draft: d, applied, suggestions, owned: nextOwned };
}

/** Parties that are already firm clients: a conflict check starts here. */
export function conflictHits(r: IntakeResult | null, dir: Directory, clientId: string) {
  if (!r) return [];
  return r.parties.filter((p) => p.role !== 'client').map((p) => ({ party: p, client: pick(dir.clients, p.name, (c) => c.name) }))
    .filter((x): x is { party: IntakeResult['parties'][number]; client: ClientRecord } => !!x.client && x.client.id !== clientId);
}

// ── What goes into the matter record when it opens ─────────────────────────
export interface IntakeItem { id: string; kind: 'recording' | 'audio' | 'document' | 'note'; name: string; text: string; seconds?: number; file?: File }

const esc = (s: string) => s.replace(/\u2014/g, ', ');
function mdFile(key: string, name: string, body: string): DraftFile {
  const file = new File([body], name, { type: 'text/markdown' });
  return { key, file, path: name, folder: 'intake', origin: 'intake' };
}

export function intakeFiles(items: IntakeItem[], r: IntakeResult | null, notes: string[], when: Date): DraftFile[] {
  const date = when.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const out: DraftFile[] = [];
  const spoken = items.filter((i) => (i.kind === 'recording' || i.kind === 'audio') && i.text.trim());
  if (spoken.length || notes.length) {
    const parts = spoken.map((i) => `## ${esc(i.name)}\n\n${i.seconds ? `Length: ${Math.round(i.seconds / 60) || '<1'} min. ` : ''}Machine transcript. Names and figures may be misheard; check against the recording notes.\n\n${esc(i.text.trim())}`);
    if (notes.length) parts.push(`## Lawyer's notes\n\n${notes.map((n) => `- ${esc(n)}`).join('\n')}`);
    out.push(mdFile('intake:transcript', 'Intake transcript.md', `# Intake transcript\n\n${date}\n\n${parts.join('\n\n')}\n`));
  }
  if (r && (r.summary || r.facts.length)) {
    const sec = (t: string, lines: string[]) => (lines.length ? `## ${t}\n\n${lines.join('\n')}\n\n` : '');
    const body = `# Intake summary\n\nPrepared by Nyaya Setu from the intake material on ${date}. Nyaya Setu-prepared, for ${lawyerWord()} review.\n\n`
      + (r.summary ? `## Summary\n\n${esc(r.summary)}\n\n` : '')
      + sec('Parties', r.parties.map((p) => `- ${esc(p.name)} (${p.role})${p.note ? `: ${esc(p.note)}` : ''}`))
      + sec('Key facts', r.facts.map((f) => `- ${esc(f)}`))
      + sec('Dates and deadlines', r.dates.map((x) => `- ${x.deadline ? '**Deadline** ' : ''}${esc(x.what)}: ${esc(x.date)}`))
      + sec('Open questions', r.questions.map((q) => `- ${esc(q.question)} (${esc(q.why)})`));
    out.push(mdFile('intake:summary', 'Intake summary.md', body.trim() + '\n'));
  }
  return out;
}
