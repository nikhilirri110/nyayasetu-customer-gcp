import { describe, expect, it } from 'vitest';
import {
  PAIRING_TTL_MS,
  generatePairingCode,
  hashCode,
  normalizeCode,
} from '@/lib/addin/pairing';

/**
 * The pairing code is the only thing standing between a stranger and someone's
 * legal work, so these tests are about the properties that make it safe to type
 * out loud: enough entropy, no confusable characters, and a hash that does not
 * care how the user formatted what they typed.
 */

describe('generatePairingCode', () => {
  it('is grouped for reading aloud', () => {
    expect(generatePairingCode()).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  });

  it('never emits a character people confuse when retyping', () => {
    // I/L/O/U and 0/1 are excluded on purpose: this code is read off one screen
    // and typed into another application on the same desk.
    const confusable = /[ILOU01]/;
    for (let i = 0; i < 300; i++) {
      expect(generatePairingCode()).not.toMatch(confusable);
    }
  });

  it('does not repeat across a large sample', () => {
    // 30^8 is ~6.5e11, so 2,000 draws colliding would mean the generator is
    // broken rather than unlucky.
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) seen.add(generatePairingCode());
    expect(seen.size).toBe(2000);
  });

  it('carries enough entropy that guessing inside the TTL is hopeless', () => {
    const alphabet = 30;
    const length = 8;
    const space = Math.pow(alphabet, length);
    // Even at an absurd 1,000 guesses/second for the whole 5-minute window.
    const guessesInWindow = 1000 * (PAIRING_TTL_MS / 1000);
    expect(space / guessesInWindow).toBeGreaterThan(1e6);
  });
});

describe('normalizeCode', () => {
  it('ignores the separator, case and stray whitespace', () => {
    const variants = ['K7M2-9XPQ', 'k7m2-9xpq', 'K7M29XPQ', ' K7M2 - 9XPQ ', 'k7m2 9xpq'];
    const normalized = variants.map(normalizeCode);
    expect(new Set(normalized).size).toBe(1);
    expect(normalized[0]).toBe('K7M29XPQ');
  });

  it('strips anything that is not a code character', () => {
    expect(normalizeCode('K7M2_9XPQ!')).toBe('K7M29XPQ');
  });
});

describe('hashCode', () => {
  it('is stable across every way a user might type the same code', () => {
    expect(hashCode('K7M2-9XPQ')).toBe(hashCode('k7m29xpq'));
    expect(hashCode(' K7M2 - 9XPQ ')).toBe(hashCode('K7M29XPQ'));
  });

  it('differs for different codes', () => {
    expect(hashCode('K7M2-9XPQ')).not.toBe(hashCode('K7M2-9XPR'));
  });

  it('is a sha256 hex digest, so the stored table is not a list of live codes', () => {
    expect(hashCode('K7M2-9XPQ')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('produces a stable digest for the empty string, which the caller rejects', () => {
    // redeemPairing treats a falsy normalized code as not_found; this just pins
    // that hashCode itself does not throw on it.
    expect(hashCode('')).toMatch(/^[0-9a-f]{64}$/);
  });
});
