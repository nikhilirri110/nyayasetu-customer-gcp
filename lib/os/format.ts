// Formatting helpers shared by CouncilGPT OS screens.
import { matterText, terms } from '@/lib/os/country';
export function pbDate(s?: string | null): Date | null {
  if (!s) return null;
  const d = new Date(s.replace(' ', 'T'));
  return isNaN(d.getTime()) ? null : d;
}

export function relTime(s?: string | null, now = Date.now()): string {
  const d = pbDate(s);
  if (!d) return '';
  const diff = (now - d.getTime()) / 1000;
  const abs = Math.abs(diff);
  const fut = diff < 0;
  const f = (n: number, u: string) => `${fut ? 'in ' : ''}${n} ${u}${n === 1 ? '' : 's'}${fut ? '' : ' ago'}`;
  if (abs < 45) return fut ? 'in a moment' : 'just now';
  if (abs < 3600) return f(Math.round(abs / 60), 'min');
  if (abs < 86400) return f(Math.round(abs / 3600), 'hour');
  if (abs < 86400 * 30) return f(Math.round(abs / 86400), 'day');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** For something that already happened: a server clock a little ahead of the browser must not read "in a moment". */
export function ago(s?: string | null, now = Date.now()): string {
  const r = relTime(s, now);
  return r.startsWith('in ') ? 'just now' : r;
}

export function shortDate(s?: string | null): string {
  const d = pbDate(s);
  return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
}

export function dateTime(s?: string | null): string {
  const d = pbDate(s);
  return d ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}

export function usd(n?: number | null): string {
  const v = n || 0;
  return v < 1 ? `$${v.toFixed(3)}` : `$${v.toFixed(2)}`;
}

export function fileSize(n?: number | null): string {
  const v = n || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${Math.round(v / 1024)} KB`;
  return `${(v / (1024 * 1024)).toFixed(v < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function pct(n: number, d: number): string {
  return d ? `${Math.round((n / d) * 100)}%` : '-';
}

export function initials(name?: string): string {
  return (name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}

export const TOPIC_LABEL: Record<string, string> = {
  change_of_control: 'Change of control', assignment: 'Assignment', consent: 'Consent', termination: 'Termination rights',
  termination_fee: 'Termination fee', exclusivity: 'Exclusivity', non_compete: 'Non-compete', ip_ownership: 'IP ownership',
  indebtedness: 'Indebtedness', employment: 'Employment / CoC payments', real_estate: 'Real estate', litigation: 'Litigation',
  regulatory: 'Regulatory', mfn: 'MFN', liability: 'Liability', other: 'Other',
};

export const CAPABILITY_LABEL: Record<string, string> = {
  'source.ingest': 'Index', 'document.classify': 'Classify', 'diligence.review': 'Review', 'evidence.verify': 'Verify',
  'council.review': 'Council', 'research.authority': 'Research', 'judgment.collect': 'Judgment', 'consent.matrix': 'Consent matrix',
  'issue.register': 'Issue register', 'deadlines.track': 'Calendar', 'memo.draft': 'Draft memo', 'review_pack.prepare': 'Review pack',
  'workproduct.approve': 'Partner sign-off', 'email.draft': 'Draft email', 'email.send_external': 'Send email', 'change.report': 'What changed',
  'matter.monitor': 'Monitor',
};

/** Split Nyaya Setu markdown into text and citation tokens [[E:id]]. */
export function splitCitations(md: string): Array<{ text: string } | { evidence: string }> {
  const out: Array<{ text: string } | { evidence: string }> = [];
  const re = /\[\[E:([a-z0-9]+)\]\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) {
    if (m.index > last) out.push({ text: md.slice(last, m.index) });
    out.push({ evidence: m[1] });
    last = m.index + m[0].length;
  }
  if (last < md.length) out.push({ text: md.slice(last) });
  return out;
}

// Lawyer-facing activity: plain categories instead of event codes, and no model names.
const EVENT_AREA: Record<string, string> = {
  model: 'Nyaya Setu read', plan: 'Plan', step: 'Plan step', objective: 'Objective', source: 'Document', get matter() { return terms().Matter; },
  workproduct: 'Work product', review: 'Review', tabular: 'Review grid', deadlines: 'Calendar', evidence: 'Evidence',
  judgment: 'Judgment', approval: 'Approval', policy: 'Policy', access: 'Access', people: 'People', monitor: 'Monitoring',
  library: 'Library', security: 'Security', compliance: 'Compliance', wall: 'Ethical wall', system: 'System',
};
export function eventLabel(type: string): string {
  return EVENT_AREA[type.split('.')[0]] || type.split('.')[0].replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}
export function plainSummary(e: { summary: string; model?: string }): string {
  let s = e.summary || '';
  if (e.model) s = s.split(` · ${e.model}`).join('');
  // Stored summaries were written with the US words; the India site reads them as "case".
  return matterText(dedash(s).replace(/\s·\s(?:anthropic|openai|google|typesafe|claude|gpt|gemini)[\w./:-]*(?:\s\(ZDR\))?/gi, ''));
}

/**
 * The part of an activity summary after its actor. Many summaries are written as
 * "Jordan Smith reopened ..." and the row already starts with the actor's name,
 * which would read "Jordan Smith Jordan Smith reopened ...".
 */
export function summaryAfterActor(summary: string, actor: string): string {
  const a = (actor || '').trim();
  return a && summary.startsWith(`${a} `) ? summary.slice(a.length + 1) : summary;
}

/** House style: no em dashes in anything Nyaya Setu wrote (older output predates the rule). */
export function dedash(s: string): string {
  return (s || '').replace(/\s+—\s+/g, ', ').replace(/(\w)—(\w)/g, '$1, $2').replace(/—/g, '-');
}

/** Nyaya Setu's older notes point at other issues by record id ("duplicate: 82adv..."); show the
 *  register reference instead (pass refOf, e.g. issueRef.get), or drop the pointer. */
export function cleanRefs(text: string, refOf?: (id: string) => string | undefined): string {
  return dedash(text || '')
    .replace(/\s*\((duplicate(?: of)?|see|same as|cf\.?|also)\s*:?\s*([a-z0-9]{15})\)/gi, (_m, w: string, id: string) => {
      const r = refOf?.(id);
      return r ? ` (${/dup/i.test(w) ? 'duplicate of' : 'see'} ${r})` : '';
    })
    .replace(/\b(?=[a-z0-9]{15}\b)(?=[a-z]*\d)(?=\d*[a-z])[a-z0-9]{15}\b/g, (id) => refOf?.(id) || '')
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([,.;:)])/g, '$1')
    .trim();
}
