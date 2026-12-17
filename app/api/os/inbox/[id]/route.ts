// POST /api/os/inbox/:id: the lawyer acts on one triaged email from their own mailbox.
//   read      { matter?, instruction? }   Nyaya Setu summarises, lists requests and dates, drafts a reply (Claude; queued job)
//   draft     { body }                    save the reply as a draft in the lawyer's mailbox (never sent)
//   import    { matter, attachments[], include_email?, remember? }   email and chosen files become matter sources
//   link      { matter, remember? }       file the email under a matter (remember: the sender joins the matter's contacts)
//   category  { category }                correct Nyaya Setu's triage (counts toward accuracy)
//   reviewed | archive | reject | restore
//   quarantine | release                  move in or out of quarantine
//   mute                                  never show mail from this sender again
// Only the mailbox owner. Matter actions check the matter team and walls.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser, teamMatter } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { queueJob } from '@/lib/os/jobs';
import type { InboxItemRecord, UserRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

const CATS = ['new_lead', 'existing_matter', 'court_or_registry', 'opposing_counsel', 'internal', 'spam_or_phishing', 'newsletter', 'other'] as const;
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read'), matter: z.string().max(30).optional(), instruction: z.string().max(1000).optional() }),
  z.object({ action: z.literal('draft'), body: z.string().min(2).max(20000) }),
  z.object({ action: z.literal('import'), matter: z.string().min(1).max(30), attachments: z.array(z.string().max(1000)).max(20).default([]), include_email: z.boolean().default(true), remember: z.boolean().default(false) }),
  z.object({ action: z.literal('link'), matter: z.string().min(1).max(30), remember: z.boolean().default(false) }),
  z.object({ action: z.literal('category'), category: z.enum(CATS) }),
  z.object({ action: z.enum(['reviewed', 'archive', 'reject', 'restore', 'quarantine', 'release', 'mute']) }),
]);

const queueOf = (c: string, hasMatter: boolean) => (c === 'spam_or_phishing' ? 'quarantine' : c === 'new_lead' ? 'leads' : ['existing_matter', 'court_or_registry', 'opposing_counsel'].includes(c) || hasMatter ? 'matters' : 'other');

/** The sender becomes a known contact on the matter, so the next email from them is matched by the rules. */
async function rememberSender(user: UserRecord, item: InboxItemRecord, matter: string) {
  const pb = await adminPb();
  const email = item.from_email.toLowerCase();
  if (!email) return;
  const c = await pb.collection('contacts').getFirstListItem<any>(pb.filter('firm = {:f} && email = {:e}', { f: user.firm, e: email })).catch(() => null);
  if (c) await pb.collection('contacts').update(c.id, { 'matters+': matter });
  else await pb.collection('contacts').create({ firm: user.firm, email, name: item.from_name, role: item.category === 'opposing_counsel' ? 'opposing_counsel' : item.category === 'court_or_registry' ? 'court' : 'client', matters: [matter], verified: false, created_by: user.id });
}

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  const item = await pb.collection('inbox_items').getOne<InboxItemRecord>(id).catch(() => null);
  if (!item || item.user !== user.id || item.firm !== user.firm) throw new HttpError(404, 'Email not found');
  const set = (patch: Partial<InboxItemRecord> & Record<string, unknown>) => pb.collection('inbox_items').update(item.id, { decided_by: user.id, ...patch });

  switch (b.action) {
    case 'read': {
      if (item.queue === 'quarantine') throw new HttpError(409, 'Nyaya Setu does not read quarantined email. Release it first if you trust it.');
      const matter = b.matter || item.matter || '';
      if (matter) await teamMatter(user, matter);
      const job = await queueJob(user, 'email_read', { matter, ref: item.id, input: { instruction: b.instruction || '' } });
      return Response.json({ job: job.id });
    }
    case 'draft':
      return Response.json(await quick('inbox_draft', user, { item: item.id, body: b.body }));
    case 'import': {
      await teamMatter(user, b.matter);
      const r = await quick<{ created: string[]; skipped: string[] }>('inbox_import', user, { item: item.id, matter: b.matter, attachments: b.attachments, include_email: b.include_email });
      if (b.remember) await rememberSender(user, item, b.matter);
      return Response.json(r);
    }
    case 'link': {
      await teamMatter(user, b.matter);
      await set({ matter: b.matter, triaged_by: 'lawyer', queue: item.queue === 'other' || item.queue === 'leads' ? 'matters' : item.queue, status: item.status === 'new' ? 'reviewed' : item.status });
      if (b.remember) await rememberSender(user, item, b.matter);
      await audit({ firm: user.firm, matter: b.matter, actor: user, type: 'email.linked', summary: `${user.name} filed an email under the ${terms().matter}: ${item.subject.slice(0, 200)}`, resourceType: 'inbox_item', resourceId: item.id });
      return Response.json({ ok: true });
    }
    case 'category': {
      await set({ category: b.category, queue: queueOf(b.category, !!item.matter), triaged_by: 'lawyer', status: b.category === 'newsletter' ? 'archived' : item.status });
      if (b.category === 'new_lead') {
        const has = await pb.collection('leads').getList(1, 1, { filter: pb.filter('inbox_item = {:i}', { i: item.id }), fields: 'id' });
        if (!has.items.length) await pb.collection('leads').create({ firm: user.firm, user: user.id, inbox_item: item.id, name: item.from_name, email: item.from_email, summary: item.subject.slice(0, 500), status: 'new' });
      }
      return Response.json({ ok: true });
    }
    case 'reviewed': await set({ status: 'reviewed' }); break;
    case 'archive': await set({ status: 'archived' }); break;
    case 'reject': await set({ status: 'rejected' }); break;
    case 'restore': await set({ status: 'new' }); break;
    case 'quarantine': await set({ queue: 'quarantine', category: 'spam_or_phishing', quarantine_reason: 'Moved to quarantine by you', triaged_by: 'lawyer' }); break;
    case 'release': {
      if ((item.attachments || []).some((a) => a.risky === 'executable or macro')) throw new HttpError(409, 'This email has an executable or macro attachment. Open it in your mail app if you must; Nyaya Setu will not.');
      await set({ queue: item.matter ? 'matters' : 'other', category: item.category === 'spam_or_phishing' ? 'other' : item.category, quarantine_reason: '', triaged_by: 'lawyer' });
      await audit({ firm: user.firm, actor: user, type: 'email.released', summary: `${user.name} released an email from quarantine (${item.from_email})`, resourceType: 'inbox_item', resourceId: item.id });
      break;
    }
    case 'mute': {
      const email = item.from_email.toLowerCase();
      const c = await pb.collection('contacts').getFirstListItem<any>(pb.filter('firm = {:f} && email = {:e}', { f: user.firm, e: email })).catch(() => null);
      if (c) await pb.collection('contacts').update(c.id, { 'muted_by+': user.id });
      else await pb.collection('contacts').create({ firm: user.firm, email, name: item.from_name, role: 'other', muted_by: [user.id], created_by: user.id });
      await set({ status: 'archived' });
      break;
    }
  }
  return Response.json({ ok: true });
});
