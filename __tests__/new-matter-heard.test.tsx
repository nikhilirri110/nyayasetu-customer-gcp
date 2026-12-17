import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The new-matter wizard keeps what Nyaya Setu heard under "Also heard" (court, case
// numbers, CNR, client phone and language), shows it for editing on the review
// step, and sends it with POST /api/os/matters.
vi.mock('@/components/os/country', () => ({ useCountry: () => ({ code: 'IN' }) }));

import { emptyDraft, hasHeard, heardBody, heardErrors, heardPatch, splitCaseNumbers } from '@/components/os/onboarding/draft';
import { CourtAndContact, ReviewStep } from '@/components/os/onboarding/steps';

const heard = { court_code: 'TSHC' as const, case_numbers: ['W.P.No.1234 of 2026', 'WP 77/2026'], cnr: 'TSHC010012342026', client_phone: '+919849012345', client_language: 'te' as const };

beforeEach(() => { process.env.COUNTRY_CODE = 'IN'; });

describe('what Nyaya Setu heard', () => {
  it('fills only the fields the lawyer has not typed', () => {
    const d = emptyDraft();
    expect(heardPatch(d, heard)).toEqual({ courtCode: 'TSHC', caseNumbers: 'W.P.No.1234 of 2026, WP 77/2026', cnr: 'TSHC010012342026', clientPhone: '+919849012345', clientLanguage: 'te' });
    const typed = { ...d, courtCode: 'APHC' as const, clientPhone: '+91 90000 11111' };
    expect(heardPatch(typed, heard)).toEqual({ caseNumbers: 'W.P.No.1234 of 2026, WP 77/2026', cnr: 'TSHC010012342026', clientLanguage: 'te' });
    expect(heardPatch(d, {})).toEqual({});
    expect(hasHeard(d)).toBe(false);
    expect(hasHeard({ ...d, ...heardPatch(d, heard) })).toBe(true);
  });

  it('sends the saved values with the matter, and nothing for empty ones', () => {
    const d = { ...emptyDraft(), ...heardPatch(emptyDraft(), heard) };
    expect(heardBody(d)).toEqual({ court_code: 'TSHC', case_numbers: ['W.P.No.1234 of 2026', 'WP 77/2026'], cnr: 'TSHC010012342026', client_phone: '+919849012345', client_language: 'te' });
    expect(heardBody(emptyDraft())).toEqual({});
    expect(heardBody({ ...d, caseNumbers: ' WP 5/2026 ,\n', cnr: '', clientLanguage: '' })).toEqual({ court_code: 'TSHC', case_numbers: ['WP 5/2026'], client_phone: '+919849012345' });
    expect(splitCaseNumbers('A 1/2026; B 2/2026\nC 3/2026')).toHaveLength(3);
  });

  it('flags a case number or phone that cannot be read, before the matter is opened', () => {
    const d = emptyDraft();
    expect(heardErrors({ ...d, caseNumbers: 'WP 1/2026, the writ' }).caseNumbers).toMatch(/not a case number/);
    expect(heardErrors({ ...d, clientPhone: 'call me' }).clientPhone).toMatch(/country code/);
    expect(heardErrors({ ...d, caseNumbers: 'WP 1/2026', clientPhone: '+91 98490 12345' })).toEqual({});
  });
});

describe('review step', () => {
  const props = { clientLabel: 'Ravi Kumar', userName: (id: string) => id, onEdit: () => {}, firm: null, set: () => {} };

  it('shows each heard value as an editable field', () => {
    const d = { ...emptyDraft(), name: 'Ravi Kumar v. State', ...heardPatch(emptyDraft(), heard) };
    const out = renderToStaticMarkup(<ReviewStep d={d} {...props} />);
    expect(out).toContain('Court and client contact');
    expect(out).toMatch(/<select[^>]*id="rv-court"[^>]*>[\s\S]*?<option value="TSHC" selected/);
    expect(out).toContain('value="W.P.No.1234 of 2026, WP 77/2026"');
    expect(out).toContain('value="TSHC010012342026"');
    expect(out).toContain('value="+919849012345"');
    expect(out).toMatch(/<option value="te" selected/);
  });

  it('flags an unreadable case number in the field', () => {
    const out = renderToStaticMarkup(<CourtAndContact d={{ ...emptyDraft(), caseNumbers: 'the writ' }} set={() => {}} />);
    expect(out).toContain('is not a case number');
  });
});
