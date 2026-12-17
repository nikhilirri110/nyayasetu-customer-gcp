// The phone PIN a caller says before the line reads matter data or acts.
// Stored as a salted scrypt hash, never in plain text.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export type PinProblem = 'invalid' | 'weak' | null;

/** 4 to 6 digits, not a repeat (1111) or a run (1234, 9876). */
export function pinProblem(pin: string): PinProblem {
  if (!/^\d{4,6}$/.test(pin)) return 'invalid';
  if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) return 'weak';
  return null;
}

const WORDS: Record<string, string> = {
  zero: '0', oh: '0', o: '0', nought: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

/**
 * The digits in a PIN as the speech model passed it: "4821", "4 8 2 1",
 * "four eight two one", "oh" for zero, "double five". Anything else is dropped,
 * so a garbled answer comes out too short instead of as the wrong digits.
 */
export function spokenPinDigits(said: string): string {
  let out = '';
  let times = 1;
  for (const t of String(said || '').toLowerCase().match(/\d+|[a-z]+/g) || []) {
    if (t === 'double') { times = 2; continue; }
    if (t === 'triple') { times = 3; continue; }
    const d = /^\d+$/.test(t) ? t : WORDS[t];
    if (!d) continue;
    out += d[0].repeat(times) + d.slice(1);
    times = 1;
  }
  return out;
}

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(pin, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [kind, salt, key] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !key || !/^\d{4,6}$/.test(pin)) return false;
  const want = Buffer.from(key, 'base64');
  const got = scryptSync(pin, Buffer.from(salt, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return got.length === want.length && timingSafeEqual(got, want);
}
