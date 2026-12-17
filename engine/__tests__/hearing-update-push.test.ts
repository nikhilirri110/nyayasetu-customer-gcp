// The evening "how did it go?" push at 18:30 local (IST on the India site),
// once per advocate per day; the 09:00 reminder only while nothing is recorded;
// "Is this you?" once per evening; and the new push kinds' content-free payloads.
import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';

let pb: any;
vi.mock('../src/pb.js', () => ({ db: async () => pb }));
vi.mock('../src/country.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/country.js')>();
  return { ...actual, COUNTRY: { code: 'IN', terms: actual.COUNTRIES.IN.terms }, terms: () => actual.COUNTRIES.IN.terms };
});

import { dueHearingPushes, planHearingNotices, resetHearingPushCache, sendConfirmNotices, sendHearingNotices } from '../src/workflow/hearing-update.js';
import { buildPayload } from '../src/workflow/push.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = JSON.stringify({ client_email: 'push@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() });

// Wall-clock IST.
const ist = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`);

const users = [
  { id: 'u1', timezone: 'Asia/Kolkata' },
  { id: 'u2', timezone: 'Asia/Kolkata' },
  { id: 'u3', timezone: 'Asia/Kolkata' },
  { id: 'u4', timezone: 'America/New_York' },
];
const hearing = (o: Record<string, unknown>) => ({ id: 'h1', matter: 'm1', kind: 'hearing', due: '2026-10-20 12:00:00.000Z', all_day: true, status: 'open', outcome: [], ...o });

let fcm: { user: string; title: string; body: string; data: any }[] = [];
function seed(extra: Record<string, any[]> = {}, firm: Record<string, unknown> = {}) {
  pb = fakePb({
    firms: [{ id: 'f1', status: 'active', ...firm }],
    users,
    devices: users.map((u) => ({ id: `d-${u.id}`, user: u.id, token: `tok-${u.id}`, push_enabled: true, prefs: null })),
    push_log: [],
    matters: [
      { id: 'm1', firm: 'f1', name: 'Rao v. State', number: 'WP-1234', team: ['u1', 'u2', 'u3'], walled_users: ['u3'], status: 'active' },
      { id: 'm2', firm: 'f1', name: 'Reddy v. Union', number: 'WP-77', team: ['u1'], walled_users: [], status: 'active' },
      { id: 'm3', firm: 'f1', name: 'Closed one', number: 'C', team: ['u1'], walled_users: [], status: 'archived' },
    ],
    deadlines: [],
    causelist_items: [],
    ...extra,
  });
}

beforeEach(() => {
  resetHearingPushCache();
  fcm = [];
  process.env.FCM_PROJECT_ID = 'proj';
  process.env.FCM_SERVICE_ACCOUNT_JSON = SA;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'ya29.test' }), { status: 200 });
    const m = JSON.parse(init.body).message;
    fcm.push({ user: String(m.token).replace('tok-', ''), title: m.notification.title, body: m.notification.body, data: m.data });
    return new Response(JSON.stringify({ name: 'ok' }), { status: 200 });
  }));
  seed();
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.FCM_PROJECT_ID; delete process.env.FCM_SERVICE_ACCOUNT_JSON; });

describe('evening hearing push', () => {
  it('waits for 18:30 IST, then asks once, with the hearing update link', async () => {
    seed({ deadlines: [hearing({})] });
    expect(await sendHearingNotices(ist('2026-10-20', '18:29'))).toBe(0);
    expect(await sendHearingNotices(ist('2026-10-20', '18:30'))).toBe(2);
    // u3 is walled off the matter.
    expect(fcm.map((c) => c.user).sort()).toEqual(['u1', 'u2']);
    expect(fcm[0]).toMatchObject({ title: 'How did your hearing go today?', body: 'Add the next date', data: { kind: 'hearing_update', record: 'h1', matter: 'm1', link: '/m/matters/m1/hearing-update?h=h1' } });
    // Later passes the same evening (and a new process) do not ask again: push_log holds it.
    resetHearingPushCache();
    expect(await sendHearingNotices(ist('2026-10-20', '19:30'))).toBe(0);
    expect(await sendHearingNotices(ist('2026-10-20', '23:00'))).toBe(0);
    expect(fcm).toHaveLength(2);
    expect(pb.data.push_log.map((r: any) => r.ref)).toEqual(['hearing_update:evening:2026-10-20', 'hearing_update:evening:2026-10-20']);
  });

  it('one push per advocate listing all of the day\'s hearings', async () => {
    seed({ deadlines: [hearing({}), hearing({ id: 'h2', matter: 'm2' }), hearing({ id: 'h3', matter: 'm3' })] });
    await sendHearingNotices(ist('2026-10-20', '18:45'));
    const u1 = fcm.filter((c) => c.user === 'u1');
    expect(u1).toHaveLength(1);
    // m3 is archived: not asked about.
    expect(u1[0]).toMatchObject({ title: '2 hearings today: add what happened', body: 'Add the outcomes and next dates', data: { record: 'hearings:2026-10-20', link: '/m/today?hearings=1' } });
    expect(u1[0].data.matter).toBeUndefined();
    expect(fcm.find((c) => c.user === 'u2')!.data.link).toBe('/m/matters/m1/hearing-update?h=h1');
  });

  it('only asks about hearings with nothing recorded, and names the matter only where the firm allows it', async () => {
    seed({ deadlines: [hearing({}), hearing({ id: 'h2', matter: 'm2', outcome: ['adjourned'] }), hearing({ id: 'h4', matter: 'm2', status: 'met' })] }, { push_show_matter: true });
    await sendHearingNotices(ist('2026-10-20', '18:30'));
    const u1 = fcm.find((c) => c.user === 'u1')!;
    expect(u1).toMatchObject({ title: 'How did WP-1234 go today?', data: { record: 'h1' } });
  });

  it('uses each advocate\'s own time zone', async () => {
    seed({ deadlines: [hearing({})], matters: [{ id: 'm1', firm: 'f1', name: 'X', number: 'X', team: ['u1', 'u4'], walled_users: [], status: 'active' }] });
    // 18:30 IST is 09:00 in New York: only u1.
    await sendHearingNotices(ist('2026-10-20', '18:30'));
    expect(fcm.map((c) => c.user)).toEqual(['u1']);
    // 18:30 in New York on the 20th is the 21st in India: u4's evening for the 20th's hearing.
    await sendHearingNotices(new Date('2026-10-20T18:30:00-04:00'));
    expect(fcm.map((c) => c.user)).toEqual(['u1', 'u4']);
  });
});

describe('morning reminder', () => {
  it('at 09:00 the next day, once, only if the hearing is still empty', async () => {
    seed({ deadlines: [hearing({}), hearing({ id: 'h2', matter: 'm2' })] });
    await sendHearingNotices(ist('2026-10-20', '18:30'));
    fcm = [];
    // u1 records h2 in the evening; h1 stays empty.
    Object.assign(pb.data.deadlines.find((d: any) => d.id === 'h2'), { status: 'met', outcome: ['adjourned'] });
    expect(await sendHearingNotices(ist('2026-10-21', '08:59'))).toBe(0);
    await sendHearingNotices(ist('2026-10-21', '09:00'));
    expect(fcm.find((c) => c.user === 'u1')).toMatchObject({ title: "Yesterday's hearing: add what happened", data: { record: 'h1', link: '/m/matters/m1/hearing-update?h=h1' } });
    fcm = [];
    resetHearingPushCache();
    expect(await sendHearingNotices(ist('2026-10-21', '10:00'))).toBe(0);
    // Quiet after the morning.
    expect(await sendHearingNotices(ist('2026-10-21', '12:30'))).toBe(0);
  });

  it('says nothing in the morning when everything was recorded', async () => {
    seed({ deadlines: [hearing({ status: 'met', outcome: ['reserved'] })] });
    expect(await sendHearingNotices(ist('2026-10-21', '09:05'))).toBe(0);
    expect(fcm).toHaveLength(0);
  });

  it('plans from pure data: the same hearing is never in both notices', () => {
    const matters = new Map([['m1', { id: 'm1', firm: 'f1', team: ['u1'], walled_users: [], status: 'active' }]]);
    const people = new Map([['u1', { id: 'u1', timezone: 'Asia/Kolkata' }]]);
    const firms = new Map([['f1', { id: 'f1', status: 'active' }]]);
    const plan = planHearingNotices(ist('2026-10-21', '09:30'), [hearing({}) as any, hearing({ id: 'h5', due: '2026-10-21 12:00:00.000Z' }) as any], matters, people, firms);
    expect(plan).toEqual([{ user: 'u1', firm: 'f1', detail: 'morning', ref: 'hearing_update:morning:2026-10-20', count: 1, record: 'h1', matter: 'm1' }]);
    expect(planHearingNotices(ist('2026-10-21', '09:30'), [hearing({}) as any], matters, people, new Map([['f1', { id: 'f1', status: 'suspended' }]]))).toEqual([]);
  });
});

describe('cause-list "Is this you?" push', () => {
  const item = (id: string, sug: any[], o: Record<string, unknown> = {}) => ({ id, firm: 'f1', date: '2026-10-21 00:00:00.000Z', suggest: sug, confirm_state: {}, ...o });

  it('once per evening for the new suggestions, counting entries', async () => {
    seed({ causelist_items: [
      item('i1', [{ user: 'u1', printed: 'KOTA RAMA RAO', score: 0.95 }]),
      item('i2', [{ user: 'u1', printed: 'KOTA RAMA RAO', score: 0.95 }, { user: 'u2', printed: 'P SITA', score: 0.7 }]),
      item('i3', [{ user: 'u2', printed: 'SITA P', score: 0.9 }], { confirm_state: { u2: 'not_me' } }),
    ] });
    expect(await sendConfirmNotices(ist('2026-10-20', '17:00'))).toBe(0);
    expect(await sendConfirmNotices(ist('2026-10-20', '19:00'))).toBe(2);
    expect(fcm.find((c) => c.user === 'u1')).toMatchObject({ title: '2 cause-list entries may be yours', data: { kind: 'causelist_confirm', link: '/m/causelist/confirm' } });
    expect(fcm.find((c) => c.user === 'u2')).toMatchObject({ title: 'A cause-list entry may be yours' });
    resetHearingPushCache();
    expect(await sendConfirmNotices(ist('2026-10-20', '21:00'))).toBe(0);
    expect(fcm).toHaveLength(2);
  });

  it('runs only with phone push configured, at most once a minute', async () => {
    seed({ deadlines: [hearing({})] });
    delete process.env.FCM_PROJECT_ID;
    expect(await dueHearingPushes(ist('2026-10-20', '18:31'))).toBe(0);
    process.env.FCM_PROJECT_ID = 'proj';
    expect(await dueHearingPushes(ist('2026-10-20', '18:31'))).toBe(2);
    seed({ deadlines: [hearing({ id: 'h9' })] });
    expect(await dueHearingPushes(ist('2026-10-20', '18:31'))).toBe(0);
  });
});

describe('new push kinds', () => {
  it('carry only kind, ids and the link', () => {
    expect(buildPayload('ack_needed', { matter: 'm1', record: 'a1' }, { showMatter: true, matterRef: 'Secret v. Matter' })).toEqual({
      title: 'Nyaya Setu needs your OK before it goes on', body: 'Open Nyaya Setu to check it and give your OK', data: { kind: 'ack_needed', record: 'a1', matter: 'm1', link: '/m/acks/a1' },
    });
    expect(buildPayload('closing_followup', { matter: 'm1', record: 'x' }, { showMatter: false }).data.link).toBe('/m/matters/m1?tab=closing');
    expect(buildPayload('causelist_confirm', { record: 'r' }, { showMatter: false, count: 3 })).toMatchObject({ title: '3 cause-list entries may be yours', data: { link: '/m/causelist/confirm' } });
    expect(buildPayload('hearing_update', { matter: 'm1', record: 'h1' }, { showMatter: false, matterRef: 'WP-1', detail: 'morning' }).title).toBe("Yesterday's hearing: add what happened");
    expect(buildPayload('hearing_update', { matter: 'm1', record: 'h1' }, { showMatter: true, matterRef: 'WP-1', detail: 'morning' }).title).toBe('WP-1 yesterday: add what happened');
    expect(buildPayload('hearing_update', { record: 'hearings:2026-10-21' }, { showMatter: true, matterRef: 'WP-1', count: 3, detail: 'morning' }).title).toBe('3 hearings yesterday: add what happened');
    for (const k of ['hearing_update', 'causelist_confirm', 'ack_needed', 'closing_followup'] as const) {
      expect(JSON.stringify(buildPayload(k, { matter: 'm', record: 'r' }, { showMatter: false, matterRef: 'Secret v. Matter' }))).not.toContain('Secret');
    }
  });
});
