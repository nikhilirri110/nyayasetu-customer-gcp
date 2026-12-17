// Firm exit, the engine side: the zip writer, what an export holds (and
// leaves out), access checks at build time, the matter purge cascade, legal
// hold, the purge clock and the firm purge.
import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { fakePb } from './helpers/fake-pb.js';
import { memorySink, safeName, ZipWriter } from '../src/zip.js';
import {
  buildExport, expireExports, FIRM_KEEP, MATTER_DELETE, purgeDue, purgeFirm, purgeMatter, type ExitDeps,
} from '../src/workflow/exit.js';

const NOW = new Date('2026-12-01T00:00:00Z');

function seed() {
  const m = (id: string, o: Record<string, unknown> = {}) => ({ id, firm: 'f1', name: `Matter ${id}`, number: id.toUpperCase(), status: 'active', team: ['p1', 'ad1', 'a1'], walled_users: [], responsible_partner: 'p1', ...o });
  const perMatter = (mid: string) => Object.fromEntries(MATTER_DELETE.map((c) => [c.name, [{ id: `${c.name}-${mid}`, matter: mid, firm: 'f1', ...Object.fromEntries((c.files || []).map((f) => [f, `${c.name}_${mid}.pdf`])) }]]));
  const a = perMatter('m1');
  const b = perMatter('m2');
  const data: Record<string, any[]> = {
    firms: [{ id: 'f1', name: 'Mehta & Rao', region: 'IN', status: 'suspended', settings: { model_policy: { provider: 'x' }, connector_secret: 'nope' }, billing_email: 'billing@mehta.in' }],
    users: [
      { id: 'p1', firm: 'f1', name: 'Priya Partner', email: 'p@mehta.in', role: 'partner', tokenKey: 'tk', totp_secret: 'ts', recovery_hashes: ['h'], password: 'pw' },
      { id: 'ad1', firm: 'f1', name: 'Arun Admin', email: 'ad@mehta.in', role: 'admin', tokenKey: 'tk2' },
      { id: 'a1', firm: 'f1', name: 'Asha Associate', email: 'a@mehta.in', role: 'associate' },
      { id: 'x1', firm: 'f2', name: 'Other Firm', email: 'x@other.in', role: 'admin' },
    ],
    clients: [{ id: 'c1', firm: 'f1', name: 'Ravi Sharma' }],
    matters: [m('m1', { client: 'c1', deal: { buyer: 'Sharma', target: 'Kapoor' } }), m('m2', { walled_users: ['ad1'] }), m('m9', { firm: 'f2' })],
    events: [
      { id: 'e1', firm: 'f1', matter: 'm1', hash: 'h1', summary: 'Matter m1 created' },
      { id: 'e2', firm: 'f1', matter: 'm2', hash: 'h2', summary: 'Matter m2 created' },
      { id: 'e3', firm: 'f1', matter: '', hash: 'h3', summary: 'firm event' },
    ],
    inbox_items: [
      { id: 'i1', firm: 'f1', user: 'p1', matter: 'm1', candidates: [{ matter: 'm1' }, { matter: 'm2' }], decision: { matter: 'm1' } },
      { id: 'i2', firm: 'f1', user: 'p1', matter: '', candidates: [{ matter: 'm1' }] },
    ],
    calendar_events: [{ id: 'k1', firm: 'f1', user: 'p1', matter: '', suggested_matter: 'm1', match: { reason: 'Matter m1' } }],
    leads: [{ id: 'l1', firm: 'f1', user: 'p1', converted_matter: 'm1' }],
    library_documents: [{ id: 'lib1', firm: 'f1', title: 'NDA template', kind: 'template', file: 'nda.docx', filename: 'NDA.docx', text: 'long text' }],
    playbooks: [{ id: 'pb1', firm: 'f1', name: 'M&A' }],
    api_tokens: [{ id: 't1', user: 'p1', token_hash: 'x' }, { id: 't2', user: 'x1' }],
    connectors: [{ id: 'cn1', firm: 'f1', user: 'p1', secret: 'sealed' }],
    billing_invoices: [{ id: 'bi1', firm: 'f1', total: 100 }],
    usage_daily: [{ id: 'u1', firm: 'f1', day: '2026-11-01' }],
  };
  for (const [k, v] of Object.entries(a)) data[k] = [...(data[k] || []), ...v, ...(b[k] || [])];
  data.work_products = data.work_products.map((w) => ({ ...w, title: `Memo ${w.matter}`, version: 1, content: `# Memo\nSee [[E:evidence-${w.matter}]].` }));
  data.sources = data.sources.map((s) => ({ ...s, title: `Lease ${s.matter}`, filename: `Lease ${s.matter}.pdf`, folder: 'Contracts', parties: ['Kapoor Pvt Ltd'] }));
  data.memories.push({ id: 'card1', firm: 'f1', matter: '', scope: 'firm', kind: 'knowledge_card', source_matter: 'm1' });
  // India pilot: a client call with two recordings and a recorded conversation with its audio pieces.
  data.client_calls = data.client_calls.map((c) => ({ ...c, audio: [`try1_${c.matter}.wav`, `try2_${c.matter}.wav`], transcript: [{ speaker: 'client', text: 'Avunu' }], created: '2026-10-20 05:00:00.000Z' }));
  data.conversations = data.conversations.map((c) => ({ ...c, mode: 'listening', files: [`piece-0_${c.matter}.m4a`], segments: [{ speaker: 'A', text: 'Tell me' }], created: '2026-10-19 05:00:00.000Z' }));
  data.conversations.push({ id: 'memory1', firm: 'f1', matter: '', user: 'p1', channel: 'phone', mode: '' });
  data.causelist_items = [{ id: 'cl1', firm: 'f1', matter: 'm1', case_number: 'WP/1/2026' }];
  return data;
}

function deps(data = seed(), o: Partial<ExitDeps> = {}) {
  const pb = fakePb(data);
  const audits: any[] = [];
  const forgotten: any[] = [];
  const d: ExitDeps = {
    pb,
    fileBytes: async (collection, id, filename) => Buffer.from(`bytes of ${collection}/${id}/${filename}`),
    docx: async (md) => Buffer.from(`DOCX:${md.length}`),
    audit: async (e) => { audits.push(e); },
    forgetBrowser: async (owner) => { forgotten.push(owner); },
    now: () => NOW,
    ...o,
  };
  return { d, pb, audits, forgotten };
}

async function unzip(buf: Buffer) { return JSZip.loadAsync(buf); }

describe('zip writer', () => {
  it('writes stored and deflated entries that unzip back, with unique names', async () => {
    const sink = memorySink();
    const z = new ZipWriter(sink);
    expect(await z.add('a/one.json', JSON.stringify({ x: 'y'.repeat(500) }))).toBe('a/one.json');
    expect(await z.add('a/one.json', 'second')).toBe('a/one (2).json');
    await z.add('a/doc.pdf', Buffer.from([0, 1, 2, 3, 255]));
    await z.finish();
    const zip = await unzip(sink.buffer());
    expect(Object.keys(zip.files).sort()).toEqual(['a/doc.pdf', 'a/one (2).json', 'a/one.json']);
    expect(JSON.parse(await zip.file('a/one.json')!.async('string')).x).toHaveLength(500);
    expect([...await zip.file('a/doc.pdf')!.async('uint8array')]).toEqual([0, 1, 2, 3, 255]);
  });
  it('writes a ZIP64 end record that readers accept', async () => {
    const sink = memorySink();
    const z = new ZipWriter(sink, { forceZip64: true });
    await z.add('x.txt', 'hello');
    await z.finish();
    expect(await (await unzip(sink.buffer())).file('x.txt')!.async('string')).toBe('hello');
  });
  it('makes names safe on every system', () => {
    expect(safeName('a/b:c*?"<>|.')).toBe('a b c');
    expect(safeName('   ')).toBe('untitled');
  });
});

describe('export contents', () => {
  it('a matter export holds the record, every document original and each work product as Markdown and Word', async () => {
    const { d } = deps();
    const sink = memorySink();
    const r = await buildExport(d, { id: 'x1', firm: 'f1', scope: 'matter', matter: 'm1', purpose: 'export', requested_by: 'p1' }, sink, 'mem');
    const zip = await unzip(sink.buffer());
    const names = Object.keys(zip.files);
    const root = names[0].split('/')[0];
    expect(names).toContain(`${root}/documents/Contracts/Lease m1.pdf`);
    expect(names).toContain(`${root}/work-products/Memo m1 v1.md`);
    expect(names).toContain(`${root}/work-products/Memo m1 v1.docx`);
    expect(names).toContain(`${root}/work-products/Memo m1 v1 (file).pdf`);
    expect(names).toContain(`${root}/manifest.json`);
    expect(names).toContain(`${root}/README.txt`);
    expect(await zip.file(`${root}/documents/Contracts/Lease m1.pdf`)!.async('string')).toBe('bytes of sources/sources-m1/sources_m1.pdf');
    const mj = JSON.parse(await zip.file(`${root}/matter.json`)!.async('string'));
    expect(mj.matter.id).toBe('m1');
    expect(mj.parties).toEqual(expect.arrayContaining(['Sharma', 'Kapoor', 'Kapoor Pvt Ltd']));
    for (const k of ['deadlines', 'tasks', 'issues', 'approvals', 'audit']) expect(Array.isArray(mj[k])).toBe(true);
    expect(mj.deadlines[0].id).toBe('deadlines-m1');
    expect(mj.notes.hearing_notes[0].id).toBe('hearing_notes-m1');
    // Round 2: the advocate's notes with their attachments, and the case journey.
    expect(mj.notes.advocate_notes[0]).toMatchObject({ id: 'matter_notes-m1', attachments: [expect.stringContaining('/notes/')] });
    expect(names.some((n) => n.startsWith(`${root}/notes/`))).toBe(true);
    expect(mj.journey[0].id).toBe('matter_events-m1');
    expect(mj.audit.map((e: any) => e.id)).toEqual(['e1']);
    expect(JSON.stringify(mj)).not.toContain('m2');
    expect(r.counts).toMatchObject({ matters: 1, documents: 1, work_products: 1 });
    // Calls to the client and recorded conversations: transcripts in matter.json, every recording in the zip.
    expect(names).toContain(`${root}/client-calls/call 2026-10-20 try1_m1.wav`);
    expect(names).toContain(`${root}/client-calls/call 2026-10-20 try2_m1.wav`);
    expect(names).toContain(`${root}/conversations/conversation 2026-10-19 piece-0_m1.m4a`);
    expect(mj.client_calls[0]).toMatchObject({ id: 'client_calls-m1', transcript: [{ speaker: 'client', text: 'Avunu' }] });
    expect(mj.client_calls[0].recordings).toHaveLength(2);
    expect(mj.recorded_conversations[0]).toMatchObject({ id: 'conversations-m1', segments: [{ speaker: 'A', text: 'Tell me' }] });
  });

  it('a firm export has people without secrets, the library and templates, and leaves out walled matters', async () => {
    const { d } = deps();
    const sink = memorySink();
    const r = await buildExport(d, { id: 'x2', firm: 'f1', scope: 'firm', purpose: 'export', requested_by: 'ad1' }, sink, 'mem');
    const zip = await unzip(sink.buffer());
    const names = Object.keys(zip.files);
    const root = names[0].split('/')[0];
    const people = JSON.parse(await zip.file(`${root}/people.json`)!.async('string'));
    expect(people.map((p: any) => p.id).sort()).toEqual(['a1', 'ad1', 'p1']);
    const text = JSON.stringify(people);
    for (const bad of ['tokenKey', 'totp_secret', 'recovery_hashes', 'password']) expect(text).not.toContain(bad);
    const firm = JSON.parse(await zip.file(`${root}/firm.json`)!.async('string'));
    expect(JSON.stringify(firm)).not.toContain('connector_secret');
    expect(names).toContain(`${root}/library/templates/NDA.docx`);
    expect(names).toContain(`${root}/playbooks.json`);
    expect(names.some((n) => n.includes('/matters/M1 Matter m1/matter.json'))).toBe(true);
    expect(names.some((n) => n.includes('Matter m2'))).toBe(false);
    expect(r.withheld).toEqual(['m2']);
    const manifest = JSON.parse(await zip.file(`${root}/manifest.json`)!.async('string'));
    expect(manifest.withheld_matters).toEqual(['m2']);
  });

  it('an offboarding export holds every matter, walls or not', async () => {
    const { d } = deps();
    const r = await buildExport(d, { id: 'x3', firm: 'f1', scope: 'firm', purpose: 'offboarding', requested_by: 'platform' }, memorySink(), 'mem');
    expect(r.withheld).toEqual([]);
    expect(r.counts.matters).toBe(2);
  });

  it('checks access again when it builds', async () => {
    const { d } = deps();
    const run = (requested_by: string, matter = 'm1', scope = 'matter') => buildExport(d, { id: 'x', firm: 'f1', scope, matter, purpose: 'export', requested_by }, memorySink(), 'mem');
    await expect(run('a1')).rejects.toThrow(/partner or admin/);
    await expect(run('ad1', 'm2')).rejects.toThrow(/ethical wall/);
    await expect(run('x1')).rejects.toThrow(/no longer available/);
    await expect(run('p1', '', 'firm')).rejects.toThrow(/firm admin/);
  });
});

describe('matter purge', () => {
  it('removes every matter-scoped record and file, unlinks personal records and keeps a tombstone without content', async () => {
    const data = seed();
    data.matters[0] = { ...data.matters[0], status: 'deleted', deleted_by: 'ad1', deleted_at: '2026-10-01', purge_after: '2026-10-31' };
    const { d, pb, audits, forgotten } = deps(data);
    const r = await purgeMatter(d, 'm1');
    for (const c of MATTER_DELETE) {
      expect(pb.data[c.name].filter((x: any) => x.matter === 'm1')).toHaveLength(0);
      expect(pb.data[c.name].filter((x: any) => x.matter === 'm2')).toHaveLength(1);
    }
    expect(pb.data.matters.map((m: any) => m.id)).toEqual(['m2', 'm9']);
    expect(pb.data.events.map((e: any) => e.id)).toEqual(['e2', 'e3']);
    // Sources, work products, two call recordings, a conversation piece and a note attachment.
    expect(r!.files).toBe(6);
    // The calls to the client and the conversations went with the matter; Nyaya Setu's call memory (no matter) stays.
    expect(pb.data.client_calls.map((x: any) => x.matter)).toEqual(['m2']);
    expect(pb.data.conversations.map((x: any) => x.id)).toEqual(['conversations-m2', 'memory1']);
    expect(pb.data.causelist_items[0]).toMatchObject({ id: 'cl1', matter: '' });
    // Personal records stay, without the link.
    const i1 = pb.data.inbox_items.find((x: any) => x.id === 'i1');
    expect(i1).toMatchObject({ matter: '', candidates: [{ matter: 'm2' }], decision: { matter: '' } });
    expect(pb.data.inbox_items.find((x: any) => x.id === 'i2').candidates).toEqual([]);
    expect(pb.data.calendar_events[0]).toMatchObject({ suggested_matter: '', match: null });
    expect(pb.data.leads[0].converted_matter).toBe('');
    expect(pb.data.memories.find((x: any) => x.id === 'card1').source_matter).toBe('');
    expect(forgotten).toEqual([{ matter: 'm1', firm: 'f1' }]);
    const stone = pb.data.deletion_tombstones[0];
    expect(stone).toMatchObject({ kind: 'matter', firm: 'f1', target: 'm1', requested_by: 'ad1', removed_hashes: ['h1'] });
    expect(JSON.stringify(stone)).not.toContain('Matter m1');
    expect(audits[0].type).toBe('matter.purged');
    expect(JSON.stringify(audits[0])).not.toContain('Matter m1');
  });

  it('refuses a matter on legal hold and one that is not deleted', async () => {
    const data = seed();
    data.matters[0] = { ...data.matters[0], status: 'deleted', legal_hold: true };
    const { d, pb } = deps(data);
    await expect(purgeMatter(d, 'm1')).rejects.toThrow(/legal hold/);
    await expect(purgeMatter(d, 'm2')).rejects.toThrow(/Only a deleted matter/);
    expect(pb.data.sources).toHaveLength(2);
  });

  it('the purge clock takes only deleted matters past their date, and skips holds', async () => {
    const data = seed();
    data.matters[0] = { ...data.matters[0], status: 'deleted', purge_after: '2026-11-30 00:00:00.000Z' };
    data.matters[1] = { ...data.matters[1], status: 'deleted', purge_after: '2026-12-20 00:00:00.000Z' };
    data.matters.push({ id: 'm3', firm: 'f1', name: 'Held', status: 'deleted', purge_after: '2026-11-01 00:00:00.000Z', legal_hold: true });
    const { d, pb } = deps(data);
    const r = await purgeDue(d);
    expect(r).toMatchObject({ matters: 1, held: 1 });
    expect(pb.data.matters.map((m: any) => m.id).sort()).toEqual(['m2', 'm3', 'm9']);
  });
});

describe('firm purge', () => {
  it('waits while any matter is on legal hold', async () => {
    const data = seed();
    data.matters[1] = { ...data.matters[1], legal_hold: true };
    const { d, pb } = deps(data);
    const r = await purgeFirm(d, 'f1');
    expect(r.blocked).toMatch(/legal hold/);
    expect(pb.data.matters).toHaveLength(3);
    expect(pb.data.firms[0].offboard_note).toMatch(/legal hold/);
  });

  it('removes matters, people, their tokens and firm records; keeps billing and the stripped firm', async () => {
    const { d, pb, forgotten } = deps();
    const r = await purgeFirm(d, 'f1');
    expect(r).toMatchObject({ matters: 2, people: 3 });
    expect(pb.data.matters.map((m: any) => m.id)).toEqual(['m9']);
    expect(pb.data.users.map((u: any) => u.id)).toEqual(['x1']);
    expect(pb.data.api_tokens.map((t: any) => t.id)).toEqual(['t2']);
    for (const c of ['clients', 'playbooks', 'library_documents', 'connectors', 'inbox_items', 'calendar_events', 'leads', 'events', 'memories']) {
      expect(pb.data[c].filter((x: any) => x.firm === 'f1')).toHaveLength(0);
    }
    for (const c of FIRM_KEEP) for (const x of pb.data[c] || []) expect(x.firm).toBe('f1');
    expect(pb.data.billing_invoices).toHaveLength(1);
    expect(pb.data.firms[0]).toMatchObject({ settings: {}, status: 'cancelled', purged_at: NOW.toISOString() });
    expect(pb.data.deletion_tombstones.at(-1)).toMatchObject({ kind: 'firm', target: 'f1' });
    expect(forgotten.filter((x) => x.user).length).toBe(3);
  });

  it('runs from the clock only after the date, for a locked firm whose export is done', async () => {
    const data = seed();
    data.firms[0] = { ...data.firms[0], offboard_after: '2026-11-30 00:00:00.000Z', offboard_export: 'ex1' };
    data.data_exports.push({ id: 'ex1', firm: 'f1', matter: '', status: 'running' });
    const { d, pb } = deps(data);
    expect((await purgeDue(d)).firms).toBe(0);
    pb.data.data_exports.find((x: any) => x.id === 'ex1').status = 'ready';
    expect((await purgeDue(d)).firms).toBe(1);
    expect(pb.data.firms[0].purged_at).toBeTruthy();
  });
});

describe('export expiry', () => {
  it('drops the file and tokens once the link expires', async () => {
    const data = seed();
    data.data_exports = [
      { id: 'old', firm: 'f1', status: 'ready', expires: '2026-11-30 00:00:00.000Z', file: 'z.zip', token_hash: 'abc' },
      { id: 'new', firm: 'f1', status: 'ready', expires: '2026-12-05 00:00:00.000Z', file: 'y.zip' },
    ];
    const { d, pb } = deps(data);
    expect(await expireExports(d)).toBe(1);
    expect(pb.data.data_exports[0]).toMatchObject({ status: 'expired', file: null, token_hash: '' });
    expect(pb.data.data_exports[1].status).toBe('ready');
  });
});

vi.setConfig({ testTimeout: 20_000 });
