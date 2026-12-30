import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { normaliseIdentity } from '@/lib/os/identity';

// 1790003000_round2_core: identity on users, cause-list suggestions, the case
// journey and rich notes; matter access rules on the new collections; the old
// enrolment number carried into advocate_ids; idempotent; down removes it all.
const src = readFileSync(path.resolve(__dirname, '../infra/v5/pocketbase/pb_migrations/1790003000_round2_core.js'), 'utf8');

class Field { constructor(o: any) { Object.assign(this, o); } }
class Fields {
  list: any[];
  constructor(l: any[]) { this.list = l.map((f) => ({ ...f })); }
  getByName(n: string) { return this.list.find((f) => f.name === n); }
  add(f: any) { this.list.push(f); }
  removeByName(n: string) { this.list = this.list.filter((f) => f.name !== n); }
}
class Collection {
  name: string; id: string; fields: Fields; indexes: string[]; listRule: any; viewRule: any; createRule: any; updateRule: any; deleteRule: any;
  constructor(o: any) {
    this.name = o.name; this.id = `id_${o.name}`; this.fields = new Fields(o.fields || []); this.indexes = o.indexes || [];
    this.listRule = o.listRule; this.viewRule = o.viewRule; this.createRule = o.createRule; this.updateRule = o.updateRule; this.deleteRule = o.deleteRule;
  }
}

function load() {
  let up: (app: any) => void = () => {};
  let down: (app: any) => void = () => {};
  new Function('migrate', 'Collection', 'Field', src)((u: any, d: any) => { up = u; down = d; }, Collection, Field);
  return { up, down };
}

class Rec {
  constructor(public v: Record<string, any>) {}
  getString(k: string) { const x = this.v[k]; return x == null ? '' : typeof x === 'string' ? x : JSON.stringify(x); }
  set(k: string, x: any) { this.v[k] = x; }
}

function fakeApp() {
  const sel = (name: string, values: string[]) => ({ name, type: 'select', values });
  const cols: Record<string, Collection> = {};
  const add = (name: string, fields: any[]) => { cols[name] = new Collection({ name, fields }); };
  for (const n of ['firms', 'matters', 'hearing_notes']) add(n, [{ name: 'name', type: 'text' }]);
  add('users', [{ name: 'name' }, { name: 'causelist_names', type: 'json' }, { name: 'enrolment_no', type: 'text' }]);
  add('causelist_items', [{ name: 'firm' }, { name: 'users', type: 'json' }]);
  add('deadlines', [sel('origin', ['manual', 'extracted', 'email', 'hearing_note', 'calendar', 'causelist'])]);
  add('lisa_jobs', [sel('kind', ['hearing_extract', 'closure_draft', 'hearing_prep', 'email_read', 'brief', 'conversation_process'])]);
  const people = [
    new Rec({ id: 'u1', enrolment_no: 'ts 1234 2015', advocate_ids: null }),
    new Rec({ id: 'u2', enrolment_no: 'AP/1845/2011', advocate_ids: [{ kind: 'tshc_code', value: '123', norm: '123' }] }),
    new Rec({ id: 'u3', enrolment_no: '' }),
  ];
  const sql: string[] = [];
  let saves = 0;
  return {
    cols, sql, people, saves: () => saves,
    findCollectionByNameOrId(n: string) { if (!cols[n]) throw new Error('missing'); return cols[n]; },
    findRecordsByFilter(_c: string, filter: string) { expect(filter).toBe("enrolment_no != ''"); return people.filter((p) => p.v.enrolment_no); },
    save(c: any) { if (c instanceof Collection) cols[c.name] = c; saves++; },
    delete(c: Collection) { delete cols[c.name]; },
    db: () => ({ newQuery: (q: string) => ({ execute: () => { sql.push(q); } }) }),
  };
}

const names = (c: Collection) => c.fields.list.map((f) => f.name);
const RULE = '@request.auth.id != "" && @request.auth.disabled = false && firm = @request.auth.firm && (matter.team.id ?= @request.auth.id && matter.walled_users.id != @request.auth.id && matter.status != "deleted")';

describe('1790003000_round2_core migration', () => {
  it('adds identity fields to users and carries the old enrolment number over', () => {
    const app = fakeApp();
    load().up(app);
    expect(names(app.cols.users)).toEqual(['name', 'causelist_names', 'enrolment_no', 'advocate_ids', 'courts', 'portal_mobile', 'causelist_confirmed', 'causelist_rejected', 'identity_prompted_at']);
    expect(app.people[0].v.advocate_ids).toEqual([{ kind: 'enrolment', value: 'ts 1234 2015', norm: 'TS/1234/2015' }]);
    // Someone who already has numbers keeps them; the old field stays readable.
    expect(app.people[1].v.advocate_ids).toEqual([{ kind: 'tshc_code', value: '123', norm: '123' }]);
    expect(app.people[1].v.enrolment_no).toBe('AP/1845/2011');
    expect(app.people[2].v.advocate_ids).toBeUndefined();
  });

  it('the migration normalises identity numbers exactly as the app does', () => {
    const fn = new Function(`${src.match(/function normId[\s\S]*?\r?\n}\r?\n/)![0]}; return normId;`)();
    for (const v of ['ts 1234 2015', 'TS-1234-2015', 'TS/1234/2015', 'ts1234/2015', 'AP/01845/2011', ' 1234 ', 'TG_77_2024', '12345']) expect(fn(v)).toBe(normaliseIdentity(v));
  });

  it('adds suggestions to cause-list items and outcome fields to deadlines', () => {
    const app = fakeApp();
    load().up(app);
    expect(names(app.cols.causelist_items)).toEqual(['firm', 'users', 'suggest', 'confirm_state']);
    expect(app.cols.deadlines.fields.getByName('origin').values).toEqual(['manual', 'extracted', 'email', 'hearing_note', 'calendar', 'causelist', 'hearing_update', 'closing']);
    expect(names(app.cols.deadlines)).toEqual(['origin', 'outcome', 'updated_by', 'confirmed', 'rule']);
    expect(app.cols.deadlines.fields.getByName('updated_by')).toMatchObject({ type: 'relation', collectionId: 'id_users' });
    expect(app.cols.lisa_jobs.fields.getByName('kind').values).toContain('journey_backfill');
  });

  it('creates matter_events with a unique dedupe per matter and the matter access rule', () => {
    const app = fakeApp();
    load().up(app);
    const c = app.cols.matter_events;
    expect(names(c)).toEqual(['firm', 'matter', 'date', 'kind', 'title', 'detail', 'source', 'status', 'actor', 'refs', 'data', 'history', 'dedupe', 'created', 'updated']);
    expect(c.fields.getByName('kind').values).toEqual(['opened', 'intake', 'conversation', 'client_call', 'filing', 'hearing_listed', 'hearing_outcome', 'next_date', 'adjourned_suggested', 'order', 'judgment', 'deadline_set', 'closed', 'reopened', 'note', 'portal', 'other']);
    expect(c.fields.getByName('status').values).toEqual(['confirmed', 'suggested', 'dismissed']);
    expect(c.fields.getByName('source').values).toEqual(['lawyer', 'causelist', 'court_site', 'lisa', 'system']);
    expect(c.fields.getByName('matter')).toMatchObject({ required: true, cascadeDelete: true });
    expect(c.indexes).toContain('CREATE UNIQUE INDEX idx_matter_events_dedupe ON matter_events (matter, dedupe)');
    expect(c.indexes).toContain('CREATE INDEX idx_matter_events_matter ON matter_events (matter, date)');
    expect(c.listRule).toBe(RULE);
    expect(c.viewRule).toBe(RULE);
    expect([c.createRule, c.updateRule, c.deleteRule]).toEqual([null, null, null]);
  });

  it('creates matter_notes: protected files, soft-deleted notes hidden by the rule', () => {
    const app = fakeApp();
    load().up(app);
    const c = app.cols.matter_notes;
    expect(names(c)).toEqual(['firm', 'matter', 'author', 'updated_by', 'kind', 'title', 'body', 'files', 'pinned', 'hearing', 'held_on', 'outcomes', 'next_date', 'deleted_at', 'deleted_by', 'hearing_note', 'created', 'updated']);
    expect(c.fields.getByName('kind').values).toEqual(['note', 'hearing', 'idea']);
    expect(c.fields.getByName('files')).toMatchObject({ type: 'file', protected: true, maxSize: 52428800 });
    expect(c.fields.getByName('body').max).toBe(200000);
    expect(c.fields.getByName('hearing')).toMatchObject({ collectionId: 'id_deadlines' });
    expect(c.listRule).toBe(`${RULE} && deleted_at = ""`);
    expect(c.viewRule).toBe(c.listRule);
    expect([c.createRule, c.updateRule, c.deleteRule]).toEqual([null, null, null]);
  });

  it('is idempotent: a second run changes nothing', () => {
    const app = fakeApp();
    const m = load();
    m.up(app);
    const after = JSON.stringify(app.cols);
    const people = JSON.stringify(app.people);
    const saves = app.saves();
    m.up(app);
    expect(JSON.stringify(app.cols)).toBe(after);
    expect(JSON.stringify(app.people)).toBe(people);
    expect(app.saves()).toBe(saves);
  });

  it('down removes what it added and resets the new origins', () => {
    const app = fakeApp();
    const m = load();
    m.up(app);
    m.down(app);
    expect(app.cols.matter_events).toBeUndefined();
    expect(app.cols.matter_notes).toBeUndefined();
    expect(names(app.cols.users)).toEqual(['name', 'causelist_names', 'enrolment_no']);
    expect(names(app.cols.causelist_items)).toEqual(['firm', 'users']);
    expect(names(app.cols.deadlines)).toEqual(['origin']);
    expect(app.cols.deadlines.fields.getByName('origin').values).toEqual(['manual', 'extracted', 'email', 'hearing_note', 'calendar', 'causelist']);
    expect(app.cols.lisa_jobs.fields.getByName('kind').values).not.toContain('journey_backfill');
    expect(app.sql).toEqual(["DELETE FROM lisa_jobs WHERE kind = 'journey_backfill'", "UPDATE deadlines SET origin = 'manual' WHERE origin IN ('hearing_update', 'closing')"]);
  });
});
