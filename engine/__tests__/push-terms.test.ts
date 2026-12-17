// Push notices say "cases" on the India site and "matters" on the US site.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/pb.js', () => ({ db: async () => ({}) }));

async function load(code: 'US' | 'IN') {
  vi.resetModules();
  vi.stubEnv('COUNTRY_CODE', code);
  return import('../src/workflow/push.js');
}

afterEach(() => vi.unstubAllEnvs());

const ids = { matter: 'm1', record: 'r1' };

describe('push wording by country', () => {
  it('India: cause-list notices count cases', async () => {
    const { buildPayload } = await load('IN');
    const listed = buildPayload('causelist', ids, { showMatter: false, detail: 'listed', count: 3, day: 'tomorrow' });
    expect(listed.title).toBe('Your cases are listed tomorrow');
    expect(listed.body).toBe('3 of your cases are listed tomorrow');
    expect(buildPayload('causelist', ids, { showMatter: false, detail: 'listed', count: 1 }).body).toBe('1 of your cases is listed tomorrow');
    expect(buildPayload('closing_followup', ids, { showMatter: false }).title).toBe('A follow-up on a closed case needs you');
  });

  it('India: hearing and other notices never say matter', async () => {
    const { buildPayload } = await load('IN');
    const kinds = ['approval', 'lisa_reply', 'plan_step', 'deadline', 'lead', 'browser', 'conversation_ready', 'causelist', 'client_call', 'hearing_update', 'causelist_confirm', 'ack_needed', 'closing_followup'] as const;
    for (const k of kinds) {
      for (const detail of [undefined, 'evening', 'morning', 'listed', 'changed'] as const) {
        for (const count of [0, 1, 4]) {
          const p = buildPayload(k, ids, { showMatter: false, detail, count });
          expect(`${p.title} ${p.body}`, `${k}/${detail}/${count}`).not.toMatch(/\bmatters?\b/i);
        }
      }
    }
    expect(buildPayload('hearing_update', ids, { showMatter: false, detail: 'evening', count: 2 }).title).toBe('2 hearings today: add what happened');
  });

  it('US: matters', async () => {
    const { buildPayload } = await load('US');
    expect(buildPayload('causelist', ids, { showMatter: false, detail: 'listed', count: 2 }).title).toBe('Your matters are listed tomorrow');
    expect(buildPayload('causelist', ids, { showMatter: false, detail: 'listed', count: 2 }).body).toBe('2 of your matters are listed tomorrow');
    expect(buildPayload('closing_followup', ids, { showMatter: false }).title).toBe('A follow-up on a closed matter needs you');
  });

  it('India: Nyaya Setu is told to say case in every model call', async () => {
    vi.resetModules();
    vi.stubEnv('COUNTRY_CODE', 'IN');
    const { COUNTRY } = await import('../src/country.js');
    expect(COUNTRY.rule).toMatch(/call a matter a "case" in everything you say or write/);
    expect(COUNTRY.rule).not.toContain('\u2014');
    vi.stubEnv('COUNTRY_CODE', 'US');
    vi.resetModules();
    expect((await import('../src/country.js')).COUNTRY.rule).toBe('');
  });
});
