// Try email triage without a mailbox: synthetic emails through the real
// pipeline (rules, then the ZDR decision model) into a demo lawyer's Inbox.
// Uses a placeholder connection with no tokens (status "disconnected", so the
// scheduler never syncs it). Demo firms only; never point it at client data.
//
//   npx tsx scripts/triage-try.ts <user email> [--clear]
import { db } from '../src/pb.js';
import { triageAndStore, userScope } from '../src/workflow/triage.js';
import type { MailMessage } from '../src/workflow/mail.js';

const email = process.argv[2];
if (!email) throw new Error('usage: triage-try.ts <user email> [--clear]');

const now = Date.now();
const msg = (i: number, o: Partial<MailMessage>): MailMessage => ({
  id: `synthetic-${i}`, threadId: `thread-${i}`, internetId: `<synthetic-${i}@example.test>`, from: { email: 'someone@example.test', name: 'Someone' },
  replyTo: '', to: [email], cc: [], subject: '', date: new Date(now - i * 47 * 60_000).toISOString(), text: '', headers: {}, attachments: [], labels: ['INBOX'],
  webLink: '', fromMe: false, ...o,
});

const SAMPLES: Partial<MailMessage>[] = [
  { from: { email: 'anita.sharma@gmail.com', name: 'Anita Sharma' }, subject: 'Need a lawyer for a property dispute in Hyderabad', text: "Hello, my brother has occupied our late father's house in Hyderabad and refuses to partition it. I would like to know if your firm can take my case and what your fees would be. I can share the sale deed and the will. Regards, Anita" },
  { from: { email: 'counsel@meridianlaw.example', name: 'R. Patel, Meridian Law' }, subject: 'Project Helsinki: revised disclosure schedules (23-0412)', text: 'Counsel, attached are the revised disclosure schedules for the Helsinki transaction. Please note the new item 3.12(b) on the pending supplier dispute. We need your comments by 20 October 2026 so we can keep the signing date.', attachments: [{ id: 'a1', name: 'Disclosure Schedules v4.pdf', size: 482113, mime: 'application/pdf' }] },
  { from: { email: 'causelist@delhihighcourt.nic.in', name: 'Delhi High Court Registry' }, subject: 'Cause list for 15.10.2026, Court 7', text: 'Daily cause list. Court No. 7. Item 23: CS(OS) 412/2025. Listed for arguments on interim relief at 10:30 AM.' },
  { from: { email: 'it-support@micros0ft-verify.xyz', name: 'Mailbox Support' }, subject: 'Your mailbox is full', text: 'Your mailbox is almost full. Click here to verify your password or your account will be suspended within 24 hours: http://micros0ft-verify.xyz/login', headers: { 'authentication-results': 'mx.example; spf=fail; dkim=none; dmarc=fail' } },
  { from: { email: 'news@legalweekly.example', name: 'Legal Weekly' }, subject: 'This week in M&A', text: 'Top deals of the week and a webinar invitation.', headers: { 'list-unsubscribe': '<mailto:unsubscribe@legalweekly.example>' } },
  { from: { email: 'billing@vendor.example', name: 'Accounts' }, subject: 'Invoice overdue, open attachment', text: 'Please open the attached invoice and enable macros to view.', attachments: [{ id: 'a2', name: 'invoice.xlsm', size: 30211, mime: 'application/vnd.ms-excel.sheet.macroEnabled.12' }] },
  { from: { email: 'david.okafor@outlook.com', name: 'David Okafor' }, subject: 'Wrongful termination consultation', text: 'Hi, I was fired from my job in Austin two weeks after reporting safety violations. I am looking for an employment attorney. Are you available for a consultation this week? Urgent, my severance offer expires Friday.' },
];

async function main() {
  const pb = await db();
  const user = await pb.collection('users').getFirstListItem<any>(pb.filter('email = {:e}', { e: email }));
  const firm = await pb.collection('firms').getOne<any>(user.firm);
  if (firm.slug !== 'ashford-keane') throw new Error('Demo firm only (ashford-keane).');
  let c = await pb.collection('connectors').getFirstListItem<any>(pb.filter('user = {:u} && vendor = "google"', { u: user.id })).catch(() => null);
  if (!c) c = await pb.collection('connectors').create({ firm: user.firm, user: user.id, vendor: 'google', account_email: `${email} (synthetic test)`, features: ['mail'], status: 'disconnected', secret: '', settings: { synthetic: true } });
  if (!c.settings?.synthetic) throw new Error('This lawyer has a real connection; not mixing synthetic mail into it.');
  if (process.argv.includes('--clear')) {
    const old = await pb.collection('inbox_items').getFullList<any>({ filter: pb.filter('connector = {:c}', { c: c.id }), fields: 'id' });
    for (const o of old) await pb.collection('inbox_items').delete(o.id);
  }
  const scope = await userScope(user.id, user.firm);
  for (const [i, s] of SAMPLES.entries()) {
    const id = await triageAndStore({ id: c.id, firm: user.firm, user: user.id, vendor: 'google' }, msg(i, s), scope);
    const it = id ? await pb.collection('inbox_items').getOne<any>(id) : null;
    console.log(`${s.subject?.slice(0, 50).padEnd(50)} -> ${it ? `${it.queue}/${it.category} urgency=${it.urgency} by=${it.triaged_by} ${it.candidates?.[0] ? `match=${it.candidates[0].name} ${it.candidates[0].score}` : ''}` : 'skipped (already there)'}`);
  }
}
main().then(() => process.exit(0), (e) => { console.error(e?.message || e); process.exit(1); });
