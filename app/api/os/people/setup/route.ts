// First-run setup for a single-firm install (local development). Closed when a
// platform owner runs the deployment (PLATFORM_ADMIN_EMAIL): firms are then
// onboarded from the super admin area, /platform.
// GET  /api/os/people/setup → {open, firm?}
// POST /api/os/people/setup {firm, name, email, password} → firm + first admin.
// The firm's region is the deployment's country (COUNTRY_CODE).
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { initialsOf } from '../_lib';
import { serverCountry } from '@/lib/os/country';
import { nsRole } from '@/lib/os/ns-role';

async function existingFirm() {
  const pb = await adminPb();
  const list = await pb.collection('firms').getList<any>(1, 1, { fields: 'id,name', sort: 'created' });
  return list.items[0] || null;
}

const platformRun = () => !!(process.env.PLATFORM_ADMIN_EMAIL || '').trim();
// Nyaya Setu: instances are set up only by the console (/api/ns/firm); never here.
const nyayaSetu = () => nsRole() !== 'off';

export const GET = handle(async () => {
  const firm = await existingFirm();
  return Response.json({ open: !firm && !platformRun() && !nyayaSetu(), firm: firm?.name || null, country: serverCountry().name });
});

const Body = z.object({
  firm: z.string().trim().min(2).max(200),
  name: z.string().trim().min(1).max(300),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(10, 'Use at least 10 characters').max(200),
});

export const POST = handle(async (req: Request) => {
  if (nyayaSetu()) throw new HttpError(404, 'Not found');
  if (platformRun()) throw new HttpError(409, 'Firms are set up by CouncilGPT');
  if (await existingFirm()) throw new HttpError(409, 'This workspace is already set up');
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the form');
  const b = parsed.data;
  const pb = await adminPb();
  const region = serverCountry().code;
  const slug = b.firm.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'firm';
  const firm = await pb.collection('firms').create({
    name: b.firm, slug, region,
    // Single-region is an admin choice (Admin, Model governance): turning it on
    // before an in-region model is approved would block every model step.
    settings: { residency: { region, single_region: false } }, intake: {},
  });
  try {
    const user = await pb.collection('users').create({
      email: b.email, emailVisibility: true, verified: true, password: b.password, passwordConfirm: b.password,
      name: b.name, initials: initialsOf(b.name), firm: firm.id, role: 'admin', title: 'Administrator', office: '', disabled: false,
    });
    await audit({ firm: firm.id, actorType: 'user', actorLabel: b.name, type: 'firm.created', summary: `${b.name} set up ${b.firm}`, resourceType: 'user', resourceId: user.id });
  } catch (e: any) {
    await pb.collection('firms').delete(firm.id).catch(() => {});
    const detail = e?.response?.data ? Object.values(e.response.data).map((x: any) => x?.message).filter(Boolean).join('; ') : '';
    throw new HttpError(400, detail || 'Could not create the admin account');
  }
  return Response.json({ email: b.email });
});
