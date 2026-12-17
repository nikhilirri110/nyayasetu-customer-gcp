// Super admin second factor, platform sessions, and transcription vocabulary.
import { describe, it, expect } from 'vitest';
import { base32Decode, base32Encode, hashRecovery, matchTotp, newRecoveryCodes, newTotpSecret, openSecret, otpauthUri, sealSecret, signPlatformSession, totpAt, verifyPlatformSession } from '@/lib/os/totp';
import { vocabularyFrom } from '@/lib/os/transcribe';
import { readFileSync } from 'node:fs';

// RFC 6238 appendix B, SHA-1 secret "12345678901234567890", last 6 digits.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('authenticator codes (TOTP)', () => {
  it('matches the RFC 6238 test vectors', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(totpAt(RFC_SECRET, Math.floor(59 / 30))).toBe('287082');
    expect(totpAt(RFC_SECRET, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpAt(RFC_SECRET, Math.floor(1234567890 / 30))).toBe('005924');
    expect(totpAt(RFC_SECRET, Math.floor(2000000000 / 30))).toBe('279037');
  });

  it('accepts one step of clock drift and nothing more', () => {
    const t = 1_700_000_000_000;
    const step = Math.floor(t / 30_000);
    expect(matchTotp(RFC_SECRET, totpAt(RFC_SECRET, step), t)).toBe(step);
    expect(matchTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 1), t)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 1), t)).toBe(step + 1);
    expect(matchTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 3), t)).toBeNull();
    expect(matchTotp(RFC_SECRET, '12345', t)).toBeNull();
    expect(matchTotp(RFC_SECRET, 'abcdef', t)).toBeNull();
  });

  it('round-trips base32 and makes 160-bit secrets', () => {
    const s = newTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(s))).toBe(s);
    expect(otpauthUri(s, 'owner@example.com')).toContain(`secret=${s}`);
  });

  it('stores secrets encrypted, and a tampered value does not open', () => {
    const sealed = sealSecret('JBSWY3DPEHPK3PXP');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(openSecret(sealed)).toBe('JBSWY3DPEHPK3PXP');
    const parts = sealed.split('.');
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith('AA') ? 'BB' : 'AA');
    expect(() => openSecret(parts.join('.'))).toThrow();
  });

  it('recovery codes are distinct and hashed case-insensitively', () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    expect(hashRecovery(codes[0].toUpperCase())).toBe(hashRecovery(codes[0]));
  });
});

describe('platform session', () => {
  it('is bound to the user and the current authenticator secret', () => {
    const t = signPlatformSession('user1', 'sealed-A');
    expect(verifyPlatformSession(t, 'user1', 'sealed-A')).toBe(true);
    expect(verifyPlatformSession(t, 'user2', 'sealed-A')).toBe(false);
    // After the authenticator is set up again, old sessions stop working.
    expect(verifyPlatformSession(t, 'user1', 'sealed-B')).toBe(false);
    expect(verifyPlatformSession(t.slice(0, -1) + (t.endsWith('a') ? 'b' : 'a'), 'user1', 'sealed-A')).toBe(false);
    expect(verifyPlatformSession(signPlatformSession('user1', 'sealed-A', -1), 'user1', 'sealed-A')).toBe(false);
  });
});

describe('transcription vocabulary', () => {
  it('turns the intake hint into distinct terms', () => {
    expect(vocabularyFrom('Client: Kestrel Logistics, Iyer & Co; Asha Iyer\nAsha Iyer, x')).toEqual(['Kestrel Logistics', 'Iyer & Co', 'Asha Iyer']);
    expect(vocabularyFrom(Array.from({ length: 150 }, (_, i) => `Party ${i}`).join(','))).toHaveLength(100);
  });
});

describe('tenant walls in the database rules', () => {
  const mig = readFileSync('infra/v5/pocketbase/pb_migrations/1790001000_tenancy.js', 'utf8');
  it('closes account writes from the browser', () => {
    expect(mig).toMatch(/users\.createRule = null/);
    expect(mig).toMatch(/users\.updateRule = null/);
    expect(mig).toMatch(/users\.deleteRule = null/);
  });
  it('checks the firm on every matter-scoped rule and cuts off disabled accounts', () => {
    expect(mig).toMatch(/const TEAM = LIVE \+ ' && matter\.firm = @request\.auth\.firm && matter\.team\.id \?= @request\.auth\.id'/);
    expect(mig).toMatch(/@request\.auth\.disabled = false/);
    expect(mig).toMatch(/setRead\(firms, LIVE \+ ' && id = @request\.auth\.firm'\)/);
  });
});
