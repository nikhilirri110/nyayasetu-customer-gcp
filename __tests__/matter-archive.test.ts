// Archived matters and document deletion: status transitions, Nyaya Setu's matter
// order and filter, name matching, and the version chain a delete removes.
import { describe, it, expect } from 'vitest';
import { archivePatch, unarchivePatch, sortForLisa, visibleForLisa, matchMatterByName, isArchived } from '@/lib/os/matter-archive';
import { versionChain, removedGraphDocs } from '@/lib/os/source-delete';

const m = (id: string, status: string, last_activity = '', name = id, extra: Record<string, unknown> = {}) => ({ id, status, last_activity, name, number: id.toUpperCase(), ...extra });

describe('archive transitions', () => {
  it('archives and remembers the status it had', () => {
    const now = new Date('2026-10-11T10:00:00Z');
    expect(archivePatch({ status: 'on_hold' }, now)).toEqual({ status: 'archived', archived_from: 'on_hold', archived_at: '2026-10-11T10:00:00.000Z' });
    expect(archivePatch({ status: 'closed' }).archived_from).toBe('closed');
  });
  it('treats an unknown or empty status as active', () => {
    expect(archivePatch({ status: '' }).archived_from).toBe('active');
    expect(archivePatch({}).archived_from).toBe('active');
  });
  it('restores the previous status, or active if it was not kept', () => {
    expect(unarchivePatch({ status: 'archived', archived_from: 'onboarding' })).toEqual({ status: 'onboarding', archived_from: '', archived_at: '' });
    expect(unarchivePatch({ status: 'archived', archived_from: '' }).status).toBe('active');
    expect(unarchivePatch({ status: 'archived', archived_from: 'archived' }).status).toBe('active');
  });
  it('refuses to archive twice or restore a live matter (409)', () => {
    expect(() => archivePatch({ status: 'archived' })).toThrow(/already archived/);
    expect(() => unarchivePatch({ status: 'active' })).toThrow(/not archived/);
    try { unarchivePatch({ status: 'closed' }); } catch (e: any) { expect(e.status).toBe(409); }
  });
});

describe("Nyaya Setu's matter list", () => {
  const list = [
    m('a', 'closed', '2026-10-10'), m('b', 'active', '2026-09-01'), m('c', 'archived', '2026-10-11'),
    m('d', 'on_hold', '2026-10-09'), m('e', 'active', '2026-10-01'), m('f', 'onboarding', '2026-10-05'),
  ];
  it('sorts active, onboarding, on hold, closed, archived; newest activity first within each', () => {
    expect(sortForLisa(list).map((x) => x.id)).toEqual(['e', 'b', 'f', 'd', 'a', 'c']);
  });
  it('leaves archived matters out unless asked for', () => {
    expect(visibleForLisa(list).map((x) => x.id)).toEqual(['e', 'b', 'f', 'd', 'a']);
    expect(visibleForLisa(list, { includeArchived: true }).map((x) => x.id)).toContain('c');
    expect(isArchived(list[2])).toBe(true);
  });
  it('does not mutate the input', () => {
    const copy = list.map((x) => x.id);
    sortForLisa(list);
    expect(list.map((x) => x.id)).toEqual(copy);
  });
});

describe('matching a matter by name', () => {
  const list = [
    m('h1', 'archived', '', 'Harbor Freight acquisition'),
    m('h2', 'active', '', 'Harbor Point lease'),
    m('k', 'active', '', 'Keane employment dispute', { expand: { client: { name: 'Northwind' } } }),
  ];
  it('prefers a live matter over an archived one with the same score', () => {
    expect(matchMatterByName(list, 'the harbor matter')).toEqual({ match: list[1] });
  });
  it('reaches the archived matter when the lawyer says archived', () => {
    expect(matchMatterByName(list, 'the archived harbor matter')).toEqual({ match: list[0] });
  });
  it('falls back to an archived matter when no live one matches', () => {
    expect(matchMatterByName(list, 'freight')).toEqual({ match: list[0] });
  });
  it('matches the client name and reports ambiguity', () => {
    expect(matchMatterByName(list, 'northwind')).toEqual({ match: list[2] });
    const two = [m('x', 'active', '', 'Alpha supply'), m('y', 'active', '', 'Alpha licence')];
    expect(matchMatterByName(two, 'alpha')).toEqual({ ambiguous: two });
    expect(matchMatterByName(list, 'the matter')).toBeNull();
    expect(matchMatterByName(list, 'zebra')).toBeNull();
  });
});

describe('deleting a document', () => {
  const all = [
    { id: 'v3', supersedes: 'v2' }, { id: 'v2', supersedes: 'v1' }, { id: 'v1', supersedes: '' }, { id: 'other', supersedes: '' },
  ];
  it('removes the version and every earlier one, newest first', () => {
    expect(versionChain(all, 'v3')).toEqual(['v3', 'v2', 'v1']);
    expect(versionChain(all, 'v2')).toEqual(['v2', 'v1']);
    expect(versionChain(all, 'other')).toEqual(['other']);
    expect(versionChain(all, 'missing')).toEqual([]);
  });
  it('stops on a cycle and at versions outside the matter', () => {
    expect(versionChain([{ id: 'a', supersedes: 'b' }, { id: 'b', supersedes: 'a' }], 'a')).toEqual(['a', 'b']);
    expect(versionChain([{ id: 'a', supersedes: 'elsewhere' }], 'a')).toEqual(['a']);
  });
  it('counts graph documents that no longer exist', () => {
    const nodes = [{ type: 'document', ref: 's1' }, { type: 'document', ref: 's2' }, { type: 'person', ref: 's3' }, { type: 'document' }];
    expect(removedGraphDocs(nodes, new Set(['s1']))).toBe(1);
    expect(removedGraphDocs(nodes, new Set(['s1', 's2']))).toBe(0);
  });
});
