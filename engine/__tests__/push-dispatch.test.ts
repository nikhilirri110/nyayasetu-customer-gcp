// The phone dispatcher tells the right people, once, and only about live matters;
// a deadline reminder email is followed by the same notice on the phone.
import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';

let pb: any;
vi.mock('../src/pb.js', () => ({ db: async () => pb }));
vi.mock('../src/workflow/flags.js', async () => {
  const real = await vi.importActual<typeof import('../src/workflow/flags.js')>('../src/workflow/flags.js');
  return { ...real, firmRecord: async (id: string) => pb.data.firms?.find((f: any) => f.id === id) ?? null, flagOn: () => true };
});
vi.mock('../src/workflow/notify.js', () => ({ appUrl: () => 'https://app.test', htmlFrom: () => '', sendMail: vi.fn(async () => 'sent') }));
// answerMessage, up to the point where it writes Nyaya Setu's reply: the budget check then fails it.
vi.mock('../src/matter.js', async () => ({ ...(await vi.importActual<any>('../src/matter.js')), loadMatter: async (id: string) => pb.data.matters.find((m: any) => m.id === id) }));
vi.mock('../src/budget.js', () => ({ BudgetError: class BudgetError extends Error {}, assertBudget: async () => { throw new Error('model unavailable'); } }));
vi.mock('../src/audit.js', () => ({ audit: async () => ({}) }));

import { dispatchPush, resetPushDispatchCache } from '../src/workflow/push-dispatch.js';
import { sendReminders } from '../src/workflow/reminders.js';
import { answerMessage } from '../src/chat.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = JSON.stringify({ client_email: 'push@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() });

const now = new Date('2026-10-15T09:00:00.000Z');
const matter = (o: Record<string, unknown> = {}) => ({ id: 'm1', name: 'Rao v. State', number: 'RAO-24', firm: 'f1', status: 'active', team: ['u1', 'u2', 'u3'], walled_users: ['u3'], ...o });
const users: (Record<string, any> & { id: string })[] = [
  { id: 'u1', role: 'partner', name: 'Asha', email: 'asha@firm.com', timezone: 'Asia/Kolkata' },
  { id: 'u2', role: 'associate', name: 'Ravi', email: 'ravi@firm.com', timezone: 'Asia/Kolkata' },
  { id: 'u3', role: 'partner', name: 'Meera', email: 'meera@firm.com', timezone: 'Asia/Kolkata' },
  { id: 'u4', role: 'partner', name: 'Outsider', email: 'o@firm.com', timezone: 'Asia/Kolkata' },
];
const phones = users.map((u) => ({ id: `d-${u.id}`, user: u.id, token: `tok-${u.id}`, push_enabled: true, prefs: null }));

let fcm: { user: string; body: any }[] = [];
const reached = () => [...new Set(fcm.map((c) => c.user))].sort();

function seed(extra: Record<string, any[]> = {}, firm: Record<string, unknown> = {}) {
  pb = fakePb({ firms: [{ id: 'f1', status: 'active', ...firm }], users, devices: phones, push_log: [], matters: [matter()], ...extra });
}

beforeEach(() => {
  resetPushDispatchCache();
  fcm = [];
  process.env.FCM_PROJECT_ID = 'proj';
  process.env.FCM_SERVICE_ACCOUNT_JSON = SA;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'ya29.test' }), { status: 200 });
    const body = JSON.parse(init.body);
    fcm.push({ user: String(body.message.token).replace('tok-', ''), body: body.message });
    return new Response(JSON.stringify({ name: 'ok' }), { status: 200 });
  }));
  seed();
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.FCM_PROJECT_ID; delete process.env.FCM_SERVICE_ACCOUNT_JSON; });

const approval = (o: Record<string, unknown> = {}) => ({ id: 'a1', matter: 'm1', status: 'pending', required_role: 'any', ...o });

describe('approvals', () => {
  it('approval_partner_only_targets_partners', async () => {
    seed({ approvals: [approval({ required_role: 'partner' })] });
    expect(await dispatchPush(now)).toBe(1);
    // u2 is an associate, u3 is a partner but walled off, u4 is not on the team.
    expect(reached()).toEqual(['u1']);
    expect(fcm[0].body.data).toMatchObject({ kind: 'approval', record: 'a1', matter: 'm1' });
  });

  it('approval_any_targets_team_minus_walled', async () => {
    seed({ approvals: [approval()] });
    expect(await dispatchPush(now)).toBe(2);
    expect(reached()).toEqual(['u1', 'u2']);
  });

  it('ignores approvals that are already decided', async () => {
    seed({ approvals: [approval({ status: 'approved' })] });
    expect(await dispatchPush(now)).toBe(0);
  });
});

describe('Nyaya Setu replies', () => {
  // The shape answerMessage (chat.ts) writes: the reply carries the asker as `user`.
  const reply = (o: Record<string, unknown> = {}) => ({ id: 'ms1', matter: 'm1', role: 'lisa', content: 'Closing is set for November [P1].', status: 'complete', user: 'u2', ...o });

  it('a reply written by answerMessage reaches the person who asked', async () => {
    seed({ messages: [{ id: 'q1', matter: 'm1', role: 'user', content: 'When is closing?', status: 'pending', user: 'u2', attachments: [] }] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await answerMessage(pb.data.messages[0]);
    const written = pb.data.messages.find((m: any) => m.id === out.reply);
    expect(written).toMatchObject({ role: 'lisa', status: 'failed', user: 'u2', matter: 'm1' });
    expect(await dispatchPush(now)).toBe(1);
    expect(reached()).toEqual(['u2']);
    expect(fcm[0].body.notification.title).toBe('Nyaya Setu could not finish');
  });

  it('lisa_reply_targets_asker_only', async () => {
    seed({ messages: [reply()] });
    expect(await dispatchPush(now)).toBe(1);
    expect(reached()).toEqual(['u2']);
    expect(fcm[0].body.notification.title).toBe('Nyaya Setu has answered');
  });

  it('says so when it could not finish, and skips a reply with no asker or a still-running one', async () => {
    seed({ messages: [reply({ status: 'failed' }), reply({ id: 'ms2', user: '' }), reply({ id: 'ms3', status: 'running' }), reply({ id: 'ms4', role: 'user' })] });
    expect(await dispatchPush(now)).toBe(1);
    expect(fcm.map((c) => c.body.notification.title)).toEqual(['Nyaya Setu could not finish']);
  });

  it('does not tell an asker who has since been walled off the matter', async () => {
    seed({ messages: [reply({ user: 'u3' })] });
    expect(await dispatchPush(now)).toBe(0);
  });
});

describe('plan steps, leads and web tasks', () => {
  it('plan_step_waiting_judgment_targets_team', async () => {
    seed({ plan_steps: [{ id: 's1', matter: 'm1', status: 'waiting_judgment' }, { id: 's2', matter: 'm1', status: 'running' }] });
    expect(await dispatchPush(now)).toBe(2);
    expect(reached()).toEqual(['u1', 'u2']);
    expect(fcm.every((c) => c.body.data.record === 's1')).toBe(true);
    expect(fcm[0].body.notification.title).toBe('A step is waiting on your judgment');
  });

  it('says a blocked step is blocked', async () => {
    seed({ plan_steps: [{ id: 's1', matter: 'm1', status: 'blocked' }] });
    expect(await dispatchPush(now)).toBe(2);
    expect(fcm.map((c) => c.body.notification.title)).toEqual(['A step is blocked', 'A step is blocked']);
  });

  it('tells the owner of a new lead, and no one else', async () => {
    seed({ inbox_items: [{ id: 'i1', firm: 'f1', user: 'u4', queue: 'leads', status: 'new' }, { id: 'i2', firm: 'f1', user: 'u1', queue: 'matters', status: 'new' }] });
    expect(await dispatchPush(now)).toBe(1);
    expect(reached()).toEqual(['u4']);
    expect(fcm[0].body.data).toMatchObject({ kind: 'lead', record: 'i1' });
    expect(fcm[0].body.data.matter).toBeUndefined();
  });

  it('tells the owner when Nyaya Setu waits on a web task, with or without a matter', async () => {
    seed({ browser_tasks: [{ id: 'b1', firm: 'f1', user: 'u2', matter: '', status: 'waiting', updated: '2026-10-15 08:55:00.000Z' }, { id: 'b2', firm: 'f1', user: 'u1', matter: 'm1', status: 'waiting', updated: '2026-10-15 08:56:00.000Z' }, { id: 'b3', firm: 'f1', user: 'u1', status: 'running' }] });
    expect(await dispatchPush(now)).toBe(2);
    expect(reached()).toEqual(['u1', 'u2']);
  });

  it('tells the lawyer who recorded a conversation that Nyaya Setu has finished listening, once', async () => {
    seed({ conversations: [
      { id: 'cv1', firm: 'f1', started_by: 'u2', mode: 'listening', status: 'ready', matter: '' },
      { id: 'cv2', firm: 'f1', started_by: 'u3', mode: 'listening', status: 'ready', matter: 'm1' }, // walled off m1
      { id: 'cv3', firm: 'f1', started_by: 'u1', mode: 'listening', status: 'processing', matter: '' },
      { id: 'cv4', firm: 'f1', user: 'u1', channel: 'phone', mode: '', status: '' }, // a call-memory record
    ] });
    expect(await dispatchPush(now)).toBe(1);
    expect(reached()).toEqual(['u2']);
    expect(fcm[0].body.notification.title).toBe('Nyaya Setu has finished listening');
    expect(fcm[0].body.data).toMatchObject({ kind: 'conversation_ready', record: 'cv1', link: '/m/conversations/cv1' });
    resetPushDispatchCache();
    expect(await dispatchPush(now)).toBe(0);
  });
});

describe('client calls', () => {
  const call = (o: Record<string, unknown> = {}) => ({ id: 'c1', firm: 'f1', matter: 'm1', requested_by: 'u2', status: 'completed', summary: 'Lakshmi answered 1 of 2.', scheduled_for: '2026-10-15 04:00:00.000Z', ...o });

  it('tells the advocate who asked, and only them, that Nyaya Setu spoke to the client', async () => {
    seed({ client_calls: [call(), call({ id: 'c2', status: 'calling' }), call({ id: 'c3', status: 'queued' })] });
    expect(await dispatchPush(now)).toBe(1);
    expect(reached()).toEqual(['u2']);
    expect(fcm[0].body.notification.title).toBe('Nyaya Setu spoke to your client');
    expect(fcm[0].body.data).toMatchObject({ kind: 'client_call', record: 'c1', matter: 'm1', link: '/m/matters/m1?tab=overview' });
    expect(JSON.stringify(fcm[0].body)).not.toContain('Lakshmi');
  });

  it('says when Nyaya Setu could not reach the client, and says nothing about a call the advocate cancelled', async () => {
    seed({ client_calls: [call({ status: 'no_answer' }), call({ id: 'c2', status: 'failed', summary: 'Cancelled by Ravi.' }), call({ id: 'c3', status: 'failed', requested_by: 'u1', summary: 'The carrier did not place the call.' }), call({ id: 'c4', status: 'cancelled', summary: 'Cancelled by Ravi.' })] });
    expect(await dispatchPush(now)).toBe(2);
    expect(fcm.map((c) => c.body.notification.title)).toEqual(['Nyaya Setu could not reach your client', 'Nyaya Setu could not reach your client']);
    expect(reached()).toEqual(['u1', 'u2']);
  });

  it('tells no one walled off the matter since', async () => {
    seed({ client_calls: [call({ requested_by: 'u3' })] });
    expect(await dispatchPush(now)).toBe(0);
  });
});

describe('what is never sent', () => {
  it.each(['archived', 'deleted'])('archived_matter_sends_nothing (%s)', async (status) => {
    seed({ matters: [matter({ status })], approvals: [approval()], plan_steps: [{ id: 's1', matter: 'm1', status: 'blocked' }], messages: [{ id: 'ms1', matter: 'm1', role: 'lisa', status: 'complete', user: 'u2' }], browser_tasks: [{ id: 'b1', firm: 'f1', user: 'u2', matter: 'm1', status: 'waiting' }] });
    expect(await dispatchPush(now)).toBe(0);
    expect(fcm).toHaveLength(0);
  });

  it('sends nothing for a suspended firm', async () => {
    seed({ approvals: [approval()], inbox_items: [{ id: 'i1', firm: 'f1', user: 'u4', queue: 'leads', status: 'new' }] }, { status: 'suspended' });
    expect(await dispatchPush(now)).toBe(0);
  });

  it('second_pass_sends_nothing', async () => {
    seed({ approvals: [approval()] });
    expect(await dispatchPush(now)).toBe(2);
    expect(fcm).toHaveLength(2);
    resetPushDispatchCache(); // a fresh process: only push_log remembers
    expect(await dispatchPush(new Date(now.getTime() + 15_000))).toBe(0);
    expect(fcm).toHaveLength(2);
    expect(pb.data.push_log).toHaveLength(2);
  });

  it('walled_web_task_owner_gets_nothing', async () => {
    seed({ browser_tasks: [{ id: 'b1', firm: 'f1', user: 'u3', matter: 'm1', status: 'waiting' }, { id: 'b2', firm: 'f1', user: 'u4', matter: 'm1', status: 'waiting' }] });
    // u3 is walled off the matter; u4 is not on its team.
    expect(await dispatchPush(now)).toBe(0);
    expect(fcm).toHaveLength(0);
  });

  it('respects a phone that muted the matter', async () => {
    seed({ approvals: [approval()], devices: phones.map((p) => (p.user === 'u1' ? { ...p, prefs: { muted_matters: ['m1'] } } : p)) });
    await dispatchPush(now);
    expect(reached()).toEqual(['u2']);
  });

  it('tells no one whose account was deactivated', async () => {
    seed({ approvals: [approval()], users: users.map((u) => (u.id === 'u2' ? { ...u, disabled: true } : u)) });
    expect(await dispatchPush(now)).toBe(1);
    expect(reached()).toEqual(['u1']);
  });

  it('does nothing when push is not set up', async () => {
    delete process.env.FCM_PROJECT_ID;
    seed({ approvals: [approval()] });
    expect(await dispatchPush(now)).toBe(0);
    expect(fcm).toHaveLength(0);
  });
});

describe('repeat passes in one process', () => {
  const readsOf = () => {
    const counts = { push_log: 0, devices: 0 };
    const orig = pb.collection;
    pb.collection = (n: string) => { if (n === 'push_log' || n === 'devices') counts[n]++; return orig(n); };
    return counts;
  };

  it('reads nothing from push_log or devices for rows already delivered', async () => {
    seed({ approvals: [approval()] });
    expect(await dispatchPush(now)).toBe(2);
    const reads = readsOf();
    expect(await dispatchPush(new Date(now.getTime() + 15_000))).toBe(0);
    expect(reads).toEqual({ push_log: 0, devices: 0 });
  });

  it('looks again soon at a notice that did not reach everyone (a colleague with no phone yet)', async () => {
    seed({ approvals: [approval()], devices: phones.filter((p) => p.user === 'u1') });
    expect(await dispatchPush(now)).toBe(1);
    const reads = readsOf();
    await dispatchPush(now);
    expect(reads.push_log).toBe(0);              // asked again at most once a minute

    // A minute later u2 has signed in on a phone: they are told, u1 is not told twice.
    pb.data.devices.push(phones.find((p) => p.user === 'u2'));
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + 61_000);
      expect(await dispatchPush(now)).toBe(1);
      expect(reads.push_log).toBeGreaterThan(0);
    } finally { vi.useRealTimers(); }
    expect(reached()).toEqual(['u1', 'u2']);
    expect(fcm).toHaveLength(2);
  });
});

describe('push_log upkeep', () => {
  const day = 24 * 3600_000;
  const at = (ms: number) => new Date(ms).toISOString().replace('T', ' ');
  const logRow = (id: string, ageDays: number) => ({ id, user: 'u1', kind: 'approval', ref: id, sent: at(Date.now() - ageDays * day) });

  it('drops rows older than 30 days, at most once an hour', async () => {
    seed({ push_log: [logRow('old1', 31), logRow('old2', 45), logRow('new1', 29), logRow('new2', 1)] });
    await dispatchPush(now);
    expect(pb.data.push_log.map((r: any) => r.id).sort()).toEqual(['new1', 'new2']);

    pb.data.push_log.push(logRow('old3', 40));
    await dispatchPush(now);
    expect(pb.data.push_log.map((r: any) => r.id)).toContain('old3');   // within the hour: not looked at again

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + 61 * 60_000);
      await dispatchPush(now);
    } finally { vi.useRealTimers(); }
    expect(pb.data.push_log.map((r: any) => r.id)).not.toContain('old3');
  });
});

describe('notice text', () => {
  it('names no matter unless the firm allows it, then only its short reference', async () => {
    seed({ approvals: [approval()] });
    await dispatchPush(now);
    expect(fcm[0].body.notification.body).toBe('Open Nyaya Setu to see it');

    fcm = [];
    resetPushDispatchCache();
    seed({ approvals: [approval()] }, { push_show_matter: true });
    await dispatchPush(now);
    expect(fcm[0].body.notification.body).toBe('RAO-24');
    expect(JSON.stringify(fcm[0].body)).not.toContain('Rao v. State');
  });

  it('falls back to the matter name cut to 40 characters when there is no number', async () => {
    const name = 'A very long matter name that goes on and on and on';
    seed({ matters: [matter({ number: '', name })], approvals: [approval()] }, { push_show_matter: true });
    await dispatchPush(now);
    expect(fcm[0].body.notification.body).toBe(name.slice(0, 40));
  });
});

describe('deadline reminders', () => {
  it('a slow phone notice does not hold up the reminder pass', async () => {
    seed({
      schedules: [{ id: 's1', kind: 'deadline_reminders', enabled: true, user: 'u1', firm: 'f1' }],
      deadlines: [{ id: 'd1', title: 'Final hearing', kind: 'hearing', status: 'open', due: '2026-10-16 05:30:00.000Z', reminders_sent: [], expand: { matter: matter() } }],
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const real = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (url: string, init: any) => { await gate; return real(url, init); });
    expect(await sendReminders(now)).toBe(1);
    expect(fcm).toHaveLength(0);
    release();
    await vi.waitFor(() => expect(reached()).toEqual(['u1']));
  });

  it('reminder_email_also_pushes', async () => {
    seed({
      schedules: [{ id: 's1', kind: 'deadline_reminders', enabled: true, user: 'u1', firm: 'f1' }, { id: 's2', kind: 'deadline_reminders', enabled: true, user: 'u2', firm: 'f1' }],
      deadlines: [{ id: 'd1', title: 'Final hearing', kind: 'hearing', status: 'open', due: '2026-10-16 05:30:00.000Z', reminders_sent: [], expand: { matter: matter() } }],
    });
    expect(await sendReminders(now)).toBe(2);
    // The phone notice is sent beside the email, off the reminder pass's own path.
    await vi.waitFor(() => expect(reached()).toEqual(['u1', 'u2']));
    await vi.waitFor(() => expect(pb.data.push_log).toHaveLength(2));
    expect(fcm[0].body.notification.title).toBe('A hearing or filing is due tomorrow');
    expect(fcm[0].body.data).toMatchObject({ kind: 'deadline', record: 'd1', matter: 'm1' });
    expect(pb.data.push_log.map((r: any) => r.ref)).toEqual(['d1:t1', 'd1:t1']);
  });
});
