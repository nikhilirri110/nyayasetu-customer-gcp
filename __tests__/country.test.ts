// One code base, two sites: COUNTRY_CODE picks US or India for the whole deployment.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { COUNTRIES, country, parseCountry, serverCountry, setCountry, sourceName, lawyerWord } from '@/lib/os/country';
import { COUNTRIES as ENGINE, parseCountry as engineParse } from '../engine/src/country';
import { emptyDraft, explainPolicy, jurisdictionSuggestions, practices } from '@/components/os/onboarding/draft';
import { autoHints, voiceInstruction, voiceLanguagesFor, VOICE_FORM_FIELDS } from '@/lib/os/voice-tools';

afterEach(() => { setCountry('US'); vi.unstubAllEnvs(); });

describe('COUNTRY_CODE', () => {
  it('parses the usual spellings and defaults to US', () => {
    for (const v of [undefined, '', 'us', 'USA', 'United States']) expect(parseCountry(v)).toBe('US');
    for (const v of ['IN', 'in', 'IND', 'India']) expect(parseCountry(v)).toBe('IN');
  });

  it('refuses anything else rather than guessing a country', () => {
    expect(() => parseCountry('UK')).toThrow(/not supported/);
    expect(() => engineParse('GB')).toThrow(/not supported/);
  });

  it('app and engine agree on the codes and names', () => {
    expect(Object.keys(COUNTRIES).sort()).toEqual(Object.keys(ENGINE).sort());
    for (const c of Object.values(COUNTRIES)) {
      expect(ENGINE[c.code].name).toBe(c.name);
      expect(ENGINE[c.code].pageSize).toBe(c.pageSize);
    }
    expect(parseCountry('india')).toBe(engineParse('india'));
  });

  it('is read from the environment on the server', () => {
    vi.stubEnv('COUNTRY_CODE', 'IN');
    expect(serverCountry().code).toBe('IN');
    vi.stubEnv('COUNTRY_CODE', '');
    expect(serverCountry().code).toBe('US');
  });
});

describe('the India site', () => {
  it('opens every new matter in India with Indian defaults', () => {
    setCountry('IN');
    const d = emptyDraft();
    expect(d.region).toBe('IN');
    expect(d.ai.residency).toBe('India');
    expect(d.ai.permitted_uses.join(' ')).not.toMatch(/attorney/i);
    expect(jurisdictionSuggestions()).toContain('Maharashtra');
    expect(jurisdictionSuggestions()).not.toContain('Delaware');
    expect(practices()).toContain('Insolvency (IBC)');
    expect(lawyerWord()).toBe('lawyer');
  });

  it('the US site keeps the US defaults', () => {
    setCountry('US');
    const d = emptyDraft();
    expect(d.region).toBe('US');
    expect(d.ai.residency).toBe('United States');
    expect(jurisdictionSuggestions()).toContain('Delaware');
    expect(jurisdictionSuggestions()).not.toContain('India');
    expect(lawyerWord(true)).toBe('Attorney');
    expect(country().caseLaw.name).toBe('CourtListener');
  });

  it('explains honestly where an India matter is processed', () => {
    setCountry('IN');
    const d = emptyDraft();
    const usFirm = { settings: { model_policy: { processing_region: 'US' } } } as any;
    expect(explainPolicy(d, usFirm).map((c) => c.title)).toContain('Processed in the United States');
    const inFirm = { settings: { model_policy: { processing_region: 'IN' } } } as any;
    expect(explainPolicy(d, inFirm).find((c) => c.title === 'Processed in India')?.tone).toBe('ok');
    const single = { settings: { model_policy: { processing_region: 'US' }, residency: { region: 'IN', single_region: true } } } as any;
    expect(explainPolicy(d, single).some((c) => c.tone === 'blocked')).toBe(true);
  });

  it('names the case law service from the link', () => {
    expect(sourceName('https://indiankanoon.org/doc/1234/')).toBe('Indian Kanoon');
    expect(sourceName('https://www.courtlistener.com/opinion/1/x/')).toBe('CourtListener');
    expect(sourceName(undefined)).toBe('Source');
  });

  it('voice speaks as the India site and cannot change the region', () => {
    expect(VOICE_FORM_FIELDS).not.toContain('region' as any);
    expect(voiceLanguagesFor('IN')).toContain('en-IN');
    expect(voiceLanguagesFor('US')).not.toContain('en-IN');
    expect(autoHints('IN')[0]).toBe('en-IN');
    const base = { name: 'Asha', role: 'partner', firm: 'Iyer & Co', today: '2026-09-30', page: 'Today', language: 'auto' as const };
    expect(voiceInstruction({ ...base, country: 'IN' })).toMatch(/India site/);
    expect(voiceInstruction({ ...base, country: 'US' })).not.toMatch(/India site/);
  });
});
