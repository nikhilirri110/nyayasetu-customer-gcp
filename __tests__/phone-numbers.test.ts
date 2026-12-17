import { describe, expect, it } from 'vitest';
import { phoneForCountry, sitePhone } from '@/lib/os/phone/numbers';
import { phoneForCountry as enginePhone } from '../engine/src/phone-numbers';
import { normaliseCaseNumber as appCase } from '@/lib/os/matter-open';
import { normaliseCaseNumber as causelistCase } from '@/lib/os/causelist';

// One phone rule per site and one case-number rule, the same in the app and
// the engine (the engine keeps a copy: it is a separate service).
const numbers = ['98480 12345', '098480 12345', '+91 98480 12345', '919848012345', '0091 98480 12345', '(206) 555-0100', '+1 206 555 0100', '12065550100', '12', '', '+44 20 7946 0000', '5551234'];

describe('phone numbers', () => {
  it.each(numbers)('app and engine agree on %s for both sites', (n) => {
    expect(phoneForCountry(n, 'IN')).toBe(enginePhone(n, 'IN'));
    expect(phoneForCountry(n, 'US')).toBe(enginePhone(n, 'US'));
  });

  it('the site decides: India keeps Indian numbers, the US ten digit US numbers', () => {
    expect(sitePhone('98480 12345', 'IN')).toBe('+919848012345');
    expect(sitePhone('+1 (206) 555-0100', 'IN')).toBe('');
    expect(sitePhone('(206) 555-0100', 'US')).toBe('+12065550100');
    expect(sitePhone('+91 98480 12345', 'US')).toBe('');
  });
});

describe('case numbers', () => {
  it('the matter form uses the cause lists\' own rule, two digit years included', () => {
    for (const n of ['W.P.No.1234 of 2026', 'WP 1234/26', 'Crl.P. No. 567 of 2025', 'W.P.(PIL) No. 3 of 2026', '1234 of 2026', 'the writ']) {
      expect(appCase(n)).toBe(causelistCase(n) || '');
    }
    expect(appCase('WP 1234/26')).toBe('WP/1234/2026');
  });
});
