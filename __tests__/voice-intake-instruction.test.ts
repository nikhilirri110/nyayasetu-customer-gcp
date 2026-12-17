import { describe, expect, it } from 'vitest';
import { NEW_MATTER_FLOW, SERVER_TOOLS, VOICE_TOOLS, voiceInstruction } from '@/lib/os/voice-tools';
import { PHONE_TOOLS, phoneInstruction } from '@/lib/os/phone-tools';
import { matchMessage } from '@/lib/os/voice-match';

// Conversational intake (India pilot 2.2): Nyaya Setu lets the advocate tell it,
// checks for an existing matter first, fills everything in one call, and asks
// only for what is missing in one question. No field-by-field interview.
const voice = voiceInstruction({ name: 'Asha', role: 'partner', firm: 'Hale', today: '2026-10-19', page: 'Today', language: 'auto', country: 'IN' });
const phone = phoneInstruction({ name: 'Asha', role: 'partner', firm: 'Hale', today: '2026-10-19', country: 'IN', trusted: true });

describe('voice instruction', () => {
  it('has no field-by-field script', () => {
    expect(voice).not.toMatch(/one short question at a time/i);
    expect(voice).not.toMatch(/in this order: \(1\) client, matter name/i);
    expect(voice).not.toMatch(/When a section is done, read back/);
    expect(voice).toMatch(/Never interview them field by field/);
  });

  it('narrative first, match before create, one fill, summary plus only what is missing', () => {
    expect(voice).toContain(NEW_MATTER_FLOW);
    expect(voice.indexOf('call match_matter')).toBeLessThan(voice.indexOf('call open_new_matter'));
    expect(voice).toMatch(/fill_new_matter once with every value/);
    expect(voice).toMatch(/summary of at most two sentences and ask only for the required items that are genuinely missing, all in one question/);
    expect(voice).toMatch(/I still need the matter number\. Shall I go with this\?/);
    expect(voice).not.toMatch(/\u2014/);
  });

  it('match_matter is a server tool the voice layer has', () => {
    expect(VOICE_TOOLS.map((t) => t.name)).toContain('match_matter');
    expect(SERVER_TOOLS).toContain('match_matter');
    expect(VOICE_TOOLS.find((t) => t.name === 'fill_new_matter')!.description).toMatch(/ONE call, not one field at a time/);
  });
});

describe('phone line instruction', () => {
  it('the same flow: listen, match, one summary question, then open_matter once', () => {
    expect(phone).toMatch(/never interview them field by field/);
    expect(phone.indexOf('call match_matter')).toBeLessThan(phone.indexOf('call open_matter'));
    expect(phone).toMatch(/ask only for what is genuinely missing/);
    const open = PHONE_TOOLS.find((t) => t.name === 'open_matter')!;
    // The matter number is optional: the firm's next number is given without one.
    expect(open.parameters.required).toEqual(['client_name', 'matter_name', 'confirmed']);
    expect(open.description).toMatch(/without a matter number the next number in the firm is given/);
    expect(PHONE_TOOLS.map((t) => t.name)).toContain('match_matter');
    expect(phone + JSON.stringify(PHONE_TOOLS)).not.toMatch(/\u2014/);
  });
});

describe('what match_matter says', () => {
  const m = { matter: 'm1', score: 0.91, reasons: ['Same case number WP/1234/2026'], name: 'Reddy v. State', number: 'WP 1234/2026' };
  it('a match: ask if it is the same matter, then go to it', () => {
    const t = matchMessage({ match: m, candidates: [m] }, new Set(), 'navigate');
    expect(t).toMatch(/This sounds like Reddy v\. State \(WP 1234\/2026\) \(match 91 percent/);
    expect(t).toMatch(/navigate with page "matter" and matter "m1"/);
  });
  it('a match voice may not discuss is never named', () => {
    expect(matchMessage({ match: m, candidates: [m] }, new Set(['m1']), 'phone')).not.toMatch(/Reddy/);
  });
  it('two close candidates: ask which; nothing: a new matter', () => {
    const a = { ...m, score: 0.82 }, b = { ...m, matter: 'm2', name: 'Reddy v. State (appeal)', score: 0.8 };
    expect(matchMessage({ match: null, candidates: [a, b] }, new Set(), 'phone')).toMatch(/More than one existing matter could fit/);
    expect(matchMessage({ match: null, candidates: [] }, new Set(), 'phone')).toMatch(/new matter/);
  });
});
