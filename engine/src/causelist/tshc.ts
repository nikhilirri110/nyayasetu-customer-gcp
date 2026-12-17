// Telangana High Court daily cause lists (causelist.tshc.gov.in), ported from
// scripts/tshc-cause-list.mjs. Undocumented upstream forms: the parsers are
// strict about structure (the date and court selectors, the court and date in
// each table's heading, six cells per case row, a case link per row) and throw
// when it changes, so a changed page is a failed run, never a silently empty
// list. Headings are text the court writes freely ("MOTION LIST", "BAIL
// PETITIONS", "FOR ORDERS"): any one-cell heading row is taken as the list
// heading, and the bench is whatever names the table prints.
import { load, type CheerioAPI } from 'cheerio';
import { blockedOr, clean, createGate, ExtractionError, fetchOnce, sha256, upstreamDate, validateDate } from './fetcher.js';
import type { CauseListItem, CourtHall, CourtProvider, HallList } from './types.js';

export const TSHC_BASE = 'https://causelist.tshc.gov.in/';
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// Who sits: "HONOURABLE SRI JUSTICE ...", "HON'BLE ...", or a registrar's court.
const BENCH = /HONOU?RABLE|HON'?BLE|JUSTICE|REGISTRAR|JUDGE/i;

function lines($: CheerioAPI, cell: any): string[] {
  const copy = $(cell).clone();
  copy.find('br').replaceWith('\n');
  copy.find('div,p').prepend('\n').append('\n');
  return copy.text().split('\n').map(clean).filter(Boolean);
}

export function parseDates(html: string): string[] {
  const $ = load(html);
  const select = $('select[name="selectedDate"]');
  if (select.length !== 1) return blockedOr(new ExtractionError('TSHC daily date selector is missing'), html);
  return [...new Set(select.find('option').toArray().map((option) => {
    const value = $(option).attr('value') ?? '';
    if (!/^\d{2}-\d{2}-\d{4}$/.test(value)) throw new ExtractionError('Unexpected TSHC date option');
    try { return validateDate(value.split('-').reverse().join('-')); } catch { throw new ExtractionError('TSHC returned an invalid date'); }
  }))];
}

export function parseCourts(html: string, date: string): CourtHall[] {
  const $ = load(html);
  const select = $('select[name="court"]');
  if (select.length !== 1 || $('input[name="listDate"]').val() !== upstreamDate(date)) {
    return blockedOr(new ExtractionError('TSHC court selector or expected date is missing'), html);
  }
  return select.find('option').toArray().filter((o) => $(o).attr('value') !== '').map((o) => {
    const value = $(o).attr('value') ?? '';
    const m = value.match(/^COURT NO\. ([1-9]\d*)$/);
    if (!m || clean($(o).text()) !== value) throw new ExtractionError('Unexpected TSHC court option');
    return { code: m[1], name: value };
  });
}

function hearingDate(text: string): string {
  const m = text.match(/\b(\d{1,2})(?:st|nd|rd|th)? day of ([A-Za-z]+) (\d{4})\b/i);
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  if (!m || month < 0) throw new ExtractionError('TSHC hearing date is unrecognized');
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function parseCauseList(html: string, { date, court, sourceSha256 = '' }: { date: string; court: string; sourceSha256?: string }): CauseListItem[] {
  validateDate(date);
  const $ = load(html);
  const tables = $('table[id="dataTable"]');
  if (!tables.length) return blockedOr(new ExtractionError('TSHC cause-list tables are missing'), html);
  const items: CauseListItem[] = [];
  for (const table of tables.toArray()) {
    const rows = $(table).find('tr').toArray();
    const head = $(rows[0]);
    const labels = head.find('div').toArray().filter((el) => !$(el).children('div').length).map((el) => clean($(el).text())).filter(Boolean);
    const courtName = labels.find((t) => /^COURT NO\./.test(t));
    const hearing = labels.find((t) => /^To be heard/i.test(t));
    if (courtName !== `COURT NO. ${court}` || !hearing || hearingDate(hearing) !== date) {
      throw new ExtractionError('TSHC returned a different court/date or an unrecognized bench heading');
    }
    // The bench as printed: the judges' lines, or else every other heading line.
    const named = labels.filter((t) => BENCH.test(t));
    const judges = named.length ? named : labels.filter((t) => t !== courtName && t !== hearing);
    let heading = '';
    let section = '';
    for (const row of rows.slice(1)) {
      const cells = $(row).children('td');
      if (cells.length === 1) {
        const stage = clean(cells.find('.stage-name').text());
        const text = clean(cells.text());
        if (stage) section = stage;
        else if (text) heading = text.slice(0, 1000);
        continue;
      }
      if (!cells.length) continue;
      const links = cells.eq(1).find('a[data-case-id]');
      const itemNo = clean(cells.eq(0).text());
      const caseNumber = clean(links.first().text());
      if (cells.length !== 6 || links.length !== 1 || !/^\d+(?:\.\d+)?$/.test(itemNo) ||
          !caseNumber || caseNumber !== clean(links.first().attr('data-case-id') ?? '') || !heading) {
        throw new ExtractionError('Unexpected TSHC case-row structure');
      }
      const parties = lines($, cells.eq(2));
      const sep = parties.findIndex((l) => /^vs\.?$/i.test(l));
      const districtCell = cells.eq(5).clone();
      const districts = districtCell.find('div').filter((_, el) => /color\s*:\s*#1e74cf/i.test($(el).attr('style') ?? ''));
      const district = [...new Set(districts.toArray().map((el) => clean($(el).text())).filter(Boolean))].join('; ');
      items.push({
        court: 'TSHC', date, courtHall: courtName, itemNo, caseNumber, caseDetails: lines($, cells.eq(1)),
        bench: [...judges], heading, section, hearing,
        petitioner: sep >= 0 ? parties.slice(0, sep).join(' ') : parties.join(' '),
        respondent: sep >= 0 ? parties.slice(sep + 1).join(' ') : '',
        petAdvocates: lines($, cells.eq(3)), resAdvocates: lines($, cells.eq(4)),
        district, connectedGroup: '', sourceSha256,
      });
    }
  }
  if (!items.length) throw new ExtractionError('TSHC returned no recognizable cases; check the source');
  return items;
}

const gate = createGate();
const decode = (b: Buffer) => b.toString('utf8');

/** A logical request with its own session cookie, following same-site redirects (the court form redirects once). */
async function request(path: string, form?: Record<string, string>): Promise<{ text: string; sha256: string; fetchedAt: string }> {
  let cookie = '';
  let url = new URL(path, TSHC_BASE);
  let body = form ? new URLSearchParams(form) : undefined;
  for (let hop = 0; hop < 4; hop++) {
    const r = await fetchOnce(gate, 'TSHC', url, { body, headers: cookie ? { Cookie: cookie } : {} });
    const session = r.headers.getSetCookie?.().find((v) => v.startsWith('JSESSIONID='));
    if (session) cookie = session.split(';')[0];
    if ([301, 302, 303, 307, 308].includes(r.status)) {
      const location = r.headers.get('location');
      const next = location ? new URL(location, url) : null;
      if (!next || next.origin !== new URL(TSHC_BASE).origin) throw new ExtractionError('Unexpected TSHC redirect');
      url = next;
      if ([301, 302, 303].includes(r.status)) body = undefined;
      continue;
    }
    if (r.status < 200 || r.status >= 300) throw new ExtractionError(`TSHC returned HTTP ${r.status}`);
    return { text: decode(r.bytes), sha256: sha256(r.bytes), fetchedAt: r.fetchedAt };
  }
  throw new ExtractionError('Too many TSHC redirects');
}

export const tshc: CourtProvider = {
  code: 'TSHC',
  name: 'High Court for the State of Telangana',
  site: TSHC_BASE,
  async listDates() {
    return parseDates((await request('showDailyCauseList')).text);
  },
  async listHalls(date: string) {
    const d = upstreamDate(date);
    return parseCourts((await request('courtCauseList', { selectedDate: d, hiddenInput: d })).text, date);
  },
  async fetchHall(date: string, hall: CourtHall): Promise<HallList> {
    const r = await request('courtWiseView', { listDate: upstreamDate(date), court: hall.name });
    return { items: parseCauseList(r.text, { date, court: hall.code, sourceSha256: r.sha256 }), sha256: r.sha256, fetchedAt: r.fetchedAt };
  },
};
