// PATCH  /api/os/memory/:id {text}            edit
// POST   /api/os/memory/:id {action:'approve'} a curator adopts a suggested firm standard
// DELETE /api/os/memory/:id                    forget
// Matter memory: the matter team. Firm memory: curators (anyone may withdraw
// their own suggestion).
import { z } from 'zod';
import { requireUser, requireMatter, adminPb, audit, handle } from '@/lib/os/server';
import { CURATORS, firmRecord, requireRole } from '../../library/_lib/server';
import type { MemoryRecord } from '@/lib/os/types';

async function load(req: Request, id: string) {
  const { user } = await requireUser(req);
  const pb = await adminPb();
  const m = await firmRecord<MemoryRecord>(pb, 'memories', id, user);
  if (m.scope === 'matter') await requireMatter(req, m.matter);
  return { user, pb, m };
}

const Patch = z.object({ text: z.string().trim().min(3).max(1000) });

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, m } = await load(req, id);
  if (m.scope === 'firm') requireRole(user, CURATORS, 'Editing a firm standard');
  const { text } = Patch.parse(await req.json());
  await pb.collection('memories').update(id, { text });
  await audit({ firm: user.firm, matter: m.matter || undefined, actor: user, type: 'memory.edited', summary: `Edited ${m.scope} memory: "${text.slice(0, 140)}"`, resourceType: 'memory', resourceId: id });
  return Response.json({ ok: true });
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  z.object({ action: z.literal('approve') }).parse(await req.json());
  const { user, pb, m } = await load(req, id);
  requireRole(user, CURATORS, 'Approving a firm standard');
  await pb.collection('memories').update(id, { status: 'active', scope: 'firm', approved_by: user.id });
  const card = m.kind === 'knowledge_card';
  await audit({ firm: user.firm, actor: user, type: card ? 'knowledge.published' : 'memory.firm.approved', summary: card ? `Published a knowledge card: "${m.text.slice(0, 140)}"` : `Adopted a firm standard: "${m.text.slice(0, 140)}"`, resourceType: 'memory', resourceId: id });
  return Response.json({ ok: true });
});

export const DELETE = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, m } = await load(req, id);
  if (m.scope === 'firm' && !(m.status === 'suggested' && m.created_by === user.id)) requireRole(user, CURATORS, 'Removing a firm standard');
  await pb.collection('memories').delete(id);
  await audit({ firm: user.firm, matter: m.scope === 'matter' ? m.matter : undefined, actor: user, type: 'memory.forgotten', summary: `Removed ${m.scope} memory: "${m.text.slice(0, 140)}"`, resourceType: 'memory', resourceId: id });
  return Response.json({ ok: true });
});
