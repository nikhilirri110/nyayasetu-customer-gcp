// Nyaya Setu voice: firm switch, matter data policy, and tickets the gateway accepts.
import { describe, it, expect } from 'vitest';
import { assertVoiceFirm, signVoiceTicket, voiceEnabled, voiceMatterBlock } from '@/lib/os/voice-server';
import { verifyTicket } from '../voice/src/ticket';
import { SERVER_TOOLS, VOICE_TOOLS, isPlaceholder } from '@/lib/os/voice-tools';

const firm = (voice_agent?: boolean, single_region = false) => ({ settings: { model_policy: { voice_agent } as any, residency: { region: 'US' as const, single_region } } });

describe('voice firm switch', () => {
  it('is off unless explicitly turned on', () => {
    expect(voiceEnabled(null)).toBe(false);
    expect(voiceEnabled({ settings: {} } as any)).toBe(false);
    expect(voiceEnabled(firm(false))).toBe(false);
    expect(voiceEnabled(firm(true))).toBe(true);
    expect(() => assertVoiceFirm(firm(undefined))).toThrow(/turned off/);
  });
});

describe('voice matter policy', () => {
  it('refuses matters whose client does not permit AI', () => {
    expect(voiceMatterBlock({ region: 'US', client_ai_policy: { ai_permitted: 'no' } })).toMatch(/does not permit AI/);
  });
  it('refuses single-region matters outside the US', () => {
    expect(voiceMatterBlock({ region: 'IN', client_ai_policy: { ai_permitted: 'yes', residency: 'India single-region' } })).toMatch(/must stay in IN/);
    expect(voiceMatterBlock({ region: 'IN', client_ai_policy: { ai_permitted: 'yes' } }, firm(true, true))).toMatch(/must stay in IN/);
  });
  it('allows ordinary US matters and IN matters without a single-region rule', () => {
    expect(voiceMatterBlock({ region: 'US', client_ai_policy: { ai_permitted: 'yes' } })).toBeNull();
    expect(voiceMatterBlock({ region: 'IN', client_ai_policy: { ai_permitted: 'conditional' } })).toBeNull();
  });
});

describe('voice tickets', () => {
  it('are accepted by the gateway with the shared secret, and expire', () => {
    const user = { id: 'u1', name: 'Jordan Smith', role: 'partner', firm: 'f1' } as any;
    const t = signVoiceTicket(user, 'Ashford Keane LLP', 'te-IN', 'Today');
    const v = verifyTicket(t, 'local-dev-voice-secret');
    expect(v).toMatchObject({ u: 'u1', f: 'f1', lang: 'te-IN', fn: 'Ashford Keane LLP' });
    expect(verifyTicket(t, 'local-dev-voice-secret', Date.now() + 61_000)).toBeNull();
  });
});

describe('voice tools', () => {
  it('server tools are declared and nothing approves or sends', () => {
    const names = VOICE_TOOLS.map((t) => t.name as string);
    for (const s of SERVER_TOOLS) expect(names).toContain(s);
    expect(names.some((n) => /approve|send|delete|sign/.test(n))).toBe(false);
  });
});

describe('voice form fill placeholders', () => {
  it('rejects values that are not answers', () => {
    expect(isPlaceholder('client_name', 'client_name')).toBe(true); // seen in a live session
    expect(isPlaceholder('client_name', 'Client Name')).toBe(true);
    expect(isPlaceholder('matter_number', 'matter_name')).toBe(true);
    for (const v of ['', '  ', 'unknown', 'N/A', 'TBD', '<client>', '[name]', '{x}', '???']) expect(isPlaceholder('client_name', v)).toBe(true);
  });
  it('keeps real answers', () => {
    for (const v of ['Northwind Test Holdings', 'VT-1010-01', 'Delaware; New York', 'Client Holdings LLC']) expect(isPlaceholder('client_name', v)).toBe(false);
  });
});
