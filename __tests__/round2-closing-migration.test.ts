import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// 1790003010_round2_closing_portals: the closing fields on matters, the
// acknowledgements collection and its read rule, the portal field on browser
// tasks and the closing deadline fields. Idempotent, with a down step.
const src = readFileSync(path.resolve(__dirname, '../infra/v5/pocketbase/pb_migrations/1790003010_round2_closing_portals.js'), 'utf8');

class Field { constructor(o: any) { Object.assign(this, o); } }
class Fields {
  list: any[];
  constructor(l: any[]) { this.list = l.map((f) => ({ ...f })); }
  getByName(n: string) { return this.list.find((f) => f.name === n); }
  add(f: any) { this.list.push(f); }
  removeByName(n: string) { this.list = this.list.filter((f) => f.name !== n); }
}
class Collection {
  name: string; fields: Fields; indexes: string[]; listRule: any; viewRule: any; createRule: any; id: string;
  constructor(o: any) { this.name = o.name; this.id = `id_${o.name}`; this.fields = new Fields(o.fields || []); this.indexes = o.indexes || []; this.listRule = o.listRule; this.viewRule = o.viewRule; this.createRule = o.createRule; }
}

function load() {
  let up: (app: any) => void = () => {};
  let down: (app: any) => void = () => {};
  new Function('migrate', 'Collection', 'Field', src)((u: any, d: any) => { up = u; down = d; }, Collection, Field);
  return { up, down };
}

function fakeApp() {
  const cols: Record<string, Collection> = {};
  let saves = 0;
  const add = (name: string, fields: any[]) => { cols[name] = new Collection({ name, fields }); };
  for (const n of ['firms', 'users', 'matters', 'browser_tasks']) add(n, [{ name: 'name', type: 'text' }]);
  add('deadlines', [{ name: 'origin', type: 'select', values: ['manual', 'extracted', 'email', 'hearing_note', 'calendar', 'causelist'] }]);
  return {
    cols,
    get saves() { return saves; },
    findCollectionByNameOrId(n: string) { if (!cols[n]) throw new Error('missing'); return cols[n]; },
    save(c: Collection) { saves++; cols[c.name] = c; },
    delete(c: Collection) { delete cols[c.name]; },
  };
}

const names = (c: Collection) => c.fields.list.map((f) => f.name);

describe('1790003010_round2_closing_portals migration', () => {
  it('adds the closing fields, the portal field and the closing deadline fields', () => {
    const app = fakeApp();
    load().up(app);
    expect(names(app.cols.matters)).toEqual(expect.arrayContaining(['outcome', 'certified_copy', 'client_instruction', 'followups', 'filing_numbers']));
    expect(names(app.cols.browser_tasks)).toContain('portal');
    expect(names(app.cols.deadlines)).toEqual(expect.arrayContaining(['confirmed', 'rule']));
    expect(app.cols.deadlines.fields.getByName('origin').values).toContain('closing');
  });

  it('creates acknowledgements readable by its user and the matter team, written by the API only', () => {
    const app = fakeApp();
    load().up(app);
    const a = app.cols.acknowledgements;
    expect(names(a)).toEqual(expect.arrayContaining(['firm', 'matter', 'user', 'kind', 'text', 'payload', 'payload_hash', 'screenshot', 'browser_task', 'device', 'used_at', 'status']));
    expect(a.fields.getByName('kind').values).toEqual(['portal_submit', 'portal_upload', 'portal_pay', 'portal_sign', 'portal_agree', 'document_out', 'no_appeal']);
    expect(a.fields.getByName('status').values).toEqual(['pending', 'given', 'used', 'void']);
    expect(a.fields.getByName('screenshot').protected).toBe(true);
    expect(a.listRule).toContain('firm = @request.auth.firm');
    expect(a.listRule).toContain('user = @request.auth.id');
    expect(a.listRule).toContain('matter.walled_users.id != @request.auth.id');
    expect(a.listRule).toContain('matter.status != "deleted"');
    expect(a.viewRule).toBe(a.listRule);
    expect(a.createRule).toBeNull();
  });

  it('is idempotent and the down step removes what it added', () => {
    const app = fakeApp();
    const m = load();
    m.up(app);
    const after = app.saves;
    m.up(app);
    expect(app.saves).toBe(after);
    expect(app.cols.deadlines.fields.getByName('origin').values.filter((v: string) => v === 'closing')).toHaveLength(1);
    m.down(app);
    expect(app.cols.acknowledgements).toBeUndefined();
    expect(names(app.cols.matters)).not.toContain('outcome');
    expect(names(app.cols.browser_tasks)).not.toContain('portal');
  });

  it('never uses the em dash', () => {
    expect(src).not.toContain(String.fromCharCode(0x2014));
  });
});
