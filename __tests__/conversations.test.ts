import { describe, expect, it } from 'vitest';
import { cleanAsks, cleanTurns, renderMemory } from '@/lib/os/conversations';
import { phoneInstruction } from '@/lib/os/phone-tools';
import { voiceInstruction } from '@/lib/os/voice-tools';

const NOW = Date.parse('2026-10-13T12:00:00Z');

describe('conversation memory', () => {
  it('keeps only well formed turns and asks, clipped', () => {
    expect(cleanTurns([{ role: 'user', text: ' hi ' }, { role: 'system', text: 'x' }, { role: 'model', text: '' }, null])).toEqual([{ role: 'user', text: 'hi' }]);
    const asks = cleanAsks([{ question: 'Where is the ticket?', status: 'weird' }, { question: '' }]);
    expect(asks).toEqual([{ question: 'Where is the ticket?', matter: undefined, status: 'pending', answer: undefined, at: undefined }]);
  });

  it('tells Nyaya Setu what was asked, what it said and what is still open, newest last', () => {
    const text = renderMemory(['Always copy the supervising partner.'], [
      { channel: 'phone', created: '2026-10-12 20:00:00.000Z', asks: [{ question: 'Update on the traffic ticket', status: 'pending' }], turns: [{ role: 'user', text: 'hello?' }] },
      { channel: 'voice', created: '2026-10-13 11:30:00.000Z', asks: [{ question: 'Hearing date?', status: 'delivered', answer: '3 November.' }] },
    ], 4000, NOW);
    expect(text).toContain('Firm standards:\n- Always copy the supervising partner.');
    expect(text).toMatch(/Phone call, 16 hours ago:\n- Asked Nyaya Setu: "Update on the traffic ticket": NOT ANSWERED YET/);
    expect(text).toContain('Nyaya Setu said: 3 November.');
    expect(text.indexOf('Phone call')).toBeLessThan(text.indexOf('Voice panel'));
  });

  it('drops the oldest conversations first to fit', () => {
    const long = 'x'.repeat(900);
    const convs = [0, 1, 2].map((i) => ({ channel: 'phone', created: `2026-10-1${i} 10:00:00.000Z`, asks: [{ question: `q${i}`, status: 'delivered' as const, answer: long }] }));
    const text = renderMemory([], convs, 1200, NOW);
    expect(text.length).toBeLessThanOrEqual(1200);
    expect(text).toContain('q2');
    expect(text).not.toContain('q0');
  });

  it('reaches the phone and voice prompts only when there is something to remember', () => {
    const base = { name: 'Maya', role: 'partner', firm: 'Hale', today: '2026-10-13', country: 'US' as const };
    expect(phoneInstruction({ ...base, trusted: true })).not.toMatch(/What you remember/);
    expect(phoneInstruction({ ...base, trusted: true, memory: 'Asked about the ticket' })).toMatch(/What you remember[\s\S]*Asked about the ticket/);
    expect(voiceInstruction({ ...base, page: 'Today', language: 'en-US', memory: 'Asked about the ticket' })).toMatch(/What you remember[\s\S]*Asked about the ticket/);
    expect(phoneInstruction({ ...base, trusted: true })).toMatch(/never ask for the PIN again/);
    expect(phoneInstruction({ ...base, trusted: true })).toMatch(/runs in the background/);
  });
});

describe('booking a call at a local time', () => {
  it('reads the site clock and turns a local time into the right instant', async () => {
    const { siteNow, siteTimeToUtc } = await import('@/lib/os/voice-tools');
    expect(siteNow('US', new Date('2026-10-13T13:05:00Z'))).toMatch(/Tuesday,? 13 October 2026, 09:05 Eastern time/);
    expect(siteNow('IN', new Date('2026-10-13T13:05:00Z'))).toMatch(/18:35 IST/);
    // Eastern daylight time in October (UTC-4), standard time in December (UTC-5).
    expect(siteTimeToUtc('2026-10-14 09:30', 'US')!.toISOString()).toBe('2026-10-14T13:30:00.000Z');
    expect(siteTimeToUtc('2026-12-01 09:30', 'US')!.toISOString()).toBe('2026-12-01T14:30:00.000Z');
    expect(siteTimeToUtc('2026-10-14 09:30', 'IN')!.toISOString()).toBe('2026-10-14T04:00:00.000Z');
    expect(siteTimeToUtc('tomorrow 9', 'US')).toBeNull();
    expect(siteTimeToUtc('2026-13-01 09:30', 'US')).toBeNull();
  });
});
