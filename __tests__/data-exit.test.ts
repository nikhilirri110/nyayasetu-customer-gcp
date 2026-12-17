// Firm exit, the app side: who may export, delete, restore and hold a matter;
// the soft delete hiding a matter everywhere (Nyaya Setu's lists, name matching and
// the PocketBase read rules); legal hold; offboarding; download tokens.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  adminRefusal, deletePatch, exportRefusal, GRACE_DAYS, holdPatch, namesMatch, offboardRefusal, purgeDue, restorePatch, withoutDeleted,
} from '@/lib/os/data-exit';
import { matchMatterByName, visibleForLisa } from '@/lib/os/matter-archive';

vi.mock('@/lib/os/server', () => ({ adminPb: async () => ({}), HttpError: class extends Error {} }));

const partner = { id: 'p1', firm: 'f1', role: 'partner' as const };
const associate = { id: 'a1', firm: 'f1', role: 'associate' as const };
const admin = { id: 'ad1', firm: 'f1', role: 'admin' as const };
const matter = (o: Record<string, unknown> = {}) => ({ id: 'm1', firm: 'f1', name: 'Sharma v. Kapoor', status: 'active' as const, team: ['p1', 'a1', 'ad1'], walled_users: [] as string[], responsible_partner: 'p1', ...o });

describe('matter export access', () => {
  it('lets a partner or admin on the team export', () => {
    expect(exportRefusal(partner, matter())).toBeNull();
    expect(exportRefusal(admin, matter())).toBeNull();
  });
  it('lets the responsible partner export whatever their role', () => {
    expect(exportRefusal(associate, matter({ responsible_partner: 'a1' }))).toBeNull();
  });
  it('refuses an associate, someone off the team, a walled partner, another firm and a deleted matter', () => {
    expect(exportRefusal(associate, matter())).toMatch(/partner or admin/);
    expect(exportRefusal(partner, matter({ team: ['a1'] }))).toMatch(/not on this matter team/);
    expect(exportRefusal(partner, matter({ walled_users: ['p1'] }))).toMatch(/ethical wall/);
    expect(exportRefusal({ ...partner, firm: 'f2' }, matter())).toBe('Matter not found');
    expect(exportRefusal(partner, matter({ status: 'deleted' }))).toBe('Matter not found');
  });
});

describe('delete, restore and legal hold', () => {
  it('only a firm admin of the same firm who is not walled', () => {
    expect(adminRefusal(admin, matter({ team: [] }))).toBeNull();
    expect(adminRefusal(partner, matter())).toMatch(/firm admin/);
    expect(adminRefusal(admin, matter({ walled_users: ['ad1'] }))).toMatch(/ethical wall/);
    expect(adminRefusal({ ...admin, firm: 'f2' }, matter())).toBe('Matter not found');
  });
  it('soft deletes with the typed name and schedules the purge after the grace period', () => {
    const now = new Date('2026-10-15T10:00:00Z');
    const p = deletePatch(matter({ status: 'on_hold' }), admin, '  sharma   V. kapoor ', now);
    expect(p).toMatchObject({ status: 'deleted', deleted_from: 'on_hold', deleted_by: 'ad1', deleted_at: now.toISOString() });
    expect(Date.parse(p.purge_after) - now.getTime()).toBe(GRACE_DAYS * 86400_000);
  });
  it('refuses a wrong name (400), a second delete (409) and a matter on legal hold (409)', () => {
    const code = (f: () => unknown) => { try { f(); return 0; } catch (e: any) { return e.status; } };
    expect(code(() => deletePatch(matter(), admin, 'Sharma'))).toBe(400);
    expect(code(() => deletePatch(matter({ status: 'deleted' }), admin, 'Sharma v. Kapoor'))).toBe(409);
    expect(code(() => deletePatch(matter({ legal_hold: true }), admin, 'Sharma v. Kapoor'))).toBe(409);
  });
  it('restores the status it had, archived included', () => {
    expect(restorePatch({ ...matter({ status: 'deleted' }), deleted_from: 'archived' }).status).toBe('archived');
    expect(restorePatch({ ...matter({ status: 'deleted' }), deleted_from: '' })).toMatchObject({ status: 'active', purge_after: '', deleted_by: '' });
    expect(() => restorePatch(matter())).toThrow(/not deleted/);
  });
  it('places and lifts a hold', () => {
    expect(holdPatch(matter(), admin, true, 'SEC inquiry')).toMatchObject({ legal_hold: true, legal_hold_note: 'SEC inquiry', legal_hold_by: 'ad1' });
    expect(holdPatch(matter({ legal_hold: true }), admin, false)).toMatchObject({ legal_hold: false, legal_hold_note: '' });
    expect(() => holdPatch(matter({ legal_hold: true }), admin, true)).toThrow(/already/);
  });
  it('purges only deleted matters past their date and never one on hold', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const due = { ...matter({ status: 'deleted' }), purge_after: '2026-11-14 10:00:00.000Z' };
    expect(purgeDue(due, now)).toBe(true);
    expect(purgeDue({ ...due, legal_hold: true }, now)).toBe(false);
    expect(purgeDue({ ...due, purge_after: '2026-12-20 10:00:00.000Z' }, now)).toBe(false);
    expect(purgeDue({ ...due, status: 'active' }, now)).toBe(false);
  });
});

describe('a deleted matter is hidden everywhere', () => {
  const list = [
    { id: 'a', name: 'Heska acquisition', status: 'active', last_activity: '2026-10-10' },
    { id: 'b', name: 'Heska lease', status: 'deleted', last_activity: '2026-10-12' },
    { id: 'c', name: 'Old Heska', status: 'archived', last_activity: '2026-10-01' },
  ];
  it('is not in Nyaya Setu\'s matters, even when archived ones are asked for', () => {
    expect(visibleForLisa(list).map((m) => m.id)).toEqual(['a']);
    expect(visibleForLisa(list, { includeArchived: true }).map((m) => m.id)).toEqual(['a', 'c']);
    expect(withoutDeleted(list).map((m) => m.id)).toEqual(['a', 'c']);
  });
  it('is never matched by name', () => {
    expect(matchMatterByName(list, 'heska lease')).toEqual({ match: list[0] });
    expect(matchMatterByName([list[1]], 'heska lease')).toBeNull();
  });

  // The PocketBase read rules (migration 1790002610).
  const src = readFileSync(path.resolve(__dirname, '../infra/v5/pocketbase/pb_migrations/1790002610_deleted_rules.js'), 'utf8');
  const load = () => {
    let up: (app: any) => void = () => {}, down: (app: any) => void = () => {};
    new Function('migrate', src)((u: any, d: any) => { up = u; down = d; });
    return { up, down };
  };
  const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
  const start = (): Record<string, string> => ({
    matters: LIVE + ' && firm = @request.auth.firm && (team.id ?= @request.auth.id && walled_users.id != @request.auth.id)',
    sources: LIVE + ' && matter.firm = @request.auth.firm && (matter.team.id ?= @request.auth.id && matter.walled_users.id != @request.auth.id)',
    tasks: LIVE + ' && firm = @request.auth.firm && (assignee = @request.auth.id || (matter != "" && matter.team.id ?= @request.auth.id))',
    clients: LIVE + ' && firm = @request.auth.firm',
  });
  const fakeApp = (rules: Record<string, string>) => {
    const cols: Record<string, any> = {};
    for (const [n, r] of Object.entries(rules)) cols[n] = { name: n, listRule: r, viewRule: r };
    return { cols, findCollectionByNameOrId(n: string) { if (!cols[n]) throw new Error('missing'); return cols[n]; }, save() {} };
  };
  it('gates the matter rule and every rule that reads through a matter', () => {
    const { up } = load();
    const app = fakeApp(start());
    up(app);
    expect(app.cols.matters.listRule).toBe(`(${start().matters}) && status != "deleted"`);
    expect(app.cols.sources.viewRule).toBe(`(${start().sources}) && matter.status != "deleted"`);
    expect(app.cols.tasks.listRule.endsWith('&& matter.status != "deleted"')).toBe(true);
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

describe('offboarding', () => {
  const firm = { name: 'Mehta & Rao', status: 'suspended' };
  it('needs a suspended or cancelled firm, the typed name and a sane grace period', () => {
    expect(offboardRefusal(firm, 'mehta & rao', 30)).toBeNull();
    expect(offboardRefusal({ ...firm, status: 'active' }, 'Mehta & Rao', 30)).toMatch(/Suspend or cancel/);
    expect(offboardRefusal(firm, 'Mehta', 30)).toMatch(/Type the firm name/);
    expect(offboardRefusal(firm, 'Mehta & Rao', 2)).toMatch(/Choose/);
    expect(offboardRefusal({ ...firm, offboard_after: '2026-12-01' }, 'Mehta & Rao', 30)).toMatch(/already scheduled/);
    expect(offboardRefusal({ ...firm, purged_at: '2026-12-01' }, 'Mehta & Rao', 30)).toMatch(/already been removed/);
  });
  it('compares names exactly apart from case and spacing', () => {
    expect(namesMatch('Mehta  &  Rao', 'Mehta & Rao')).toBe(true);
    expect(namesMatch('', '')).toBe(false);
    expect(namesMatch('Mehta & Rao LLP', 'Mehta & Rao')).toBe(false);
  });
});

describe('download tokens', () => {
  it('match only the stored hash, and a browser never sees tokens', async () => {
    const { hashToken, tokenMatches, exportView } = await import('@/lib/os/data-exit-server');
    const h = hashToken('secret-token');
    expect(tokenMatches('secret-token', h)).toBe(true);
    expect(tokenMatches('other', h)).toBe(false);
    expect(tokenMatches('secret-token', '')).toBe(false);
    const v = exportView({ id: 'x1', status: 'ready', token_hash: h, ticket_hash: h, file: 'export_abc.zip', withheld: ['m9'] });
    expect(JSON.stringify(v)).not.toContain(h);
    expect(v).not.toHaveProperty('file');
    expect(v.withheld).toBe(1);
  });
});
