import { describe, expect, it } from 'vitest';
import { cleanCourts, cleanIds, identityDone, normaliseId, savedIdentity, shouldPromptIdentity, suggestSpellings, validMobile } from '@/components/os/identity/identity';

describe('name spellings', () => {
  it('suggests both orders and the initials form from the profile name', () => {
    expect(suggestSpellings('Hemanth Kumar T')).toEqual(['Hemanth Kumar T', 'T. Hemanth Kumar', 'T.H. Kumar']);
  });

  it('builds initials for every word but the last full word', () => {
    expect(suggestSpellings('Kota Venkata Ramana Rao')).toContain('K.V.R. Rao');
    expect(suggestSpellings('kota venkata ramana rao')[0]).toBe('Kota Venkata Ramana Rao');
  });

  it('offers surname-first names moved to the end', () => {
    expect(suggestSpellings('Thota Hemanth Kumar')).toEqual(['Thota Hemanth Kumar', 'Kumar Thota Hemanth', 'Hemanth Kumar Thota', 'T.H. Kumar']);
  });

  it('leaves out spellings already saved, whatever the dots and case', () => {
    expect(suggestSpellings('Hemanth Kumar T', ['t hemanth kumar', 'HEMANTH KUMAR T'])).toEqual(['T.H. Kumar']);
  });

  it('suggests nothing for an empty name or only initials', () => {
    expect(suggestSpellings('')).toEqual([]);
    expect(suggestSpellings('K. V.')).toEqual([]);
    expect(suggestSpellings('Rao')).toEqual(['Rao']);
  });
});

describe('identity numbers', () => {
  it('treats any separator as the same number and keeps leading zeros', () => {
    expect(normaliseId('ts 1234 2015')).toBe('TS/1234/2015');
    expect(normaliseId('TS-1234-2015')).toBe('TS/1234/2015');
    expect(normaliseId(' TS/1234/2015 ')).toBe('TS/1234/2015');
    expect(normaliseId('tg/00123//2019')).toBe('TG/00123/2019');
    expect(normaliseId('0042')).toBe('0042');
  });

  it('drops blanks and duplicates and keeps the label only for other', () => {
    expect(cleanIds([
      { kind: 'enrolment', value: 'ts 1234 2015' },
      { kind: 'enrolment', value: 'TS-1234-2015' },
      { kind: 'tshc_code', value: ' ', label: 'x' },
      { kind: 'other', value: 'A12', label: 'Supreme Court AOR' },
      { kind: 'aphc_code', value: '881', label: 'ignored' },
    ])).toEqual([
      { kind: 'enrolment', value: 'ts 1234 2015', norm: 'TS/1234/2015' },
      { kind: 'other', label: 'Supreme Court AOR', value: 'A12', norm: 'A12' },
      { kind: 'aphc_code', value: '881', norm: '881' },
    ]);
  });
});

describe('courts and mobile', () => {
  it('keeps exactly one primary court', () => {
    expect(cleanCourts([
      { code: 'district', district: 'Guntur', name: 'Guntur district courts', primary: false },
      { code: 'TSHC', name: 'Telangana High Court', primary: true },
      { code: 'APHC', name: 'AP High Court', primary: true },
    ]).map((c) => c.primary)).toEqual([false, true, false]);
    expect(cleanCourts([{ code: 'APHC', name: 'AP High Court', primary: false }])[0].primary).toBe(true);
  });

  it('accepts Indian mobile numbers and an empty field', () => {
    expect(validMobile('')).toBe(true);
    expect(validMobile('98490 12345')).toBe(true);
    expect(validMobile('+91 98490-12345')).toBe(true);
    expect(validMobile('12345')).toBe(false);
  });
});

describe('when to ask', () => {
  const base = { id: 'u1', name: 'Hemanth Kumar T', causelist_names: [], identity_prompted_at: '' } as any;

  it('asks once on the India site when the backend has the field', () => {
    expect(shouldPromptIdentity(base, true)).toBe(true);
    expect(shouldPromptIdentity(base, false)).toBe(false);
    expect(shouldPromptIdentity({ ...base, identity_prompted_at: '2026-10-20 10:00:00.000Z' }, true)).toBe(false);
    const { identity_prompted_at: _, ...old } = base;
    expect(shouldPromptIdentity(old, true)).toBe(false);
  });

  it('is done with a name, a number and a court, reading the older enrolment field too', () => {
    const u = { ...base, causelist_names: ['T. Hemanth Kumar'], enrolment_no: 'TS/1/2015', courts: [{ code: 'TSHC', name: 'Telangana High Court', primary: true }] };
    expect(savedIdentity(u).ids).toEqual([{ kind: 'enrolment', value: 'TS/1/2015', norm: 'TS/1/2015' }]);
    expect(identityDone(u)).toBe(true);
    expect(identityDone({ ...u, courts: [] })).toBe(false);
    expect(shouldPromptIdentity(u, true)).toBe(false);
  });
});
