import { describe, expect, it } from 'vitest';
import { advocateEntries, nameTokens, namesListed, normaliseCaseNumber, sameAdvocate } from '../src/causelist/normalise.js';

const NOW = new Date('2026-10-19T12:00:00Z');

describe('normaliseCaseNumber', () => {
  it.each([
    ['W.P.No.1234 of 2026', 'WP/1234/2026'],
    ['W.P. No. 1234 of 2026', 'WP/1234/2026'],
    ['WP 1234/2026', 'WP/1234/2026'],
    ['WP/1234/2026', 'WP/1234/2026'],
    ['wp no 1234/2026', 'WP/1234/2026'],
    ['WP-01234-2026', 'WP/1234/2026'],
    ['W.P.(PIL) No. 3 of 2026', 'WPPIL/3/2026'],
    ['WP(PIL)/3/2026', 'WPPIL/3/2026'],
    ['CRLP/17266/2026', 'CRLP/17266/2026'],
    ['Crl.P. No. 17266 of 2026', 'CRLP/17266/2026'],
    ['CRL.A 12/2025', 'CRLA/12/2025'],
    ['W.A.No.4 OF 2026', 'WA/4/2026'],
    ['WP 1234/26', 'WP/1234/2026'],
    ['WP 77/98', 'WP/77/1998'],
  ])('%s -> %s', (raw, want) => expect(normaliseCaseNumber(raw, NOW)).toBe(want));

  it.each(['', '1234/2026', 'IA 1/2026(Stay Petition)', 'WP 0/2026', 'WP 12/2031', 'hello'])('rejects %s', (raw) => {
    expect(normaliseCaseNumber(raw, NOW)).toBeNull();
  });
});

describe('advocate names', () => {
  it('tokenises: titles dropped, dots and run-together initials split', () => {
    expect(nameTokens('Sri K.V. Rama Rao')).toEqual(['K', 'V', 'RAMA', 'RAO']);
    expect(nameTokens('KV RAMA RAO')).toEqual(['K', 'V', 'RAMA', 'RAO']);
    expect(nameTokens('M/S. RAMANA ASSOCIATES')).toEqual(['RAMANA', 'ASSOCIATES']);
    expect(nameTokens('JUPUDI V K YAGNADUTT(CENTRAL GOVERNMENT COUNSEL)')).toEqual(['JUPUDI', 'V', 'K', 'YAGNADUTT']);
  });

  it.each([
    ['K. Rama Rao', 'K RAMA RAO', true],
    ['K. Rama Rao', 'K.RAMA RAO', true],
    ['K. Rama Rao', 'RAMA RAO K', true],
    ['K. Rama Rao', 'SRI K. RAMA RAO', true],
    ['K. Rama Rao', 'KOTA RAMA RAO', true],
    ['Kota Rama Rao', 'K RAMA RAO', true],
    ['M. Krishna Rao', 'KRISHNA RAO MODHALAVALASA', true],
    ['M. Krishna Rao', 'KRISHNA RAO M', true],
    ['V Ram Mohan Reddy', 'V RAM MOHAN REDDY', true],
    ['K. Rama Rao', 'P RAMA RAO', false],
    ['K. Rama Rao', 'RAMA RAO', false],
    ['K. Rama Rao', 'K RAMA RAO NAIDU', false],
    ['K. Rama Rao', 'K V RAMA RAO', false],
    ['K R', 'K R', false],
    ['Rama Rao', 'RAMESH RAO', false],
  ])('%s vs %s: %s', (profile, entry, want) => expect(sameAdvocate(profile, entry)).toBe(want));

  it('splits a cell into people and matches any spelling on the profile', () => {
    expect(advocateEntries(['K RAMA RAO, P SITA', 'A RAO AND B DEVI'])).toEqual(['K RAMA RAO', 'P SITA', 'A RAO', 'B DEVI']);
    expect(namesListed(['Ramarao Kota', 'K. Rama Rao'], ['GP FOR REVENUE', 'K RAMA RAO, P SITA'])).toBe(true);
    expect(namesListed(['K. Rama Rao'], ['PUBLIC PROSECUTOR'])).toBe(false);
    expect(namesListed([], ['K RAMA RAO'])).toBe(false);
  });
});

// Matcher v2 (round 2 spec 4): the shared table (also run against the app's copy).
import { matchPerson } from '../src/causelist/normalise.js';
import { NAME_CASES } from './fixtures/causelist-names.js';

describe('matcher v2: certain, suggested or no match', () => {
  it.each(NAME_CASES.map((c) => [c.why, c] as const))('%s', (_why, c) => {
    const hit = matchPerson({ names: [c.given] }, [c.printed]);
    if (c.expect.kind === 'none') { expect(hit).toBeNull(); return; }
    expect(hit).not.toBeNull();
    if (c.expect.kind === 'certain') {
      // Asked once, then certain after the advocate confirms that exact printed name.
      expect(hit).toMatchObject({ certain: false, score: 1, printed: c.printed });
      expect(matchPerson({ names: [c.given], confirmed: [c.printed] }, [c.printed])).toMatchObject({ certain: true, score: 1 });
      return;
    }
    expect(hit!.certain).toBe(false);
    expect(hit!.score).toBeGreaterThanOrEqual(c.expect.min);
    if (c.expect.max != null) expect(hit!.score).toBeLessThanOrEqual(c.expect.max);
  });
});
