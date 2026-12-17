import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// 1790002800_india_pilot: extends the call-memory `conversations` collection
// without breaking it, adds every India pilot field and collection, is
// idempotent, and its down step restores the memory collection.
const src = readFileSync(path.resolve(__dirname, '../infra/v5/pocketbase/pb_migrations/1790002800_india_pilot.js'), 'utf8');

class Field { constructor(o: any) { Object.assign(this, o); } }
class Fields {
  list: any[];
  constructor(l: any[]) { this.list = l.map((f) => ({ ...f })); }
  getByName(n: string) { return this.list.find((f) => f.name === n); }
  add(f: any) { this.list.push(f); }
  removeByName(n: string) { this.list = this.list.filter((f) => f.name !== n); }
}
class Collection {
  name: string; fields: Fields; indexes: string[]; listRule: any; viewRule: any;
  constructor(o: any) { this.name = o.name; this.fields = new Fields(o.fields || []); this.indexes = o.indexes || []; this.listRule = o.listRule; this.viewRule = o.viewRule; }
}

function load() {
  let up: (app: any) => void = () => {};
  let down: (app: any) => void = () => {};
  new Function('migrate', 'Collection', 'Field', src)((u: any, d: any) => { up = u; down = d; }, Collection, Field);
  return { up, down };
}

const MEMORY_RULE = '@request.auth.id != "" && user = @request.auth.id';
function fakeApp() {
  const sel = (name: string, values: string[]) => ({ name, type: 'select', values });
  const cols: Record<string, Collection> = {};
  const add = (name: string, fields: any[], rule = '') => { cols[name] = new Collection({ name, fields, listRule: rule, viewRule: rule }); };
  for (const n of ['firms', 'users', 'matters', 'clients', 'contacts']) add(n, [{ name: 'name', type: 'text' }]);
  add('conversations', [{ name: 'firm' }, { name: 'user', required: true }, { name: 'channel', required: true }, { name: 'ref' }, { name: 'turns' }, { name: 'asks' }], MEMORY_RULE);
  add('sources', [sel('origin', ['upload', 'data_room', 'email', 'dms', 'generated', 'intake'])]);
  add('deadlines', [sel('origin', ['manual', 'extracted', 'email', 'hearing_note', 'calendar'])]);
  add('lisa_jobs', [sel('kind', ['hearing_extract', 'closure_draft', 'hearing_prep', 'email_read', 'brief'])]);
  add('phone_callbacks', [{ name: 'phone' }]);
  const sql: string[] = [];
  return {
    cols, sql,
    findCollectionByNameOrId(n: string) { if (!cols[n]) throw new Error('missing'); return cols[n]; },
    save(c: Collection) { cols[c.name] = c; },
    delete(c: Collection) { delete cols[c.name]; },
    db: () => ({ newQuery: (q: string) => ({ execute: () => { sql.push(q); } }) }),
  };
}

const names = (c: Collection) => c.fields.list.map((f) => f.name);

describe('1790002800_india_pilot migration', () => {
  it('extends conversations, keeping the call-memory fields and rule', () => {
    const app = fakeApp();
    load().up(app);
    const c = app.cols.conversations;
    expect(names(c)).toEqual(expect.arrayContaining(['user', 'channel', 'turns', 'asks', 'matter', 'started_by', 'mode', 'status', 'languages', 'segments', 'speakers', 'summary', 'extraction', 'match', 'gaps', 'audio', 'files', 'error']));
    expect(c.fields.getByName('user').required).toBe(false);
    expect(c.fields.getByName('status').values).toEqual(['recording', 'processing', 'ready', 'filed', 'failed', 'discarded']);
    expect(c.listRule).toContain('(mode = "" && user = @request.auth.id)');
    expect(c.listRule).toContain('(matter = "" && started_by = @request.auth.id)');
    expect(c.listRule).toContain('matter.walled_users.id != @request.auth.id');
    expect(c.listRule).toContain('matter.status != "deleted"');
  });

  it('adds the contract fields and collections', () => {
    const app = fakeApp();
    load().up(app);
    expect(names(app.cols.clients)).toEqual(expect.arrayContaining(['phone', 'language', 'email']));
    expect(names(app.cols.contacts)).toContain('phone');
    expect(names(app.cols.users)).toEqual(expect.arrayContaining(['causelist_names', 'enrolment_no']));
    expect(names(app.cols.matters)).toEqual(expect.arrayContaining(['court_code', 'case_numbers']));
    expect(names(app.cols.deadlines)).toEqual(expect.arrayContaining(['item_no', 'court_hall', 'bench']));
    expect(app.cols.deadlines.fields.getByName('origin').values).toContain('causelist');
    expect(app.cols.sources.fields.getByName('origin').values).toEqual(expect.arrayContaining(['listening', 'client_call']));
    expect(app.cols.lisa_jobs.fields.getByName('kind').values).toContain('conversation_process');
    expect(names(app.cols.causelist_items)).toContain('removed_at');
    expect(app.cols.causelist_items.listRule).toContain('firm = @request.auth.firm && (matter = "" || (matter.walled_users.id != @request.auth.id');
    expect(names(app.cols.firms)).toContain('causelist_names');
    expect(app.cols.users.fields.getByName('enrolment_no').hidden).toBeFalsy();
    expect(app.cols.causelist_items.indexes[0]).toMatch(/UNIQUE INDEX .* \(firm, date, court_code, court_hall, item_no, case_number\)/);
    expect(names(app.cols.causelist_runs)).toEqual(expect.arrayContaining(['court_code', 'date', 'status', 'items', 'error', 'fetched_at']));
    const cc = app.cols.client_calls;
    expect(names(cc)).toEqual(expect.arrayContaining(['firm', 'matter', 'client', 'contact', 'phone', 'language', 'requested_by', 'gaps', 'status', 'scheduled_for', 'attempts', 'next_attempt_at', 'transcript', 'answers', 'summary', 'audio', 'plivo_call', 'cost_usd', 'notify_advocate']));
    expect(cc.fields.getByName('status').values).toContain('cancelled');
    expect(cc.fields.getByName('audio').maxSelect).toBe(10);
    expect(names(app.cols.phone_callbacks)).toContain('client_call');
  });

  it('is idempotent and reversible', () => {
    const { up, down } = load();
    const app = fakeApp();
    up(app);
    const once = JSON.stringify(app.cols);
    up(app);
    expect(JSON.stringify(app.cols)).toBe(once);
    down(app);
    for (const n of ['causelist_items', 'causelist_runs', 'client_calls']) expect(app.cols[n]).toBeUndefined();
    const c = app.cols.conversations;
    expect(names(c)).toEqual(['firm', 'user', 'channel', 'ref', 'turns', 'asks']);
    expect(c.fields.getByName('user').required).toBe(true);
    expect(c.listRule).toBe(MEMORY_RULE);
    expect(app.cols.sources.fields.getByName('origin').values).not.toContain('listening');
    expect(names(app.cols.matters)).toEqual(['name']);
  });
});

describe('1790002810_india_pilot_fixes migration', () => {
  const fix = readFileSync(path.resolve(__dirname, '../infra/v5/pocketbase/pb_migrations/1790002810_india_pilot_fixes.js'), 'utf8');
  const loadFix = () => {
    let up: (app: any) => void = () => {};
    let down: (app: any) => void = () => {};
    new Function('migrate', 'Collection', 'Field', fix)((u: any, d: any) => { up = u; down = d; }, Collection, Field);
    return { up, down };
  };

  it('raises client_calls.audio to 50 files, adds deferrals and causelist_runs.halls_failed, idempotent and reversible', () => {
    const app = fakeApp();
    load().up(app);
    const { up, down } = loadFix();
    up(app);
    up(app);
    const cc = app.cols.client_calls;
    expect(cc.fields.getByName('audio').maxSelect).toBe(50);
    expect(cc.fields.list.filter((f: any) => f.name === 'deferrals')).toHaveLength(1);
    expect(app.cols.causelist_runs.fields.list.filter((f: any) => f.name === 'halls_failed')).toHaveLength(1);
    down(app);
    expect(app.cols.causelist_runs.fields.getByName('halls_failed')).toBeUndefined();
    expect(app.cols.client_calls.fields.getByName('audio').maxSelect).toBe(10);
    expect(app.cols.client_calls.fields.getByName('deferrals')).toBeUndefined();
  });

  it('does nothing where client_calls does not exist', () => {
    const app = fakeApp();
    expect(() => loadFix().up(app)).not.toThrow();
  });
});
