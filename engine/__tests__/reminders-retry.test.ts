// A deadline reminder that fails to send is tried again on the next pass, and
// people who already received it are not emailed twice.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';

let pb: any;
let outcome: Record<string, string> = {};
const sent: string[] = [];
vi.mock('../src/pb.js', () => ({ db: async () => pb }));
vi.mock('../src/workflow/flags.js', () => ({ firmRecord: async () => ({}), firmLive: () => true, flagOn: () => true }));
vi.mock('../src/workflow/notify.js', () => ({
  appUrl: () => 'https://app.test',
  htmlFrom: () => '',
  sendMail: vi.fn(async (to: any) => { const r = outcome[to.address] || 'sent'; if (r === 'sent') sent.push(to.address); return r; }),
}));

import { sendReminders, whenText } from '../src/workflow/reminders.js';

const now = new Date('2026-10-15T09:00:00.000Z');
const matter = { id: 'm1', name: 'Rao v. State', firm: 'f1', team: ['u1', 'u2'], walled_users: [], status: 'active' };

beforeEach(() => {
  sent.length = 0;
  outcome = {};
  pb = fakePb({
    schedules: [{ id: 's1', kind: 'deadline_reminders', enabled: true, user: 'u1', firm: 'f1' }, { id: 's2', kind: 'deadline_reminders', enabled: true, user: 'u2', firm: 'f1' }],
    deadlines: [{ id: 'd1', title: 'Final hearing', kind: 'hearing', status: 'open', due: '2026-10-16 05:30:00.000Z', reminders_sent: [], expand: { matter } }],
    users: [{ id: 'u1', name: 'Asha', email: 'asha@firm.com', timezone: 'Asia/Kolkata' }, { id: 'u2', name: 'Ravi', email: 'ravi@firm.com', timezone: 'Asia/Kolkata' }],
  });
});

describe('deadline reminder delivery', () => {
  it('retries only the person whose email failed', async () => {
    outcome = { 'ravi@firm.com': 'failed' };
    expect(await sendReminders(now)).toBe(1);
    expect(pb.data.deadlines[0].reminders_sent).toEqual(['t1:u1']);

    outcome = {};
    sent.length = 0;
    expect(await sendReminders(now)).toBe(1);
    expect(sent).toEqual(['ravi@firm.com']);
    expect(pb.data.deadlines[0].reminders_sent).toEqual(['t1']);

    // Done: nothing more is sent.
    expect(await sendReminders(now)).toBe(0);
  });

  it('marks the reminder done when every send succeeds', async () => {
    expect(await sendReminders(now)).toBe(2);
    expect(pb.data.deadlines[0].reminders_sent).toEqual(['t1']);
  });
});

describe('reminder date text', () => {
  it('prints an all-day deadline as a date only, on its own day in any zone', () => {
    const due = new Date('2026-10-16T12:00:00.000Z');
    expect(whenText(due, true, 'Pacific/Kiritimati')).toBe('Friday, October 16');
    expect(whenText(due, true, 'America/Los_Angeles')).toBe('Friday, October 16');
    expect(whenText(due, true, 'Asia/Kolkata')).not.toMatch(/\d:\d\d/);
  });
  it('keeps the clock time for a timed hearing', () => {
    expect(whenText(new Date('2026-10-16T05:30:00.000Z'), false, 'Asia/Kolkata')).toBe('Friday, October 16 at 11:00 AM');
  });
});
