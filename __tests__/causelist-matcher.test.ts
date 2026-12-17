import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as app from '@/lib/os/causelist';
import * as engine from '../engine/src/causelist/normalise';
import { NAME_CASES } from '../engine/__tests__/fixtures/causelist-names';

// Cause-list matcher v2 (round 2 spec 4): one table, both copies. The app and
// the engine keep the matcher as one identical block of text.
const block = (file: string) => {
  const s = readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  const a = s.indexOf('// ── BEGIN shared cause-list matcher');
  const b = s.indexOf('// ── END shared cause-list matcher');
  expect(a).toBeGreaterThan(-1);
  expect(b).toBeGreaterThan(a);
  return s.slice(a, b);
};

describe('the matcher is one block of code in the app and the engine', () => {
  it('lib/os/causelist.ts and engine/src/causelist/normalise.ts hold the same text', () => {
    expect(block('lib/os/causelist.ts')).toBe(block('engine/src/causelist/normalise.ts'));
  });
});

describe.each([['app', app], ['engine', engine]] as const)('%s matcher', (_name, m) => {
  it.each(NAME_CASES.map((c) => [c.why, c] as const))('%s', (_why, c) => {
    const hit = m.matchPerson({ names: [c.given] }, [c.printed]);
    if (c.expect.kind === 'none') { expect(hit).toBeNull(); return; }
    expect(hit).not.toBeNull();
    expect(hit!.printed).toBe(c.printed);
    if (c.expect.kind === 'certain') {
      // A name the advocate typed is still asked once ("Is this you?"); once that
      // exact printed name is confirmed, it is certain.
      expect(hit).toMatchObject({ certain: false, score: 1 });
      expect(m.matchPerson({ names: [c.given], confirmed: [c.printed] }, [c.printed])).toMatchObject({ certain: true, score: 1 });
      return;
    }
    expect(hit!.certain).toBe(false);
    expect(hit!.score).toBeGreaterThanOrEqual(c.expect.min);
    if (c.expect.max != null) expect(hit!.score).toBeLessThanOrEqual(c.expect.max);
  });

  it('a transliteration scores below the same spelling, and a reordering below the printed order', () => {
    expect(m.nameScore('Venkata Ramana Rao', 'VENKAT RAMANA RAO')).toBeLessThan(m.nameScore('Venkata Ramana Rao', 'VENKATA RAMANA RAO'));
    expect(m.nameScore('K. Rama Rao', 'RAMA RAO K')).toBeLessThan(m.nameScore('K. Rama Rao', 'K RAMA RAO'));
    expect(m.nameScore('K. Rama Rao', 'K RAMA RAO')).toBe(1);
  });

  it('a printed name the advocate confirmed is certain; one they rejected never matches again', () => {
    const p = { names: ['K. Rama Rao'], confirmed: ['KOTA RAMA RAO'], rejected: ['K V RAMA RAO', 'RAMA RAO K'] };
    expect(m.matchPerson(p, ['KOTA RAMA RAO (R2)'])).toMatchObject({ certain: true, printed: 'KOTA RAMA RAO (R2)' });
    expect(m.matchPerson(p, ['K V RAMA RAO'])).toBeNull();
    expect(m.matchPerson(p, ['RAMA RAO K'])).toBeNull();
    // A rejection wins even over a name the advocate gave.
    expect(m.matchPerson({ names: ['K. Rama Rao'], rejected: ['K RAMA RAO'] }, ['K. RAMA RAO'])).toBeNull();
  });

  it('finds the person in a cell that names several advocates, preferring a certain match', () => {
    const hit = m.matchPerson({ names: ['K. Rama Rao'], confirmed: ['K RAMA RAO'] }, ['KOTA RAMA RAO, P SITA', 'K RAMA RAO AND B DEVI']);
    expect(hit).toMatchObject({ certain: true, printed: 'K RAMA RAO' });
    expect(m.matchPerson({ names: ['K. Rama Rao'] }, ['GP FOR REVENUE', 'PUBLIC PROSECUTOR'])).toBeNull();
    expect(m.matchPerson({ names: [] }, ['K RAMA RAO'])).toBeNull();
  });

  it('the printed key keeps spelling and order, drops spacing, honorifics and roles', () => {
    expect(m.printedKey('Sri K. Rama Rao (R2)')).toBe('K RAMA RAO');
    expect(m.printedKey('K.RAMA RAO')).toBe('K RAMA RAO');
    expect(m.printedKey('RAMA RAO K')).toBe('RAMA RAO K');
    expect(m.printedKey('KV RAMANA')).not.toBe(m.printedKey('K.V. RAMANA'));
  });
});
