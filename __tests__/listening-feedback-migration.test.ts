import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// 1790002900_listening_feedback: Discard/Restore, progress and suggestions on
// conversations; idempotent, read rules untouched (the starter reads their own
// discarded conversation), and a down step that removes only what it added.
const src = readFileSync(path.resolve(__dirname, '../infra/v5/pocketbase/pb_migrations/1790002900_listening_feedback.js'), 'utf8');

class Field { constructor(o: any) { Object.assign(this, o); } }
class Fields {
  list: any[];
  constructor(l: any[]) { this.list = l.map((f) => ({ ...f })); }
  getByName(n: string) { return this.list.find((f) => f.name === n); }
  add(f: any) { this.list.push(f); }
  removeByName(n: string) { this.list = this.list.filter((f) => f.name !== n); }
}
class Collection {
  name: string; id: string; fields: Fields; indexes: string[]; listRule: any; viewRule: any;
  constructor(o: any) { this.name = o.name; this.id = `id_${o.name}`; this.fields = new Fields(o.fields || []); this.indexes = o.indexes || []; this.listRule = o.listRule; this.viewRule = o.viewRule; }
}

function load() {
  let up: (app: any) => void = () => {};
  let down: (app: any) => void = () => {};
  new Function('migrate', 'Collection', 'Field', src)((u: any, d: any) => { up = u; down = d; }, Collection, Field);
  return { up, down };
}

// The read rule 1790002800_india_pilot.js left on conversations.
const RULE = '@request.auth.id != "" && @request.auth.disabled = false && firm = @request.auth.firm && ((mode = "" && user = @request.auth.id) || (matter = "" && started_by = @request.auth.id) || (matter != "" && (matter.team.id ?= @request.auth.id && matter.walled_users.id != @request.auth.id && matter.status != "deleted")))';

function fakeApp() {
  const cols: Record<string, Collection> = {
    users: new Collection({ name: 'users', fields: [{ name: 'name' }] }),
    conversations: new Collection({ name: 'conversations', fields: [{ name: 'firm' }, { name: 'status', type: 'select', values: ['recording', 'processing', 'ready', 'filed', 'failed', 'discarded'] }, { name: 'speakers', type: 'json' }], indexes: ['CREATE INDEX idx_conversations_matter ON conversations (matter, created)'], listRule: RULE, viewRule: RULE }),
  };
  let saves = 0;
  return {
    cols, saves: () => saves,
    findCollectionByNameOrId(n: string) { if (!cols[n]) throw new Error('missing'); return cols[n]; },
    save(c: Collection) { cols[c.name] = c; saves++; },
  };
}

const names = (c: Collection) => c.fields.list.map((f) => f.name);

describe('1790002900_listening_feedback migration', () => {
  it('adds discard, progress and suggestion fields to conversations, rules unchanged', () => {
    const app = fakeApp();
    load().up(app);
    const c = app.cols.conversations;
    expect(names(c)).toEqual(['firm', 'status', 'speakers', 'discarded_at', 'discarded_by', 'prev_status', 'progress', 'suggestions', 'suggestions_at']);
    expect(c.fields.getByName('discarded_at').type).toBe('date');
    expect(c.fields.getByName('discarded_by')).toMatchObject({ type: 'relation', collectionId: 'id_users', maxSelect: 1, cascadeDelete: false });
    expect(c.fields.getByName('prev_status')).toMatchObject({ type: 'text', max: 20 });
    expect(c.fields.getByName('progress').type).toBe('json');
    expect(c.fields.getByName('suggestions').type).toBe('json');
    expect(c.indexes).toContain('CREATE INDEX idx_conversations_discarded ON conversations (started_by, status, discarded_at)');
    // The starter still lists and views their own (discarded) unfiled conversation.
    expect(c.listRule).toBe(RULE);
    expect(c.viewRule).toBe(RULE);
    expect(c.listRule).toContain('(matter = "" && started_by = @request.auth.id)');
  });

  it('is idempotent: a second run changes nothing', () => {
    const app = fakeApp();
    const m = load();
    m.up(app);
    const after = JSON.stringify(app.cols.conversations);
    const saves = app.saves();
    m.up(app);
    expect(JSON.stringify(app.cols.conversations)).toBe(after);
    expect(app.saves()).toBe(saves);
  });

  it('down removes only what it added', () => {
    const app = fakeApp();
    const m = load();
    m.up(app);
    m.down(app);
    expect(names(app.cols.conversations)).toEqual(['firm', 'status', 'speakers']);
    expect(app.cols.conversations.indexes).toEqual(['CREATE INDEX idx_conversations_matter ON conversations (matter, created)']);
    expect(app.cols.conversations.listRule).toBe(RULE);
  });
});
