// H-2: all-day items land on their own date in every zone (calendar views, voice).
// H-4: approving a proposal twice applies it once.
// Zones are passed explicitly, so these pass whatever the machine's TZ is.
import { describe, expect, it, vi, beforeEach } from 'vitest';

const fake = vi.hoisted(() => {
  const state = {
    proposal: null as any,
    deadlines: [] as any[],
  };
  const pause = () => new Promise((r) => setTimeout(r, 5));
  const pb = {
    collection: (name: string) => ({
      getOne: async (id: string) => {
        await pause();
        if (name === 'proposals' && state.proposal?.id === id) return { ...state.proposal };
        if (name === 'matters') return { id, firm: 'f1', team: ['u1'], walled_users: [] };
        throw new Error('not found');
      },
      update: async (id: string, patch: any) => {
        await pause();
        if (name === 'proposals') state.proposal = { ...state.proposal, ...patch };
        return { id, ...patch };
      },
      create: async (rec: any) => {
        await pause();
        if (name === 'deadlines') state.deadlines.push(rec);
        return { id: `d${state.deadlines.length}`, ...rec };
      },
    }),
  };
  return { state, pb };
});

vi.mock('@/lib/os/server', () => {
  class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
  return {
    adminPb: async () => fake.pb,
    audit: async () => {},
    canonicalJson: (v: unknown) => JSON.stringify(v),
    sha256: (s: string) => s,
    HttpError,
  };
});
vi.mock('@/lib/os/mailer', () => ({ sendEmail: async () => {} }));

import { inWindow } from '@/lib/os/calendar-server';
import { decideProposal, oncePerKey } from '@/lib/os/proposals';
import { dayBounds, localDate } from '@/lib/os/schedule-time';

const ZONES = ['UTC', 'America/Los_Angeles', 'America/New_York', 'America/Denver', 'Asia/Kolkata'];

describe('calendar window (H-2)', () => {
  for (const tz of ZONES) {
    it(`day view in ${tz} shows that date's all-day items, old and new storage`, () => {
      const { start, end } = dayBounds(new Date('2026-10-15T12:00:00Z'), tz);
      for (const s of ['2026-10-15T12:00:00.000Z', '2026-10-15T00:00:00.000Z']) expect(inWindow(s, true, start, end, tz)).toBe(true);
      for (const s of ['2026-10-14T12:00:00.000Z', '2026-10-16T00:00:00.000Z', '2026-10-16T12:00:00.000Z']) expect(inWindow(s, true, start, end, tz)).toBe(false);
      // Timed: by instant, local midnight to midnight.
      expect(inWindow(start.toISOString(), false, start, end, tz)).toBe(true);
      expect(inWindow(new Date(end.getTime() - 60_000).toISOString(), false, start, end, tz)).toBe(true);
      expect(inWindow(end.toISOString(), false, start, end, tz)).toBe(false);
    });

    it(`week view in ${tz} keeps Monday's all-day item`, () => {
      const mon = dayBounds(new Date('2026-10-12T12:00:00Z'), tz).start;
      const next = dayBounds(new Date('2026-10-19T12:00:00Z'), tz).start;
      expect(inWindow('2026-10-12T12:00:00.000Z', true, mon, next, tz)).toBe(true);
      expect(inWindow('2026-10-12T00:00:00.000Z', true, mon, next, tz)).toBe(true);
      expect(inWindow('2026-10-19T12:00:00.000Z', true, mon, next, tz)).toBe(false);
    });
  }
});

describe('local "today" (M-10)', () => {
  it('differs from the UTC date at the edges of the day', () => {
    // 21:00 Oct 14 in Los Angeles is already Oct 15 in UTC.
    const usEvening = new Date('2026-10-15T04:00:00Z');
    expect(localDate(usEvening, 'America/Los_Angeles')).toBe('2026-10-14');
    expect(localDate(usEvening, 'UTC')).toBe('2026-10-15');
    // 03:00 Oct 15 in India is still Oct 14 in UTC.
    const indiaNight = new Date('2026-10-14T21:30:00Z');
    expect(localDate(indiaNight, 'Asia/Kolkata')).toBe('2026-10-15');
    expect(localDate(indiaNight, 'UTC')).toBe('2026-10-14');
  });
  it('reads a stored date-only value (12:00 UTC) as that date in US and India zones', () => {
    for (const tz of ZONES) expect(localDate(new Date('2026-10-14T12:00:00Z'), tz)).toBe('2026-10-14');
  });
});

describe('proposal decisions are idempotent (H-4)', () => {
  const user = { id: 'u1', firm: 'f1', role: 'associate', name: 'Asha' } as any;
  beforeEach(() => {
    fake.state.deadlines = [];
    fake.state.proposal = { id: 'p1', firm: 'f1', matter: 'm1', user: 'u1', change: 'add_deadline', status: 'pending', required_role: 'any', title: 'File reply', source_kind: 'email', payload: { title: 'File reply', due: '2026-10-20', all_day: true } };
  });

  it('a double click creates one deadline and the second gets 409', async () => {
    const [a, b] = await Promise.allSettled([decideProposal(user, 'p1', 'approve'), decideProposal(user, 'p1', 'approve')]);
    expect(fake.state.deadlines).toHaveLength(1);
    expect(fake.state.deadlines[0].due).toBe('2026-10-20T12:00:00.000Z');
    expect([a.status, b.status].sort()).toEqual(['fulfilled', 'rejected']);
    const err = (a.status === 'rejected' ? a.reason : (b as PromiseRejectedResult).reason) as any;
    expect(err.status).toBe(409);
    expect(fake.state.proposal.status).toBe('approved');
  });

  it('approve racing reject: only one wins', async () => {
    const r = await Promise.allSettled([decideProposal(user, 'p1', 'reject'), decideProposal(user, 'p1', 'approve')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(fake.state.deadlines).toHaveLength(0);
    expect(fake.state.proposal.status).toBe('rejected');
  });

  it('oncePerKey runs one at a time per key and frees the key after a failure', async () => {
    const order: string[] = [];
    const slow = (tag: string, fail = false) => async () => { order.push(`${tag}+`); await new Promise((r) => setTimeout(r, 5)); order.push(`${tag}-`); if (fail) throw new Error(tag); return tag; };
    const r = await Promise.allSettled([oncePerKey('k', slow('a', true)), oncePerKey('k', slow('b')), oncePerKey('k', slow('c')), oncePerKey('other', slow('x'))]);
    expect(r.map((x) => x.status)).toEqual(['rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
    const k = order.filter((t) => !t.startsWith('x'));
    expect(k).toEqual(['a+', 'a-', 'b+', 'b-', 'c+', 'c-']);
  });
});
