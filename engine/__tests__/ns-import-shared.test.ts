// Nyaya Setu: copying a firm from the shared India site into its private
// instance reads the source only, remaps every link, keeps copied people
// signed out, and can run again without duplicating anything.
import { describe, expect, it } from 'vitest';
import { exportFirm, importFirm, type Coll, type SourcePb, type TargetPb } from '../scripts/ns-import-shared.js';

const COLLS: Coll[] = [
  { name: 'firms', type: 'base', fields: [{ name: 'name', type: 'text' }] },
  { name: 'users', type: 'auth', fields: [{ name: 'email', type: 'email' }, { name: 'name', type: 'text' }, { name: 'firm', type: 'relation', collection: 'firms' }, { name: 'disabled', type: 'bool' }] },
  { name: 'clients', type: 'base', fields: [{ name: 'name', type: 'text' }, { name: 'firm', type: 'relation', collection: 'firms' }] },
  { name: 'matters', type: 'base', fields: [{ name: 'name', type: 'text' }, { name: 'firm', type: 'relation', collection: 'firms' }, { name: 'client', type: 'relation', collection: 'clients' }, { name: 'team', type: 'relation', collection: 'users', multi: true }, { name: 'parent', type: 'relation', collection: 'matters' }] },
  { name: 'sources', type: 'base', fields: [{ name: 'matter', type: 'relation', collection: 'matters' }, { name: 'file', type: 'file' }, { name: 'title', type: 'text' }] },
  { name: 'messages', type: 'base', fields: [{ name: 'matter', type: 'relation', collection: 'matters' }, { name: 'text', type: 'text' }] },
  { name: 'events', type: 'base', fields: [{ name: 'firm', type: 'relation', collection: 'firms' }] },
];

const DATA: Record<string, any[]> = {
  firms: [{ id: 'F1', name: 'Medhas Law' }, { id: 'F2', name: 'Other firm' }],
  users: [{ id: 'U1', email: 'sampath@medhaslaw.com', name: 'Sampath', firm: 'F1', disabled: false }, { id: 'U9', email: 'x@other.com', name: 'X', firm: 'F2' }],
  clients: [{ id: 'C1', name: 'Reddy', firm: 'F1' }],
  matters: [
    { id: 'M1', name: 'WP 1234/2026', firm: 'F1', client: 'C1', team: ['U1'], parent: 'M2' },
    { id: 'M2', name: 'WP 99/2025', firm: 'F1', client: 'C1', team: ['U1'], parent: '' },
    { id: 'M9', name: 'Other', firm: 'F2', client: '', team: ['U9'], parent: '' },
  ],
  sources: [{ id: 'S1', matter: 'M1', file: 'petition.pdf', title: 'Petition' }, { id: 'S9', matter: 'M9', file: 'x.pdf', title: 'Not ours' }],
  messages: [{ id: 'G1', matter: 'M1', text: 'chat' }],
  events: [{ id: 'E1', firm: 'F1' }],
};

function fakeSource() {
  const calls: string[] = [];
  const src: SourcePb = {
    collections: async () => { calls.push('GET collections'); return COLLS; },
    list: async (c, filter) => {
      calls.push(`GET ${c}`);
      const rows = DATA[c] || [];
      if (filter.byId) return rows.filter((r) => r.id === filter.byId);
      if (filter.firm) return rows.filter((r) => r.firm === filter.firm);
      if (filter.matters) return rows.filter((r) => filter.matters!.includes(r.matter));
      return [];
    },
    file: async (c, r, name) => { calls.push(`GET file ${c}/${r.id}/${name}`); return Buffer.from(`bytes of ${name}`); },
  };
  return { src, calls };
}

function fakeTarget() {
  let n = 0;
  const store: Record<string, Record<string, any>> = { firms: { T_F: { id: 'T_F', name: 'Medha’s Law' } }, users: { T_ADMIN: { id: 'T_ADMIN', email: 'themanth2012@gmail.com', firm: 'T_F' } } };
  const map = new Map<string, string>();
  const tgt: TargetPb = {
    collections: async () => COLLS,
    firmId: async () => 'T_F',
    adminId: async (email) => Object.values(store.users).find((u: any) => u.email === email)?.id || '',
    mapped: async (c, id) => map.get(`${c}:${id}`) || '',
    remember: async (c, id, t) => { map.set(`${c}:${id}`, t); },
    findUserByEmail: async (email) => Object.values(store.users || {}).find((u: any) => u.email === email)?.id || '',
    create: async (c, data, files) => { const id = `T${++n}`; (store[c] ||= {})[id] = { id, ...data, files: files?.map((f) => f.name) }; return id; },
    update: async (c, id, data) => { Object.assign(store[c][id], data); },
    audit: async () => {},
  };
  return { tgt, store, count: () => n };
}

async function copy(src: SourcePb, tgt: TargetPb) {
  const dump = await exportFirm(src, 'F1');
  return importFirm(tgt, dump, { adminEmail: 'themanth2012@gmail.com' });
}

describe('copying a firm from the shared site', () => {
  it('only reads the source', async () => {
    const { src, calls } = fakeSource();
    await copy(src, fakeTarget().tgt);
    expect(calls.every((c) => c.startsWith('GET'))).toBe(true);
  });

  it('copies only that firm, without chat or audit history', async () => {
    const { src } = fakeSource();
    const t = fakeTarget();
    const report = await copy(src, t.tgt);
    expect(Object.values(t.store.matters).map((m: any) => m.name).sort()).toEqual(['WP 1234/2026', 'WP 99/2025']);
    expect(t.store.messages).toBeUndefined();
    expect(t.store.events).toBeUndefined();
    expect(Object.values(t.store.sources)).toHaveLength(1);
    expect(report.counts.matters).toEqual({ source: 2, copied: 2 });
  });

  it('remaps every link to the new ids, including links to records copied later', async () => {
    const { src } = fakeSource();
    const t = fakeTarget();
    await copy(src, t.tgt);
    const matters = Object.values(t.store.matters) as any[];
    const m1 = matters.find((m) => m.name === 'WP 1234/2026');
    const m2 = matters.find((m) => m.name === 'WP 99/2025');
    expect(m1.firm).toBe('T_F');
    expect(m1.parent).toBe(m2.id);
    expect(t.store.clients[m1.client].name).toBe('Reddy');
    const s = Object.values(t.store.sources)[0] as any;
    expect(s.matter).toBe(m1.id);
    expect(s.files).toEqual(['petition.pdf']);
  });

  it('keeps copied people signed out and puts the instance admin on every case', async () => {
    const { src } = fakeSource();
    const t = fakeTarget();
    await copy(src, t.tgt);
    const sampath = (Object.values(t.store.users) as any[]).find((u) => u.email === 'sampath@medhaslaw.com');
    expect(sampath.disabled).toBe(true);
    expect(sampath.password.length).toBeGreaterThanOrEqual(32);
    for (const m of Object.values(t.store.matters) as any[]) expect(m.team).toContain('T_ADMIN');
  });

  it('fixes the links of records an interrupted run left behind', async () => {
    const { src } = fakeSource();
    const t = fakeTarget();
    const create = t.tgt.create;
    let made = 0;
    t.tgt.create = async (c, data, files) => { if (c === 'matters' && ++made === 2) throw new Error('connection lost'); return create(c, data, files); };
    await copy(src, t.tgt).catch(() => {});
    t.tgt.create = create;
    await copy(src, t.tgt);
    const matters = Object.values(t.store.matters) as any[];
    const m1 = matters.find((m) => m.name === 'WP 1234/2026');
    const m2 = matters.find((m) => m.name === 'WP 99/2025');
    expect(matters).toHaveLength(2);
    expect(m1.parent).toBe(m2.id);
  });

  it('creates nothing the second time', async () => {
    const { src } = fakeSource();
    const t = fakeTarget();
    await copy(src, t.tgt);
    const after = t.count();
    const again = await copy(src, t.tgt);
    expect(t.count()).toBe(after);
    expect(again.counts.matters).toEqual({ source: 2, copied: 0 });
  });
});
