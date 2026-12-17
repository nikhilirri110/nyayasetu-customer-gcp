// Platform owner: load a firm's own knowledge at onboarding (the firm hands over
// its playbooks, templates and precedents). Writes into that firm's library
// only, and records it in the firm's audit trail.
// GET  → what is already in the library (titles, kinds, sizes)
// POST multipart: files[], kind (playbook|template|precedent|form|checklist|guidance|other), practice?
//   playbook: Nyaya Setu reads the positions (same as Library, Import playbook) and it is saved
//   anything else: saved as a library document, approved
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { requirePlatform } from '@/lib/os/platform';
import { extractText, titleFromFilename, DOC_TYPES } from '../../../../library/_lib/server';

const KINDS = ['playbook', 'template', 'precedent', 'form', 'checklist', 'guidance', 'other'];
const MAX_BYTES = 50 * 1024 * 1024;

export const maxDuration = 900;

async function loadFirm(id: string) {
  const pb = await adminPb();
  try { return await pb.collection('firms').getOne<any>(id); } catch { throw new HttpError(404, 'Firm not found'); }
}

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requirePlatform(req);
  const { id } = await ctx.params;
  await loadFirm(id);
  const pb = await adminPb();
  const [docs, playbooks] = await Promise.all([
    pb.collection('library_documents').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: id }), sort: '-created', fields: 'id,title,kind,practice,filename,chars,created' }),
    pb.collection('playbooks').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: id }), sort: '-created', fields: 'id,name,practice,positions,created' }),
  ]);
  return Response.json({
    documents: docs,
    playbooks: playbooks.map((p) => ({ id: p.id, name: p.name, practice: p.practice, positions: Array.isArray(p.positions) ? p.positions.length : 0, created: p.created })),
  });
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await requirePlatform(req);
  const { id } = await ctx.params;
  const firm = await loadFirm(id);
  const form = await req.formData();
  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string');
  if (!files.length) throw new HttpError(400, 'No files');
  if (files.length > 20) throw new HttpError(400, 'Up to 20 files at a time');
  const kind = KINDS.includes(String(form.get('kind'))) ? String(form.get('kind')) : 'template';
  const practice = String(form.get('practice') || '').slice(0, 200);
  for (const f of files) {
    if (!DOC_TYPES.test(f.name)) throw new HttpError(400, `${f.name}: use Word, PDF, text or Markdown`);
    if (f.size > MAX_BYTES) throw new HttpError(413, `${f.name}: over 50 MB`);
  }
  const pb = await adminPb();
  // Engine calls are made for the firm (its audit trail and its usage), by CouncilGPT.
  const onBehalf = { ...user, firm: id, name: 'CouncilGPT onboarding' } as any;
  const created: { id: string; title: string; kind: string; positions?: number; error?: string }[] = [];
  for (const f of files) {
    const title = titleFromFilename(f.name);
    try {
      const { text } = await extractText(f);
      if (kind === 'playbook') {
        if (text.length < 200) throw new Error('too little text to read positions from');
        const out = await quick<{ name: string; practice: string; positions: any[] }>('playbook', onBehalf, { text: text.slice(0, 200000) });
        const rec = await pb.collection('playbooks').create({
          firm: id, name: out.name || title, practice: practice || out.practice || '', content: text.slice(0, 400000),
          positions: out.positions || [], owner: 'Imported at onboarding', description: `Imported from ${f.name} at onboarding. Review the positions in Library.`,
        });
        created.push({ id: rec.id, title: out.name || title, kind, positions: (out.positions || []).length });
      } else {
        const body = new FormData();
        const fields: Record<string, string> = { firm: id, title, kind, practice, filename: f.name, text, chars: String(text.length), summary: '', tags: '[]', approved: 'true' };
        for (const [k, v] of Object.entries(fields)) body.append(k, v);
        body.append('file', f, f.name);
        const rec = await pb.collection('library_documents').create(body);
        created.push({ id: rec.id, title, kind });
      }
    } catch (err: any) {
      created.push({ id: '', title, kind, error: String(err?.message || err).slice(0, 200) });
    }
  }
  const ok = created.filter((c) => c.id);
  if (ok.length) {
    await audit({ firm: id, actorType: 'system', actorLabel: 'CouncilGPT (platform)', type: kind === 'playbook' ? 'library.playbook.created' : 'library.document.added', summary: `CouncilGPT added ${ok.length} ${kind === 'playbook' ? 'playbook' : kind}${ok.length > 1 ? 's' : ''} to ${firm.name}'s library at onboarding: ${ok.map((c) => c.title).join(', ')}`.slice(0, 500), resourceType: kind === 'playbook' ? 'playbook' : 'library_document', resourceId: ok[0].id });
  }
  return Response.json({ created });
});
