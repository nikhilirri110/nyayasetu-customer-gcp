// Lawyer workflow, app side: connector state and scopes, token encryption
// (and that the engine reads what the app seals), calendar clashes, the ICS
// feed, the closure checklist and brief times.
import { describe, expect, it, beforeAll } from 'vitest';
import { open, seal, encKey } from '@/lib/os/secret-box';
import { open as engineOpen, seal as engineSeal } from '@/engine/src/workflow/secret-box';
import { authorizeUrl, pkceVerifier, redirectUri, scopesFor, signState, siteBase, verifyState } from '@/lib/os/connectors/oauth';
import { findClashes, type CalItem } from '@/lib/os/calendar';
import { fold, toIcs } from '@/lib/os/ics';
import { closureChecks, readyToClose } from '@/lib/os/closure';
import { nextRunAt, zonedInstant } from '@/lib/os/schedule-time';
import { nextRun as engineNextRun } from '@/engine/src/workflow/time';
import { workflowOn, decisionModelsOn } from '@/lib/os/workflow';

beforeAll(() => {
  process.env.CONNECTOR_STATE_SECRET = 'test-state-secret-0123456789abcdef';
  process.env.CONNECTOR_ENC_KEY = Buffer.alloc(32, 3).toString('base64');
  process.env.GOOGLE_CONNECTOR_CLIENT_ID = 'cid.apps.googleusercontent.com';
});

describe('secret box', () => {
  it('reads keys as base64, hex or a long passphrase, and refuses short ones', () => {
    expect(encKey(Buffer.alloc(32, 1).toString('base64')).length).toBe(32);
    expect(encKey('ab'.repeat(32)).length).toBe(32);
    expect(encKey('a long passphrase that is at least 32 chars').length).toBe(32);
    expect(() => encKey('short')).toThrow();
    expect(() => encKey('')).toThrow();
  });
  it('the engine opens what the app seals, and the reverse', () => {
    const k = encKey();
    const a = seal({ refresh_token: 'r1' }, 'connector:u1:google', k);
    expect(engineOpen(a, 'connector:u1:google', k)).toEqual({ refresh_token: 'r1' });
    const b = engineSeal({ access_token: 'a2' }, 'connector:u1:microsoft', k);
    expect(open(b, 'connector:u1:microsoft', k)).toEqual({ access_token: 'a2' });
    expect(() => open(b, 'connector:u2:microsoft', k)).toThrow();
  });
});

describe('connector OAuth', () => {
  it('asks for read and drafts only, never send or modify', () => {
    const g = scopesFor('google', ['mail', 'calendar']).join(' ');
    expect(g).toContain('gmail.readonly');
    expect(g).toContain('gmail.compose');
    expect(g).toContain('calendar.readonly');
    expect(g).not.toMatch(/gmail\.modify|gmail\.send|auth\/calendar(\s|$)|drive/);
    const m = scopesFor('microsoft', ['mail', 'calendar']);
    expect(m).toContain('Mail.ReadWrite');
    expect(m).toContain('Calendars.Read');
    expect(m).toContain('offline_access');
    expect(m).not.toContain('Mail.Send');
    expect(scopesFor('microsoft', ['calendar_write'])).toContain('Calendars.ReadWrite');
    expect(scopesFor('google', ['calendar_write'])).toContain('https://www.googleapis.com/auth/calendar.events');
    // Drive: only files the lawyer picks, never full Drive access.
    expect(scopesFor('google', ['drive'])).toContain('https://www.googleapis.com/auth/drive.file');
    expect(scopesFor('google', ['drive']).join(' ')).not.toMatch(/auth\/drive(\.readonly)?(\s|$)/);
  });
  it('signs state that cannot be altered and expires', () => {
    const s = signState({ uid: 'u1', firm: 'f1', vendor: 'google', features: ['mail'], base: 'https://demo.councilgpt.com', backfill: 3 });
    expect(verifyState(s)).toMatchObject({ uid: 'u1', firm: 'f1', vendor: 'google', features: ['mail'], base: 'https://demo.councilgpt.com', backfill: 3 });
    const [body, sig] = s.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), uid: 'attacker' })).toString('base64url');
    expect(verifyState(`${forged}.${sig}`)).toBeNull();
    expect(verifyState(s, Date.now() + 11 * 60_000)).toBeNull();
    expect(verifyState('garbage')).toBeNull();
  });
  it('builds the consent URL with PKCE and the registered callback path', () => {
    const url = new URL(authorizeUrl({ uid: 'u1', firm: 'f1', vendor: 'google', features: ['calendar'], base: 'http://localhost:3000', backfill: 0 }, 'a@b.com'));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/connectors/google/callback');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('login_hint')).toBe('a@b.com');
    const claims = verifyState(url.searchParams.get('state')!)!;
    expect(pkceVerifier(claims.nonce)).toHaveLength(43);
    expect(redirectUri('https://x.y', 'microsoft')).toBe('https://x.y/api/connectors/microsoft/callback');
  });
  it('takes the site address from the proxy headers', () => {
    expect(siteBase(new Request('http://localhost:3000/x', { headers: { 'x-forwarded-host': 'demo.councilgpt.com', 'x-forwarded-proto': 'https' } }))).toBe('https://demo.councilgpt.com');
    expect(siteBase(new Request('http://localhost:3000/x'))).toBe('http://localhost:3000');
  });
});

const item = (o: Partial<CalItem>): CalItem => ({ id: Math.random().toString(36).slice(2), kind: 'event', title: 'x', start: '2026-10-14T05:00:00.000Z', allDay: false, ...o });

describe('calendar clashes', () => {
  it('flags a hearing that overlaps a meeting', () => {
    const h = item({ id: 'h', kind: 'hearing', title: 'Hearing', start: '2026-10-14T05:00:00.000Z', court: 'Delhi HC' });
    const e = item({ id: 'e', title: 'Client call', start: '2026-10-14T06:00:00.000Z', end: '2026-10-14T06:30:00.000Z' });
    expect(findClashes([h, e])).toEqual([{ a: 'h', b: 'e', reason: 'Hearing overlaps "Client call"' }]);
  });
  it('flags two hearings in different courts the same morning', () => {
    const a = item({ id: 'a', kind: 'hearing', start: '2026-10-14T04:00:00.000Z', court: 'Delhi HC' });
    const b = item({ id: 'b', kind: 'hearing', start: '2026-10-14T06:30:00.000Z', court: 'Saket District Court' });
    const r = findClashes([a, b], 'Asia/Kolkata');
    expect(r.map((c) => c.reason)).toContain('Two hearings in different courts the same half day');
  });
  it('flags a hearing on a weekend, and ignores other people in the firm view', () => {
    expect(findClashes([item({ id: 's', kind: 'filing', allDay: true, start: '2026-10-17T00:00:00.000Z' })])[0].reason).toBe('Filing deadline falls on a Saturday');
    const h = item({ id: 'h', kind: 'hearing', person: 'u1', start: '2026-10-14T05:00:00.000Z' });
    const busy = item({ id: 'b', kind: 'busy', person: 'u2', start: '2026-10-14T05:00:00.000Z' });
    expect(findClashes([h, busy])).toEqual([]);
  });
});

describe('ICS feed', () => {
  const items: CalItem[] = [
    item({ id: 'd:abc', kind: 'hearing', title: 'Final arguments', matterName: 'Sharma v. Kapoor', court: 'Delhi High Court, Court 7', href: '/matters/m1' }),
    item({ id: 'd:def', kind: 'filing', title: 'Rejoinder', allDay: true, start: '2026-10-20T00:00:00.000Z', unconfirmed: true }),
    item({ id: 'e:1', kind: 'event', title: 'Dentist' }),
  ];
  it('lists Nyaya Setu dates, not the lawyer’s own events', () => {
    const ics = toIcs(items, { name: 'Nyaya Setu', host: 'demo.councilgpt.com', now: new Date('2026-10-13T00:00:00Z') });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:Hearing: Final arguments (Sharma v. Kapoor)');
    expect(ics).toContain('LOCATION:Delhi High Court\\, Court 7');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261020');
    expect(ics).toContain('[unconfirmed]');
    expect(ics).not.toContain('Dentist');
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });
  it('hides names and courts when asked', () => {
    const ics = toIcs(items, { name: 'Nyaya Setu', host: 'x', redact: true });
    expect(ics).not.toMatch(/Sharma|Kapoor|Delhi|Final arguments/);
    expect(ics).toContain('SUMMARY:Hearing (Nyaya Setu)');
  });
  it('folds long lines', () => {
    expect(fold('X'.repeat(80)).split('\r\n')).toEqual(['X'.repeat(75), ' ' + 'X'.repeat(5)]);
  });
});

describe('closure checklist', () => {
  const clean = { openDeadlines: 0, openTasks: 0, pendingApprovals: 0, pendingProposals: 0, runningPlans: 0 };
  it('needs every automatic and manual check', () => {
    const none = closureChecks(clean, { status: 'checklist', checks: {} });
    expect(readyToClose(none)).toBe(false);
    const all = closureChecks(clean, { status: 'checklist', checks: { client_documents: true, billing: true, closing_letter: true, undertakings: true } });
    expect(readyToClose(all)).toBe(true);
  });
  it('open items block closing unless waived', () => {
    const c = closureChecks({ ...clean, openDeadlines: 2 }, { status: 'checklist', checks: { client_documents: true, billing: true, closing_letter: true, undertakings: true } });
    expect(c.find((x) => x.key === 'deadlines')).toMatchObject({ ok: false, detail: '2 dates are still open: mark each met, missed or waived' });
    expect(readyToClose(c)).toBe(false);
    expect(readyToClose(c, true)).toBe(true);
  });
});

describe('brief times', () => {
  it('app and engine agree on the next brief', () => {
    const after = new Date('2026-10-16T15:00:00Z');
    for (const [at, tz, days] of [['07:30', 'Asia/Kolkata', [1, 2, 3, 4, 5]], ['19:00', 'America/New_York', null], ['06:05', 'Europe/London', [0]]] as const) {
      expect(nextRunAt(at, tz, days as any, after).toISOString()).toBe(engineNextRun(at, tz, days as any, after).toISOString());
    }
    expect(zonedInstant(2026, 10, 14, 7, 30, 'Asia/Kolkata').toISOString()).toBe('2026-10-14T02:00:00.000Z');
  });
});

describe('firm switches', () => {
  it('workflow features are off unless turned on; decision models on unless turned off', () => {
    expect(workflowOn({ settings: {} }, 'email_triage')).toBe(false);
    expect(workflowOn({ settings: { model_policy: { email_triage: true } } }, 'email_triage')).toBe(true);
    expect(workflowOn(null, 'calendar')).toBe(false);
    expect(decisionModelsOn({ settings: {} })).toBe(true);
    expect(decisionModelsOn({ settings: { model_policy: { decision_checks: false } } })).toBe(false);
  });
});

import { readFileSync } from 'node:fs';
import { VOICE_TOOLS, SERVER_TOOLS } from '@/lib/os/voice-tools';
import { PHONE_TOOLS } from '@/lib/os/phone-tools';

describe('voice and phone reach email and the calendar', () => {
  const WF = ['my_email', 'my_calendar', 'next_hearing', 'my_tasks', 'get_brief', 'add_hearing_note'];
  it('declares the workflow tools on voice and phone, answered by the server', () => {
    for (const n of WF) {
      expect(VOICE_TOOLS.map((t) => t.name)).toContain(n);
      expect(PHONE_TOOLS.map((t) => t.name)).toContain(n);
      expect(SERVER_TOOLS).toContain(n);
    }
  });
  it('the voice pet routes every workflow tool to the server and opens the page it is given', () => {
    const pet = readFileSync('components/os/voice/lisa-pet.tsx', 'utf8');
    for (const n of WF) expect(pet).toContain(`case '${n}':`);
    expect(pet).toMatch(/r\.open && r\.open\.startsWith\('\/'\)\) router\.push\(r\.open\)/);
  });
  it('not connected: voice opens Settings, Mail and calendar; the phone line emails the link', () => {
    const src = readFileSync('lib/os/workflow-voice.ts', 'utf8');
    expect(src).toContain("CONNECT_PATH = '/settings?connect=1#mail'");
    expect(src).toMatch(/surface === 'voice'[\s\S]{0,400}open: CONNECT_PATH/);
    expect(src).toMatch(/sendEmail\(/);
  });
});
