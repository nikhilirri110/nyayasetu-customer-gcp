// The India site calls a matter a case; the US site keeps matter. The firm's
// own number is the "file number" in India, because "case number" there is the
// court's (WP/1234/2026).
import { afterEach, describe, expect, it } from 'vitest';
import { COUNTRIES, matterText, matterWord, setCountry, terms } from '@/lib/os/country';
import { COUNTRIES as ENGINE, matterText as engineMatterText } from '../engine/src/country';

afterEach(() => setCountry('US'));

describe('terms() and matterWord()', () => {
  it('the US site says matter', () => {
    setCountry('US');
    expect(terms()).toMatchObject({ matter: 'matter', matters: 'matters', Matter: 'Matter', Matters: 'Matters', MatterNumber: 'Matter number', matterNo: 'Matter No.' });
    expect(matterWord()).toBe('matter');
    expect(matterWord({ plural: true })).toBe('matters');
    expect(matterWord({ cap: true })).toBe('Matter');
    expect(matterWord({ plural: true, cap: true })).toBe('Matters');
  });

  it('the India site says case, and file number for the firm\'s own number', () => {
    setCountry('IN');
    expect(terms()).toMatchObject({ matter: 'case', matters: 'cases', Matter: 'Case', Matters: 'Cases', matterNumber: 'file number', MatterNumber: 'File number', matterNo: 'File No.' });
    expect(matterWord()).toBe('case');
    expect(matterWord({ plural: true })).toBe('cases');
    expect(matterWord({ cap: true })).toBe('Case');
    expect(matterWord({ plural: true, cap: true })).toBe('Cases');
  });

  it('app and engine profiles agree word for word', () => {
    for (const c of Object.values(COUNTRIES)) expect(ENGINE[c.code].terms).toEqual(c.terms);
  });
});

describe('matterText()', () => {
  const IN = COUNTRIES.IN.terms;
  const cases: [string, string][] = [
    ['Open matter', 'Open case'],
    ['New matter', 'New case'],
    ['No matters yet', 'No cases yet'],
    ['2 matters need your attention.', '2 cases need your attention.'],
    ['Add to matter', 'Add to case'],
    ['Open a new matter with this?', 'Open a new case with this?'],
    ['Matter team', 'Case team'],
    ['Matter closure', 'Case closure'],
    ["the matter's Nyaya Setu tab", "the case's Nyaya Setu tab"],
    ['Copy matter number', 'Copy file number'],
    ['Matter number 2026-014', 'File number 2026-014'],
    ['Report (Matter No. 14)', 'Report (File No. 14)'],
    ['MATTER', 'CASE'],
    ['Opened matter Ravi Kumar v. State (14)', 'Opened case Ravi Kumar v. State (14)'],
  ];
  it.each(cases)('India: %s', (us, india) => {
    expect(matterText(us, IN)).toBe(india);
    expect(engineMatterText(us, IN)).toBe(india);
  });

  it('leaves idioms, quoted names and identifiers alone', () => {
    for (const s of [
      'It works, no matter what the court says.',
      'This is what matters most.',
      'the subject matter hereof',
      'Uploaded “In the matter of the Arbitration Act.pdf”',
      'Added to the record: "matter memory"',
      '/matters/m1?tab=work',
      'matter.json holds the record',
      'matter_id',
      'matters:read',
      'Case number WP/1234/2026',
    ]) expect(matterText(s, IN)).toBe(s);
    expect(matterText('Added to matter memory: "the matter is urgent"', IN)).toBe('Added to case memory: "the matter is urgent"');
  });

  it('the US site gets its text back unchanged', () => {
    setCountry('US');
    expect(matterText('Open matter, Matter number 14')).toBe('Open matter, Matter number 14');
    setCountry('IN');
    expect(matterText('Open matter, Matter number 14')).toBe('Open case, File number 14');
  });
});
