// The court parsers on real pages (fetched 2026-10-19, trimmed to a few rows)
// and on synthetic pages from the original scripts' tests; the HTTP layer's
// cookie flow, captcha/block detection, size cap and one-request-a-second gate.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tshcMod from '../src/causelist/tshc.js';
import * as aphcMod from '../src/causelist/aphc.js';
import { BlockedError, createGate, ExtractionError, timing } from '../src/causelist/fetcher.js';
import { fetchCourtDay } from '../src/causelist/index.js';
import type { CourtProvider } from '../src/causelist/types.js';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/causelist/${name}`, import.meta.url), 'utf8');
const TSHC_REAL = fixture('tshc-2026-10-16-court-30.html');
const APHC_REAL = fixture('aphc-2026-10-17-court-3.html');

describe('Telangana High Court parser', () => {
  it('reads a real court page: hall, items, bench, list headings, parties and advocates', () => {
    const items = tshcMod.parseCauseList(TSHC_REAL, { date: '2026-10-16', court: '30', sourceSha256: 'abc' });
    expect(items).toHaveLength(6);
    const [first] = items;
    expect(first).toMatchObject({
      court: 'TSHC', date: '2026-10-16', courtHall: 'COURT NO. 30', itemNo: '1', caseNumber: 'CRLP/17266/2026',
      bench: ['THE HONOURABLE SRI JUSTICE J SREENIVAS RAO'], heading: 'MOTION LIST', section: 'FOR ADMISSION',
      petitioner: 'RATHLAVATH SRINU', respondent: 'THE STATE OF TELANGANA', petAdvocates: ['SHAIK SHAREEF'], district: 'RANGA REDDY', sourceSha256: 'abc',
    });
    expect(first.hearing).toMatch(/^To be heard on Friday the 16th day of October 2026\(AT 10:30 AM - HYBRID MODE\)/);
    expect(first.hearing).toContain('https://tshc.vconsol.com/');
    expect(first.caseDetails).toEqual(['CRLP/17266/2026', 'IA 1/2026(Stay Petition)']);
    // The second bench table of the same hall: an adjourned list, its own heading.
    expect(items[3]).toMatchObject({ itemNo: '90', heading: 'ADJOURNED MOTION LIST-I', section: 'ADMISSION' });
    expect(items[4].resAdvocates).toEqual(['PUBLIC PROSECUTOR', 'MIR UMAR KHAN (R2)']);
  });

  it('reads a hall whose lists are headed BAIL PETITIONS and FOR ORDERS (COURT NO. 22 and 31 were skipped on 2026-10-16)', () => {
    const items = tshcMod.parseCauseList(fixture('tshc-2026-10-16-court-22-bail-petitions.html'), { date: '2026-10-16', court: '22' });
    expect(items).toHaveLength(6);
    expect(items[0]).toMatchObject({ courtHall: 'COURT NO. 22', heading: 'BAIL PETITIONS', caseNumber: 'CRLP/17266/2026' });
    expect(items[3]).toMatchObject({ heading: 'FOR ORDERS (PART HEARD)', section: 'ADMISSION' });
  });

  it('a bench printed without HONOURABLE is still read as the bench', () => {
    const items = tshcMod.parseCauseList(TSHC_REAL.replace(/THE HONOURABLE SRI JUSTICE J SREENIVAS RAO/g, 'REGISTRAR (JUDICIAL)'), { date: '2026-10-16', court: '30' });
    expect(items[0].bench).toEqual(['REGISTRAR (JUDICIAL)']);
  });

  it('accepts DAILY, MOTION and ADJOURNED list headings, and any other heading the court writes', () => {
    expect(() => tshcMod.parseCauseList(TSHC_REAL.replace('MOTION LIST</div>', 'DAILY LIST-1</div>'), { date: '2026-10-16', court: '30' })).not.toThrow();
    // Headings are the court's own words: any of them is taken (structure stays strict).
    expect(tshcMod.parseCauseList(TSHC_REAL.replace('>MOTION LIST</div>', '>Lunch break</div>'), { date: '2026-10-16', court: '30' })[0].heading).toBe('Lunch break');
  });

  it('fails visibly on another court, another date, a missing table or a changed row', () => {
    expect(() => tshcMod.parseCauseList(TSHC_REAL, { date: '2026-10-15', court: '30' })).toThrow(/different court\/date/);
    expect(() => tshcMod.parseCauseList(TSHC_REAL, { date: '2026-10-16', court: '3' })).toThrow(/different court\/date/);
    expect(() => tshcMod.parseCauseList('<html>Session expired</html>', { date: '2026-10-16', court: '30' })).toThrow(/tables are missing/);
    expect(() => tshcMod.parseCauseList(TSHC_REAL.replace('<span>1</span>', '<span>?</span>'), { date: '2026-10-16', court: '30' })).toThrow(/case-row/);
  });

  it('turns a captcha page into a BlockedError, not a parse failure', () => {
    expect(() => tshcMod.parseCauseList('<html><img src="/captcha.jpg"> Enter the captcha</html>', { date: '2026-10-16', court: '30' })).toThrow(BlockedError);
    expect(() => tshcMod.parseDates('<form>Please solve the CAPTCHA</form>')).toThrow(BlockedError);
  });

  it('reads the date and court selectors', () => {
    expect(tshcMod.parseDates('<select name="selectedDate"><option value="16-10-2026">x</option><option value="15-10-2026">y</option></select>')).toEqual(['2026-10-16', '2026-10-15']);
    expect(() => tshcMod.parseDates('<select name="selectedDate"><option value="31-02-2026">x</option></select>')).toThrow();
    const courts = '<input name="listDate" value="16-10-2026"><select name="court"><option value="">Select</option><option value="COURT NO. 1">COURT NO. 1</option></select>';
    expect(tshcMod.parseCourts(courts, '2026-10-16')).toEqual([{ code: '1', name: 'COURT NO. 1' }]);
    expect(() => tshcMod.parseCourts(courts, '2026-10-15')).toThrow();
  });
});

describe('Andhra Pradesh High Court parser', () => {
  it('reads a real court page with connected cases', () => {
    const items = aphcMod.parseCauseList(APHC_REAL, { date: '2026-10-17', court: '3' });
    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({
      court: 'APHC', courtHall: 'COURT NO. 3', itemNo: '1', caseNumber: 'WP/12675/2019', heading: '(DAILY LIST)',
      section: 'FOR PRONOUNCEMENT OF ORDERS', bench: ['THE HONOURABLE SMT JUSTICE KIRANMAYEE MANDAVA'],
      petitioner: 'GANTA APPANNA', respondent: 'THE STATE OF ANDHRA PRADESH', petAdvocates: ['KRISHNA RAO MODHALAVALASA', 'SRIMAN'], district: 'VIZIANAGARAM',
    });
    expect(items[0].hearing).toMatch(/^To be Heard on Saturday The 17th day of October 2026/);
    expect(items[1]).toMatchObject({ itemNo: '1.1', connectedGroup: '1.1 ,1.2 ,1.3 along with 1' });
  });

  it('rejects another date or court and pages that are not a daily list', () => {
    expect(() => aphcMod.parseCauseList(APHC_REAL, { date: '2026-10-16', court: '3' })).toThrow(ExtractionError);
    expect(() => aphcMod.parseCauseList(APHC_REAL, { date: '2026-10-17', court: '4' })).toThrow(/court/);
    expect(() => aphcMod.parseCauseList('<html>Session expired</html>', { date: '2026-10-17', court: '3' })).toThrow(ExtractionError);
  });

  it('reads dates and Base64 court lists, and spots a block page', () => {
    expect(aphcMod.parseDates('\r\n17-10-2026@16-10-2026\r\n')).toEqual(['2026-10-17', '2026-10-16']);
    expect(aphcMod.parseDates('0')).toEqual([]);
    expect(() => aphcMod.parseDates('<html>maintenance</html>')).toThrow(ExtractionError);
    expect(() => aphcMod.parseDates('<html>Access Denied</html>')).toThrow(BlockedError);
    const encoded = Buffer.from('[{"court_code":"3","court_name":"COURT NO. 3"}]').toString('base64');
    expect(aphcMod.parseCourts(encoded)).toEqual([{ code: '3', name: 'COURT NO. 3' }]);
    expect(() => aphcMod.parseCourts(Buffer.from('[{}]').toString('base64'))).toThrow(ExtractionError);
  });
});

describe('HTTP', () => {
  const saved = { ...timing };
  beforeEach(() => { timing.spacingMs = 0; });
  afterEach(() => { Object.assign(timing, saved); vi.unstubAllGlobals(); });

  it('TSHC follows the court form redirect with its session cookie and reads the hall list', async () => {
    const calls: { path: string; method: string; cookie?: string; body?: URLSearchParams }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: URL, init: any) => {
      const path = new URL(url).pathname;
      calls.push({ path, method: init.method, cookie: init.headers.Cookie, body: init.body });
      expect(init.headers['User-Agent']).toMatch(/CouncilGPT/);
      expect(init.signal).toBeInstanceOf(AbortSignal);
      if (path === '/courtCauseList' && init.method === 'POST') return new Response(null, { status: 302, headers: { Location: '/courtCauseList', 'Set-Cookie': 'JSESSIONID=s1; Path=/; HttpOnly' } });
      if (path === '/courtCauseList') return new Response('<input name="listDate" value="16-10-2026"><select name="court"><option value="COURT NO. 30">COURT NO. 30</option></select>');
      return new Response(TSHC_REAL);
    }));
    const halls = await tshcMod.tshc.listHalls('2026-10-16');
    expect(halls).toEqual([{ code: '30', name: 'COURT NO. 30' }]);
    expect(calls[1]).toMatchObject({ path: '/courtCauseList', method: 'GET', cookie: 'JSESSIONID=s1' });
    const list = await tshcMod.tshc.fetchHall('2026-10-16', halls[0]);
    expect(calls[2].body?.get('court')).toBe('COURT NO. 30');
    expect(calls[2].body?.get('listDate')).toBe('16-10-2026');
    expect(list.items).toHaveLength(6);
    expect(list.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(list.items[0].sourceSha256).toBe(list.sha256);
  });

  it('a 403 or 429 is a block, and a body over 8 MiB is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 429 })));
    await expect(aphcMod.aphc.listDates()).rejects.toBeInstanceOf(BlockedError);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(8 * 1024 * 1024 + 10))));
    await expect(aphcMod.aphc.listDates()).rejects.toThrow(/8 MiB/);
  });

  it('spaces the starts of a site\'s requests by the gate interval', async () => {
    timing.spacingMs = 40;
    const gate = createGate();
    const starts: number[] = [];
    await Promise.all([1, 2, 3].map(() => gate(async () => { starts.push(Date.now()); })));
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(35);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(35);
    expect(saved.spacingMs).toBe(1000);
    expect(saved.timeoutMs).toBe(25_000);
  });
});

describe('fetchCourtDay', () => {
  const item = (hall: string) => ({ court: 'TSHC' as const, date: '2026-10-16', courtHall: hall, itemNo: '1', caseNumber: 'WP/1/2026', caseDetails: [], bench: ['J'], heading: 'DAILY LIST', section: '', hearing: '', petitioner: '', respondent: '', petAdvocates: [], resAdvocates: [], district: '', connectedGroup: '', sourceSha256: '' });
  const provider = (fetchHall: CourtProvider['fetchHall']): CourtProvider => ({ code: 'TSHC', name: 'T', site: 'https://x/', listDates: async () => [], listHalls: async () => [{ code: '1', name: 'COURT NO. 1' }, { code: '2', name: 'COURT NO. 2' }], fetchHall });

  it('keeps the halls it could read and notes the rest', async () => {
    const day = await fetchCourtDay(provider(async (_d, h) => { if (h.code === '2') throw new ExtractionError('changed page'); return { items: [item(h.name)], sha256: 's', fetchedAt: '' }; }), '2026-10-16');
    expect(day.status).toBe('ok');
    expect(day.hallsOk).toEqual(['COURT NO. 1']);
    expect(day.error).toMatch(/1 of 2 halls not read/);
  });

  it('stops at a captcha', async () => {
    const seen: string[] = [];
    const day = await fetchCourtDay(provider(async (_d, h) => { seen.push(h.code); throw new BlockedError('captcha'); }), '2026-10-16');
    expect(day.status).toBe('captcha');
    expect(seen).toEqual(['1']);
  });
});
