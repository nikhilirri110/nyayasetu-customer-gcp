// Meridian diligence benchmark — Nyaya Setu's issue register vs. the data room's
// ground truth (22 planted issues + 5 clean documents). No model calls.
//   npx tsx scripts/eval-meridian.ts [--save]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename } from 'node:path';
import { db } from '../src/pb.js';
import { resolveQuote } from '../src/evidence.js';

const GT = JSON.parse(readFileSync(fileURLToPath(new URL('../../demo/meridian/ground-truth.json', import.meta.url)), 'utf8'));
const pb = await db();
const matter = await pb.collection('matters').getFirstListItem('number = "24-1182"');
const sources = await pb.collection('sources').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matter.id }) });
const byFile = new Map(sources.map((s) => [s.filename, s]));
const issues = await pb.collection('issues').getFullList<any>({ filter: pb.filter('matter = {:m} && status != "superseded"', { m: matter.id }) });
const evidence = await pb.collection('evidence').getFullList<any>({ filter: pb.filter('matter = {:m} && authority_type = "client_document"', { m: matter.id }) });

const normSec = (s: string) => (s || '').replace(/[§\s]|section/gi, '').toLowerCase();
const results: any[] = [];
let found = 0, sevAgree = 0, consentAgree = 0, consentN = 0;
const matchedIssueIds = new Set<string>();
for (const g of GT.issues) {
  const src = byFile.get(basename(g.doc_file));
  if (!src) { results.push({ id: g.id, found: false, reason: 'source not loaded' }); continue; }
  const text = (await pb.collection('source_texts').getFirstListItem<any>(pb.filter('source = {:s}', { s: src.id })));
  const gtSpan = resolveQuote(text.text, text.segments, g.exact_quote);
  const candidates = issues.filter((i) => i.source === src.id);
  const hit = candidates.find((i) => evidence.some((e) => e.issue === i.id && gtSpan.start >= 0 && e.start < gtSpan.end + 400 && gtSpan.start - 400 < e.end))
    || candidates.find((i) => normSec(i.section).startsWith(normSec(g.section)) || normSec(g.section).startsWith(normSec(i.section)));
  if (hit) {
    found++;
    matchedIssueIds.add(hit.id);
    const sevOk = hit.severity === String(g.expected_severity).toLowerCase();
    if (sevOk) sevAgree++;
    if (typeof g.consent_required === 'boolean' || g.consent_required === 'ambiguous') {
      consentN++;
      const want = g.consent_required === 'ambiguous' ? 'ambiguous' : g.consent_required ? 'yes' : 'no';
      if (hit.consent_required === want || (want === 'no' && hit.consent_required === 'n_a')) consentAgree++;
    }
    results.push({ id: g.id, found: true, issue: hit.title, lisa_severity: hit.severity, expected: g.expected_severity, section: hit.section });
  } else {
    results.push({ id: g.id, found: false, doc: basename(g.doc_file), section: g.section, expected: g.expected_severity });
  }
}
const cleanDocs = GT.no_issue_docs.map((d: any) => byFile.get(basename(d.doc_file))).filter(Boolean);
const falseAlarmsOnClean = issues.filter((i) => cleanDocs.some((s: any) => s.id === i.source) && i.severity !== 'low').length;
const extra = issues.filter((i) => !matchedIssueIds.has(i.id)).length;
const highGT = GT.issues.filter((g: any) => String(g.expected_severity).toLowerCase() === 'high');
const highFound = results.filter((r) => r.found && String(r.expected).toLowerCase() === 'high').length;

const summary = {
  dataset: 'Meridian Acquisition data room (fictional) — 21 documents, 22 planted issues, 5 clean documents',
  recall: +(found / GT.issues.length).toFixed(3),
  high_severity_recall: +(highFound / highGT.length).toFixed(3),
  severity_agreement: +(sevAgree / Math.max(1, found)).toFixed(3),
  consent_agreement: +(consentAgree / Math.max(1, consentN)).toFixed(3),
  medium_or_high_flags_on_clean_documents: falseAlarmsOnClean,
  additional_issues_beyond_ground_truth: extra,
  total_issues: issues.length,
  quotes_verified: `${evidence.filter((e) => e.verified).length}/${evidence.length}`,
};
console.log(JSON.stringify(summary, null, 1));
for (const r of results.filter((x) => !x.found)) console.log('MISSED', r);
if (process.argv.includes('--save')) {
  await pb.collection('evaluations').create({
    firm: matter.firm, name: 'Meridian diligence — issue recall vs. ground truth', dataset: summary.dataset, model: 'Nyaya Setu (Sonnet 5 review · Opus 5.5 Council · Jev checks)',
    metrics: {
      'Issue recall': summary.recall, 'High-severity recall': summary.high_severity_recall, 'Severity agreement': summary.severity_agreement,
      'Consent call agreement': summary.consent_agreement, 'Med/high flags on clean docs': summary.medium_or_high_flags_on_clean_documents,
      'Quotes verified': summary.quotes_verified, 'Issues beyond ground truth': summary.additional_issues_beyond_ground_truth,
    },
    results: { summary, results }, run_at: new Date().toISOString(),
    notes: 'Ground truth written independently of Nyaya Setu when the data room was generated. "Issues beyond ground truth" are not necessarily wrong — the ground truth is not exhaustive.',
  });
  console.log('saved');
}
process.exit(0);
