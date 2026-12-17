// (server-only) Opening a matter: the new-matter form (POST /api/os/matters),
// a conversation filed as a new matter, and the phone line's open_matter all
// go through openMatter, so the policy floors, the tenant checks and the audit
// trail are the same everywhere.
import { z } from 'zod';
import { adminPb, assertFirmRecords, audit, HttpError } from './server';
import { serverCountry, terms } from './country';
import type { UserRecord } from './types';
import { normaliseCaseNumber as causelistCaseNumber } from './causelist';
import { sitePhone } from './phone/numbers';

/**
 * A case number as TYPE/NUM/YEAR ("W.P.No.1234 of 2026" -> "WP/1234/2026"),
 * or '' when it is not one. The app's one rule (lib/os/causelist.ts), the
 * same as the cause lists use, so a number typed here matches a listing.
 */
export const normaliseCaseNumber = (raw: string): string => causelistCaseNumber(raw) || '';

/** A client's phone as typed on this site, in E.164, or '' (lib/os/phone/numbers.ts). */
export const normalisePhone = (raw: string): string => sitePhone(raw);

/** What to say when a typed phone is not a number this site can use. */
export const phoneProblem = () => (serverCountry().code === 'IN' ? 'The client phone number does not look right. Give the mobile number, e.g. 98765 43210 or +91 98765 43210' : 'The client phone number does not look right. Give the number, e.g. (206) 555-0100');

/** The firm's next matter number when none is given: "26-0007" (two-digit year, then a running count). */
export async function nextMatterNumber(pb: Awaited<ReturnType<typeof adminPb>>, firm: string, now = new Date()): Promise<string> {
  const yy = String(now.getUTCFullYear() % 100).padStart(2, '0');
  const rows = await pb.collection('matters').getFullList<{ number: string }>({ filter: pb.filter('firm = {:f} && number ~ {:p}', { f: firm, p: `${yy}-` }), fields: 'number', batch: 1000 }).catch(() => []);
  const used = new Set(rows.map((r) => String(r.number || '')));
  let n = rows.map((r) => /^(\d{2})-(\d{4,})$/.exec(String(r.number || ''))).filter((m) => m && m[1] === yy).reduce((max, m) => Math.max(max, Number(m![2])), 0) + 1;
  while (used.has(`${yy}-${String(n).padStart(4, '0')}`)) n++;
  return `${yy}-${String(n).padStart(4, '0')}`;
}

export const COURT_CODES = ['TSHC', 'APHC', 'other'] as const;

export const OpenMatterBody = z.object({
  client_id: z.string().optional(),
  client_name: z.string().optional(),
  name: z.string().min(2),
  // Optional: an empty number gets the firm's next one (nextMatterNumber).
  number: z.string().max(60).default(''),
  practice: z.string().default('Corporate / M&A'),
  matter_type: z.string().default(''),
  jurisdictions: z.array(z.string()).default([]),
  // Ignored: every matter takes the deployment's country (COUNTRY_CODE).
  region: z.enum(['US', 'IN']).optional(),
  classification: z.enum(['privileged_confidential', 'confidential', 'internal']).default('privileged_confidential'),
  team: z.array(z.string()).default([]),
  walled_users: z.array(z.string()).default([]),
  responsible_partner: z.string().optional(),
  client_ai_policy: z.record(z.string(), z.any()).default({}),
  execution_policy: z.record(z.string(), z.enum(['automatic', 'approval', 'blocked'])).default({}),
  objective: z.string().default(''),
  target_date: z.string().optional(),
  deal: z.record(z.string(), z.any()).default({}),
  playbook: z.string().optional(),
  // India pilot: the court, case numbers and how to reach the client.
  court_code: z.enum(['TSHC', 'APHC', 'other', '']).optional(),
  case_numbers: z.array(z.string().max(120)).max(20).optional(),
  cnr: z.string().max(40).optional(),
  client_phone: z.string().max(40).optional(),
  client_language: z.enum(['te', 'hi', 'en', '']).optional(),
});
export type OpenMatterInput = z.input<typeof OpenMatterBody>;

/** Open a matter as `user` (a partner, associate or admin). Returns the new matter id. */
export async function openMatter(user: UserRecord, input: OpenMatterInput, via = ''): Promise<{ id: string; client: string; number: string }> {
  if (!['partner', 'associate', 'admin'].includes(user.role)) throw new HttpError(403, `Only lawyers and admins can open ${terms().matters}`);
  const b = OpenMatterBody.parse(input);
  const region = serverCountry().code;
  // Every id in the body must belong to the caller's firm.
  await assertFirmRecords(user.firm, 'users', [...b.team, ...b.walled_users, b.responsible_partner], 'person');
  await assertFirmRecords(user.firm, 'clients', [b.client_id], 'client');
  await assertFirmRecords(user.firm, 'playbooks', [b.playbook], 'playbook');
  const phone = b.client_phone ? normalisePhone(b.client_phone) : '';
  if (b.client_phone && !phone) throw new HttpError(400, phoneProblem());
  const contact: Record<string, string> = {};
  if (phone) contact.phone = phone;
  if (b.client_language) contact.language = b.client_language;
  const pb = await adminPb();
  let clientId = b.client_id;
  if (!clientId) {
    if (!b.client_name) throw new HttpError(400, 'Choose or name a client');
    const c = await pb.collection('clients').create({ firm: user.firm, name: b.client_name, ai_policy: b.client_ai_policy, ...contact });
    clientId = c.id;
  } else if (Object.keys(contact).length) {
    // An existing client: fill in what it lacks, never overwrite what the firm already has.
    const cur = await pb.collection('clients').getOne<any>(clientId, { fields: 'phone,language' }).catch(() => null);
    const patch = Object.fromEntries(Object.entries(contact).filter(([k]) => !cur?.[k]));
    if (Object.keys(patch).length) await pb.collection('clients').update(clientId, patch);
  }
  const number = b.number.trim() || await nextMatterNumber(pb, user.firm);
  const team = Array.from(new Set([user.id, ...b.team])).filter((id) => !b.walled_users.includes(id));
  const policy = { class_0: 'automatic', class_1: 'automatic', class_2: 'automatic', class_3: 'approval', class_4: 'blocked', ...b.execution_policy };
  // Floors the UI cannot lower.
  policy.class_4 = 'blocked';
  if (policy.class_3 === 'automatic') policy.class_3 = 'approval';
  const caseNumbers = [...new Set((b.case_numbers || []).map((n) => normaliseCaseNumber(n)).filter(Boolean))];
  const matter = await pb.collection('matters').create({
    firm: user.firm, client: clientId, name: b.name, number, practice: b.practice, matter_type: b.matter_type,
    jurisdictions: b.jurisdictions, region, classification: b.classification, objective: b.objective,
    target_date: b.target_date ? `${b.target_date.slice(0, 10)} 12:00:00.000Z` : '', status: 'active', phase: 'Onboarding',
    team, responsible_partner: b.responsible_partner || user.id, walled_users: b.walled_users, execution_policy: policy,
    client_ai_policy: b.client_ai_policy, deal: b.deal, playbook: b.playbook || '', health: {}, lisa_state: 'idle',
    lisa_note: 'Add sources, then give Nyaya Setu the objective', created_by: user.id,
    ...(b.court_code ? { court_code: b.court_code } : {}), ...(caseNumbers.length ? { case_numbers: caseNumbers } : {}), ...(b.cnr ? { cnr: b.cnr.toUpperCase().replace(/[^A-Z0-9]/g, '') } : {}),
  });
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'matter.opened', summary: `Opened ${terms().matter} ${b.name} (${number})${via ? ` ${via}` : ''}`, detail: { team: team.length, walled: b.walled_users.length, region, execution_policy: policy }, resourceType: 'matter', resourceId: matter.id });
  if (b.walled_users.length) await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'wall.created', summary: `Ethical wall: ${b.walled_users.length} user(s) screened from ${b.name}`, resourceType: 'matter', resourceId: matter.id });
  // Cause-list entries already read for these case numbers ("This is my case") join the matter now, not at the next read.
  if (caseNumbers.length && (b.court_code === 'TSHC' || b.court_code === 'APHC')) {
    const { linkCaseItems } = await import('./causelist-confirm');
    for (const n of caseNumbers) await linkCaseItems(user.firm, { id: matter.id, walled_users: b.walled_users }, b.court_code, n).catch(() => []);
  }
  return { id: matter.id, client: clientId!, number };
}
