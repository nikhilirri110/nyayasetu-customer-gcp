import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// P1: the PocketBase migration adds the walled_users term to the matter rule and
// every rule that reads through a matter team, and its down step restores them.
const src = readFileSync(path.resolve(__dirname, '../infra/v5/pocketbase/pb_migrations/1790002550_wall_rules.js'), 'utf8');

function load() {
  let up: (app: any) => void = () => {};
  let down: (app: any) => void = () => {};
  new Function('migrate', src)((u: any, d: any) => { up = u; down = d; });
  return { up, down };
}

const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
const TEAM = LIVE + ' && matter.firm = @request.auth.firm && matter.team.id ?= @request.auth.id';
const start = () => ({
  matters: LIVE + ' && firm = @request.auth.firm && team.id ?= @request.auth.id',
  sources: TEAM,
  events: LIVE + ' && firm = @request.auth.firm && (matter.team.id ?= @request.auth.id || matter = "")',
  browser_tasks: '@request.auth.id != "" && (user = @request.auth.id || (matter != "" && matter.firm = @request.auth.firm && matter.team.id ?= @request.auth.id))',
  clients: LIVE + ' && firm = @request.auth.firm',
});

function fakeApp(rules: Record<string, string>) {
  const cols: Record<string, any> = {};
  for (const [n, r] of Object.entries(rules)) cols[n] = { name: n, listRule: r, viewRule: r };
  let saves = 0;
  return {
    cols, saves: () => saves,
    findCollectionByNameOrId(n: string) { if (!cols[n]) throw new Error('missing'); return cols[n]; },
    save() { saves++; },
  };
}

describe('1790002550_wall_rules migration', () => {
  it('adds the wall term to matters and team-scoped rules only', () => {
    const { up } = load();
    const app = fakeApp(start());
    up(app);
    expect(app.cols.matters.listRule).toContain('(team.id ?= @request.auth.id && walled_users.id != @request.auth.id)');
    for (const n of ['sources', 'events', 'browser_tasks']) {
      expect(app.cols[n].viewRule).toContain('(matter.team.id ?= @request.auth.id && matter.walled_users.id != @request.auth.id)');
    }
    expect(app.cols.clients.listRule).toBe(start().clients);
  });

  it('is idempotent and reversible', () => {
    const { up, down } = load();
    const app = fakeApp(start());
    up(app);
    const once = JSON.stringify(app.cols);
    up(app);
    expect(JSON.stringify(app.cols)).toBe(once);
    down(app);
    for (const [n, r] of Object.entries(start())) expect(app.cols[n].listRule).toBe(r);
  });
});
