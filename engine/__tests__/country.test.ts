// COUNTRY_CODE switches the engine between the US and India sites.
import { describe, it, expect, afterEach, vi } from 'vitest';

async function load(code: string) {
  vi.resetModules();
  vi.stubEnv('COUNTRY_CODE', code);
  return {
    country: (await import('../src/country.js')).COUNTRY,
    research: await import('../src/capabilities/research.js'),
    registry: await import('../src/registry.js'),
  };
}

afterEach(() => vi.unstubAllEnvs());

describe('engine country', () => {
  it('US adds nothing to prompts and searches CourtListener', async () => {
    const { country, research, registry } = await load('US');
    expect(country.code).toBe('US');
    expect(country.rule).toBe('');
    expect(country.a).toBe('a US');
    expect(research.CASE_LAW.name).toBe('CourtListener');
    expect(registry.CAP['research.authority'].description).toMatch(/CourtListener/);
  });

  it('India applies Indian law and searches Indian Kanoon', async () => {
    const { country, research, registry } = await load('IN');
    expect(country.code).toBe('IN');
    expect(country.rule).toMatch(/Bharatiya Nyaya Sanhita/);
    expect(country.rule).toMatch(/rupees/);
    expect(country.rule).not.toContain('—');
    expect(country.pageSize).toBe('a4');
    expect(country.awsRegions.test('ap-south-1')).toBe(true);
    expect(research.CASE_LAW.name).toBe('Indian Kanoon');
    expect(registry.CAP['research.authority'].description).toMatch(/Indian Kanoon/);
  });

  it('India without a key attaches nothing instead of citing from memory', async () => {
    vi.stubEnv('INDIAN_KANOON_API_KEY', '');
    const { research } = await load('IN');
    expect(research.CASE_LAW.unavailable()).toMatch(/not configured/);
  });

  it('a bad code stops the engine', async () => {
    await expect(load('UK')).rejects.toThrow(/not supported/);
  });
});
