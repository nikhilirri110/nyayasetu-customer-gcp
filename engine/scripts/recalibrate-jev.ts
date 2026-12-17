// Re-apply the calibrated escalation rule to stored Jev answers (no model calls).
import { db } from '../src/pb.js';
const pb = await db();
const consentMap: Record<string, string> = { yes: 'yes', no: 'no', unclear: 'ambiguous' };
const direct = (a: string, b: string) => (a === 'yes' && b === 'no') || (a === 'no' && b === 'yes');
const issues = await pb.collection('issues').getFullList<any>({ filter: 'checks != null' });
const byMatter: Record<string, { n: number; esc: number }> = {};
for (const is of issues) {
  const j = is.checks?.jev; if (!j) continue;
  const sup = j.supports, con = j.consent;
  const pNo = sup?.probabilities?.no ?? 0;
  const conP = con ? (con.probabilities?.[con.choice] ?? con.confidence ?? 0) : 0;
  const disagree = !!con && is.consent_required !== 'n_a' && conP >= 0.8 && direct(consentMap[con.choice] || '', is.consent_required);
  const escalate = !sup || (sup.choice === 'no' && pNo >= 0.6) || disagree;
  const reason = !sup ? 'no answer' : sup.choice === 'no' && pNo >= 0.6 ? 'passage does not support the conclusion' : disagree ? `consent reading contradicts Nyaya Setu (${con.choice})` : '';
  await pb.collection('issues').update(is.id, { checks: { ...is.checks, jev: { ...j, escalate, reason } } });
  const m = (byMatter[is.matter] ||= { n: 0, esc: 0 }); m.n++; if (escalate) m.esc++;
}
for (const [matter, v] of Object.entries(byMatter)) {
  const steps = await pb.collection('plan_steps').getFullList<any>({ filter: pb.filter('matter = {:m} && capability = "evidence.verify" && status = "completed"', { m: matter }) });
  for (const s of steps) {
    const o = s.output || {};
    const summary = `${o.total - o.unverified}/${o.total} quotations verified against source (${o.resolution_rate}%) · ${v.n} conclusions support-checked, ${v.esc} escalated`;
    await pb.collection('plan_steps').update(s.id, { output: { ...o, escalated: v.esc, summary }, progress_note: summary });
  }
  console.log(matter, v);
}
process.exit(0);
