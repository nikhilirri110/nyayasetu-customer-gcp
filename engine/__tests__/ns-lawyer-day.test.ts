// Nyaya Setu lawyer's day: every lawyer gets the 6:30 morning summary by
// email and in the app without setting anything up, and the evening "what
// happened in court?" reaches them by email (the web has no phone push).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';

let pb: any;
vi.mock('../src/pb.js', () => ({ db: async () => pb }));
vi.mock('../src/country.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/country.js')>();
  return { ...actual, COUNTRY: { code: 'IN', terms: actual.COUNTRIES.IN.terms }, terms: () => actual.COUNTRIES.IN.terms };
});

import { ensureMorningBriefs } from '../src/workflow/ns-defaults.js';
import { resetHearingPushCache, sendHearingNotices } from '../src/workflow/hearing-update.js';

const ist = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`);

afterEach(() => { vi.unstubAllEnvs(); });

describe('morning summary for everyone', () => {
  beforeEach(() => {
    pb = fakePb({
      users: [
        { id: 'a', firm: 'f1', disabled: false, email: 'a@x.in' },
        { id: 'b', firm: 'f1', disabled: true, email: 'b@x.in' },
        { id: 'c', firm: 'f1', disabled: false, email: 'c@x.in' },
      ],
      schedules: [{ id: 's1', user: 'c', firm: 'f1', kind: 'brief_morning', enabled: false, at: '08:00' }],
    });
  });

  it('gives each active lawyer without one a 6:30 India time summary by email and in the app', async () => {
    vi.stubEnv('NS_ROLE', 'instance');
    expect(await ensureMorningBriefs(ist('2026-11-08', '20:00'))).toBe(1);
    const s = (await pb.collection('schedules').getFullList({ filter: 'user = "a"' }))[0];
    expect(s).toMatchObject({ firm: 'f1', kind: 'brief_morning', enabled: true, at: '06:30', tz: 'Asia/Kolkata', channels: ['app', 'email'] });
    expect(new Date(String(s.next_run).replace(' ', 'T')).toISOString()).toBe(ist('2026-11-09', '06:30').toISOString());
  });

  it('leaves a lawyer who set their own alone, and runs once', async () => {
    vi.stubEnv('NS_ROLE', 'instance');
    await ensureMorningBriefs(ist('2026-11-08', '20:00'));
    expect(await ensureMorningBriefs(ist('2026-11-08', '20:10'))).toBe(0);
    const c = await pb.collection('schedules').getFullList({ filter: 'user = "c"' });
    expect(c).toHaveLength(1);
    expect(c[0].at).toBe('08:00');
  });

  it('does nothing on the shared site', async () => {
    vi.stubEnv('NS_ROLE', '');
    expect(await ensureMorningBriefs(ist('2026-11-08', '20:00'))).toBe(0);
  });
});

describe('evening follow-up by email', () => {
  beforeEach(() => {
    resetHearingPushCache();
    pb = fakePb({
      firms: [{ id: 'f1', status: 'active' }],
      users: [
        { id: 'u1', timezone: 'Asia/Kolkata', email: 'u1@x.in', name: 'Advocate One' },
        { id: 'u2', timezone: 'Asia/Kolkata', email: 'u2@x.in', name: 'Advocate Two' },
        { id: 'u3', timezone: 'Asia/Kolkata', email: 'u3@x.in', name: 'Walled' },
      ],
      devices: [], push_log: [], causelist_items: [],
      matters: [{ id: 'm1', firm: 'f1', name: 'Rao v. State', number: 'WP-1234', team: ['u1', 'u2', 'u3'], walled_users: ['u3'], status: 'active' }],
      deadlines: [{ id: 'h1', matter: 'm1', kind: 'hearing', due: '2026-11-08 12:00:00.000Z', all_day: true, status: 'open', outcome: [] }],
    });
  });

  it('emails each lawyer on the case once, with a link to record what happened', async () => {
    vi.stubEnv('NS_ROLE', 'instance');
    const mail = vi.fn(async (_to: any, _subject: string, _text: string) => 'sent' as const);
    await sendHearingNotices(ist('2026-11-08', '18:30'), { push: async () => 0, mail });
    expect(mail.mock.calls.map((c) => c[0].address).sort()).toEqual(['u1@x.in', 'u2@x.in']);
    expect(mail.mock.calls[0][1]).toMatch(/What happened in court/);
    expect(mail.mock.calls[0][2]).toMatch(/\/m\/matters\/m1\/hearing-update\?h=h1/);
    resetHearingPushCache(); // an engine restart
    await sendHearingNotices(ist('2026-11-08', '19:30'), { push: async () => 0, mail });
    expect(mail).toHaveBeenCalledTimes(2);
  });

  it('sends no email on the shared site (push only, as before)', async () => {
    vi.stubEnv('NS_ROLE', '');
    const mail = vi.fn(async () => 'sent' as const);
    await sendHearingNotices(ist('2026-11-08', '18:30'), { push: async () => 0, mail });
    expect(mail).not.toHaveBeenCalled();
  });
});
