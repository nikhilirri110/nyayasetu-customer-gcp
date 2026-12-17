import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { HANGUP_XML, REJECT_XML, codeXml, formatPhone, normalizePhone, plivoSignature, streamXml, validPlivoSignature } from '@/lib/os/phone/plivo';
import { hashPin, pinProblem, spokenPinDigits, verifyPin } from '@/lib/os/phone/pin';
import { PHONE_OPEN_TOOLS, PHONE_TOOLS, phoneInstruction, phoneStart, unlockedMessage } from '@/lib/os/phone-tools';
import { LAWYER_AUDIENCE, voiceInstruction } from '@/lib/os/voice-tools';

const params = { CallUUID: 'abc-123', From: '15551234567', To: '12062222246', Direction: 'inbound', CallerName: '+15551234567' };
const url = 'https://ominibot.com/api/phone/answer';

describe('Plivo webhook signatures', () => {
  it("match the value Plivo's own SDK accepts", () => {
    // Produced and accepted by plivo@4.79.0 validateV3Signature for exactly these inputs.
    expect(plivoSignature(url, params, '12345678901234567890', 'testtoken')).toBe('UGq8BrW928fAIDVNNnvCAQOh9rGAvqNXwtoxULfd0m0=');
  });

  it('accept any listed signature and refuse a tampered request', () => {
    const good = plivoSignature(url, params, 'nonce', 'token');
    expect(validPlivoSignature(`other,${good}`, url, params, 'nonce', 'token')).toBe(true);
    expect(validPlivoSignature(good, url, { ...params, From: '15550000000' }, 'nonce', 'token')).toBe(false);
    expect(validPlivoSignature(good, url, params, 'nonce', 'wrong')).toBe(false);
    expect(validPlivoSignature('', url, params, 'nonce', 'token')).toBe(false);
  });
});

describe('numbers and XML', () => {
  it('normalize to E.164 and format for people', () => {
    expect(normalizePhone('14352666669')).toBe('+14352666669');
    expect(normalizePhone('+1 (435) 266-6669')).toBe('+14352666669');
    expect(normalizePhone('anonymous')).toBe('');
    expect(formatPhone('+14352666669')).toBe('+1 (435) 266-6669');
  });

  it('refuses without answering and escapes the stream URL', () => {
    expect(REJECT_XML).toContain('<Hangup reason="rejected"/>');
    expect(REJECT_XML).not.toContain('Stream');
    expect(HANGUP_XML).toContain('<Hangup/>');
    const s = streamXml('wss://x/voice/phone?t=a&b');
    expect(s).toContain('t=a&amp;b</Stream>');
    expect(s).toContain('bidirectional="true"');
    expect(s).toContain('keepCallAlive="true"');
    expect(s).toContain('audio/x-mulaw;rate=8000');
  });

  it('reads a verification code digit by digit', () => {
    expect(codeXml('042917')).toContain('0, 4, 2, 9, 1, 7');
  });
});

describe('phone PIN', () => {
  it('reads the PIN however speech passes it', () => {
    expect(spokenPinDigits('4821')).toBe('4821');
    expect(spokenPinDigits('4 8 2 1')).toBe('4821');
    expect(spokenPinDigits('four eight two one')).toBe('4821');
    expect(spokenPinDigits('oh seven double five')).toBe('0755');
    expect(spokenPinDigits('Four, 8. two-one')).toBe('4821');
    expect(spokenPinDigits('my pin is going to be 4821')).toBe('4821');
    expect(spokenPinDigits('triple nine 2')).toBe('9992');
    expect(spokenPinDigits('I forgot it')).toBe('');
  });

  it('refuses short, long, repeated and running PINs', () => {
    for (const p of ['12', '1234567', 'abcd']) expect(pinProblem(p)).toBe('invalid');
    for (const p of ['1111', '1234', '9876', '456789']) expect(pinProblem(p)).toBe('weak');
    expect(pinProblem('2580')).toBeNull();
  });

  it('is stored hashed and verified in constant time', () => {
    const h = hashPin('2580');
    expect(h).not.toContain('2580');
    expect(verifyPin('2580', h)).toBe(true);
    expect(verifyPin('2581', h)).toBe(false);
    expect(verifyPin('2580', 'garbage')).toBe(false);
    expect(hashPin('2580')).not.toBe(h); // salted
  });
});

describe('phone tools and persona', () => {
  it('every declared tool is handled by the runner', () => {
    const runner = readFileSync('lib/os/phone/tools.ts', 'utf8');
    for (const t of PHONE_TOOLS) {
      const handled = runner.includes(`case '${t.name}'`) || runner.includes(`tool === '${t.name}'`);
      expect(handled, t.name).toBe(true);
    }
    expect(PHONE_OPEN_TOOLS).toEqual(['unlock', 'call_back', 'end_call']);
  });

  it('locks inbound calls behind the PIN and keeps decisions in the app', () => {
    const locked = phoneInstruction({ name: 'Maya', role: 'partner', firm: 'Hale', today: '2026-10-10', trusted: false });
    expect(locked).toMatch(/starts locked/);
    expect(locked).toMatch(/Never repeat the PIN aloud/);
    expect(locked).toMatch(/cannot approve, sign, send to anyone else, file anything in court or delete/);
    // No contradiction with open_matter: opening a matter by phone is allowed.
    expect(locked).toMatch(/can open a new matter by phone \(open_matter\)/);
    expect(locked).toMatch(/ask_lisa/);
    const trusted = phoneInstruction({ name: 'Maya', role: 'partner', firm: 'Hale', today: '2026-10-10', trusted: true });
    expect(trusted).toMatch(/already unlocked/);
  });

  it('treats the caller as a licensed lawyer: legal questions go to Nyaya Setu, never refused', () => {
    const text = phoneInstruction({ name: 'Maya', role: 'partner', firm: 'Hale', today: '2026-10-10', trusted: true });
    expect(text).toContain(LAWYER_AUDIENCE);
    expect(text).toMatch(/without a matter for a general question/);
    const voice = voiceInstruction({ name: 'Maya', role: 'partner', firm: 'Hale', today: '2026-10-10', page: 'Today', language: 'en-US', country: 'US' });
    expect(voice).toContain(LAWYER_AUDIENCE);
    expect(voice).toMatch(/always call ask_lisa/);
    expect(voice).not.toMatch(/Never answer legal questions/);
  });

  it('never uses the long dash anywhere a caller could hear it', () => {
    const text = phoneInstruction({ name: 'Maya', role: 'partner', firm: 'Hale', today: '2026-10-10', trusted: false }) + JSON.stringify(PHONE_TOOLS);
    expect(text).not.toMatch(/—/);
  });
});

describe('before the PIN (caller ID can be spoofed)', () => {
  const load = { firm: async () => 'Hale', callback: async () => ({ reason: 'the consents', answer: 'Acme consent is due 3 November' }), memory: async () => 'Nyaya Setu said: the Acme consents are outstanding' };
  const who = { name: 'Maya Chen', role: 'partner' };

  it('a locked inbound call gets no name, firm, call back answer or memory', async () => {
    const s = await phoneStart({ direction: 'inbound', unlocked: false, max_ms: 600_000 }, who, 'US', load);
    expect(s).toEqual({ country: 'US', trusted: false, maxMs: 600_000, name: '', role: '', firm: '', callback: null, memory: '' });
    const prompt = phoneInstruction({ ...s, today: '2026-10-15' });
    expect(prompt).not.toMatch(/Maya|Hale|Acme/);
    expect(prompt).toMatch(/cannot identify until their PIN/);
  });

  it('a call the line placed gets everything', async () => {
    const s = await phoneStart({ direction: 'outbound' }, who, 'US', load);
    expect(s).toMatchObject({ trusted: true, name: 'Maya Chen', firm: 'Hale', callback: { answer: 'Acme consent is due 3 November' } });
    expect(s.memory).toMatch(/Acme/);
  });

  it('the unlock result carries who is calling and the memory', () => {
    const m = unlockedMessage({ name: 'Maya Chen', role: 'partner', firm: 'Hale' }, 'the Acme consents');
    expect(m).toMatch(/PIN accepted/);
    expect(m).toMatch(/Maya Chen \(partner\) at Hale/);
    expect(m).toMatch(/Acme consents/);
    expect(m).not.toMatch(/\u2014/);
  });
});
