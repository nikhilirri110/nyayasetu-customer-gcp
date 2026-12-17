// The advocate's identity on the India site (round 2 spec 3).
// GET  /api/os/profile/identity -> { names, advocate_ids, courts, portal_mobile, identity_prompted_at, suggestions }
// POST /api/os/profile/identity { names[], advocate_ids[], courts[], portal_mobile? } -> { ok }
// POST /api/os/profile/identity { action: 'later' } -> { ok }   ("Later": the onboarding step stops asking)
// Names are how cause lists print the advocate (a printed name exactly as
// given is matched for certain, lib/os/causelist.ts); identity numbers are
// kept as entered plus a normalised copy; courts primary first. Everything is
// optional and editable. Saving (or "Later") sets identity_prompted_at.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, jsonBody, requireUser } from '@/lib/os/server';
import { validCauselistName } from '@/lib/os/causelist';
import { ADVOCATE_ID_KINDS, causelistNameSuggestions, normaliseIdentity, orderCourts, PRACTICE_COURT_NAME, validIdentityValue, type AdvocateId, type PracticeCourt } from '@/lib/os/identity';
import { sitePhone } from '@/lib/os/phone/numbers';

const Id = z.object({
  kind: z.enum(ADVOCATE_ID_KINDS as [string, ...string[]]),
  label: z.string().trim().max(60).optional().default(''),
  value: z.string().trim().max(60),
}).strict();
const Court = z.object({
  code: z.enum(['TSHC', 'APHC', 'district']),
  district: z.string().trim().max(80).optional().default(''),
  name: z.string().trim().max(120).optional().default(''),
  primary: z.boolean().optional().default(false),
}).strict();
const Save = z.object({
  names: z.array(z.string().trim().max(120)).max(10, 'At most 10 names'),
  advocate_ids: z.array(Id).max(10, 'At most 10 numbers').default([]),
  courts: z.array(Court).max(12, 'At most 12 courts').default([]),
  portal_mobile: z.string().trim().max(40).optional().default(''),
}).strict();
const Later = z.object({ action: z.literal('later') }).strict();

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : []);

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const u: any = await (await adminPb()).collection('users').getOne(user.id);
  return Response.json({
    names: arr<string>(u.causelist_names),
    advocate_ids: arr<AdvocateId>(u.advocate_ids),
    courts: arr<PracticeCourt>(u.courts),
    portal_mobile: u.portal_mobile || '',
    identity_prompted_at: u.identity_prompted_at || '',
    suggestions: causelistNameSuggestions(u.name || ''),
  });
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const raw = await jsonBody(req);
  const pb = await adminPb();
  const now = new Date().toISOString();
  if (raw && typeof raw === 'object' && (raw as any).action !== undefined) {
    Later.parse(raw);
    await pb.collection('users').update(user.id, { identity_prompted_at: now });
    return Response.json({ ok: true });
  }
  const b = Save.parse(raw);

  const names: string[] = [];
  for (const r of b.names) {
    const n = r.replace(/\s+/g, ' ');
    if (!n) continue;
    if (!validCauselistName(n)) throw new HttpError(400, `"${n.slice(0, 60)}" does not look like a name. Write it as the cause list prints it, for example K. Rama Rao.`);
    if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
  }

  const ids: AdvocateId[] = [];
  for (const x of b.advocate_ids) {
    if (!x.value) continue;
    if (!validIdentityValue(x.value)) throw new HttpError(400, `"${x.value.slice(0, 40)}" is not a number Nyaya Setu can keep. Use letters, digits and separators, for example TS/1234/2015.`);
    if (x.kind === 'other' && !x.label) throw new HttpError(400, 'Say what the other number is, for example "Certificate of Practice".');
    const norm = normaliseIdentity(x.value);
    if (ids.some((y) => y.kind === x.kind && y.norm === norm)) continue;
    ids.push({ kind: x.kind as AdvocateId['kind'], ...(x.label ? { label: x.label } : {}), value: x.value, norm });
  }

  const courts: PracticeCourt[] = [];
  for (const c of b.courts) {
    if (c.code === 'district' && !c.district) throw new HttpError(400, 'Choose the district for a district court.');
    const name = c.name || (c.code === 'district' ? `District Court, ${c.district}` : PRACTICE_COURT_NAME[c.code]);
    if (courts.some((y) => y.code === c.code && (y.district || '').toLowerCase() === (c.district || '').toLowerCase() && y.name.toLowerCase() === name.toLowerCase())) continue;
    courts.push({ code: c.code, ...(c.code === 'district' ? { district: c.district } : {}), name, primary: c.primary });
  }

  const mobile = b.portal_mobile ? sitePhone(b.portal_mobile) : '';
  if (b.portal_mobile && !mobile) throw new HttpError(400, 'The mobile number does not look right. Give the number court portals send OTPs to, for example 98765 43210.');

  const enrolment = ids.find((x) => x.kind === 'enrolment');
  await pb.collection('users').update(user.id, {
    causelist_names: names,
    advocate_ids: ids,
    courts: orderCourts(courts),
    portal_mobile: mobile,
    // The old single field stays readable for older clients.
    enrolment_no: enrolment ? enrolment.value.toUpperCase().slice(0, 60) : '',
    identity_prompted_at: now,
  });
  await audit({
    firm: user.firm, actor: user, type: 'user.identity',
    summary: `${user.name} updated their advocate identity (${names.length} name${names.length === 1 ? '' : 's'}, ${ids.length} number${ids.length === 1 ? '' : 's'}, ${courts.length} court${courts.length === 1 ? '' : 's'})`,
    resourceType: 'user', resourceId: user.id,
  });
  return Response.json({ ok: true });
});
