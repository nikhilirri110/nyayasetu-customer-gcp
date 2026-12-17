// Andhra Pradesh High Court daily cause lists (aphc.gov.in/Hcdbs), ported
// from scripts/aphc-cause-list.mjs. Strict like the Telangana parser: an
// unknown page throws instead of returning an empty list.
import { load, type CheerioAPI } from 'cheerio';
import { blockedOr, clean, createGate, ExtractionError, fetchOnce, sha256, upstreamDate, validateDate } from './fetcher.js';
import type { CauseListItem, CourtHall, CourtProvider, HallList } from './types.js';

export const APHC_BASE = 'https://aphc.gov.in/Hcdbs/';
export const APHC_PAGE = `${APHC_BASE}search.action`;

function lines($: CheerioAPI, cell: any): string[] {
  const copy = $(cell).clone();
  copy.find('br').replaceWith('\n');
  return copy.text().split('\n').map(clean).filter(Boolean);
}

export function parseDates(text: string): string[] {
  const body = text.trim();
  if (body === '0') return [];
  if (!/^\d{2}-\d{2}-\d{4}(?:@\d{2}-\d{2}-\d{4})*$/.test(body)) return blockedOr(new ExtractionError('Unexpected APHC date response'), text);
  try {
    return [...new Set(body.split('@').map((d) => validateDate(d.split('-').reverse().join('-'))))];
  } catch {
    throw new ExtractionError('APHC returned an invalid date');
  }
}

export function parseCourts(text: string): CourtHall[] {
  const body = text.trim();
  try {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body)) throw new Error('Not Base64');
    const data = JSON.parse(Buffer.from(body, 'base64').toString('utf8'));
    if (!Array.isArray(data) || data.some((r: any) => !/^[1-9]\d*$/.test(r?.court_code) || typeof r?.court_name !== 'string')) throw new Error('Unexpected schema');
    return data.map((r: any) => ({ code: String(r.court_code), name: String(r.court_name) }));
  } catch {
    return blockedOr(new ExtractionError('Unexpected APHC court response (expected Base64 JSON)'), text);
  }
}

interface Context { courtName: string; judges: string[]; hearing: string; heading: string }

export function parseCauseList(html: string, { date, court, sourceSha256 = '' }: { date: string; court: string; sourceSha256?: string }): CauseListItem[] {
  const $ = load(html);
  const tables = $('table[id="clisttable"]');
  if (!tables.length || $('input[name="listdate"]').first().val() !== upstreamDate(date) || $('input[name="causelisttype"]').first().val() !== 'D') {
    return blockedOr(new ExtractionError('APHC result is missing the expected daily list/date'), html);
  }
  const items: CauseListItem[] = [];
  let ctx: Context | null = null;
  let section = '';
  let group = '';
  for (const row of tables.find('tr').toArray()) {
    const cells = $(row).children('td');
    const header = $(row).children('th');
    if (header.length === 1) {
      const title = clean(header.text());
      if (!title) continue;
      if (/^COURT NO\./i.test(title)) {
        ctx = { courtName: title, judges: [], hearing: '', heading: '' };
        section = '';
        group = '';
      } else if (/HONOURABLE/i.test(title) && ctx && !ctx.hearing) {
        ctx.judges.push(title);
      } else if (/^To be Heard/i.test(title)) {
        if (ctx) ctx.hearing = title;
      } else if (/^\(.*\)$/.test(title) && ctx && !ctx.heading) {
        ctx.heading = title;
      } else if (/along with\s+\d/i.test(title)) {
        group = title;
      } else {
        section = title;
        group = '';
      }
      continue;
    }
    // Connected-case rows sometimes omit data-label entirely: use all six columns.
    const link = cells.eq(1).find('a[onclick*="getmaincasedet"]');
    if (!cells.length || !link.length) {
      if (cells.length === 6) throw new ExtractionError('Unrecognized six-column APHC row');
      continue;
    }
    const itemNo = clean(cells.eq(0).text());
    const caseNumber = clean(link.first().text());
    if (cells.length !== 6 || !/^\d+(?:\.\d+)?$/.test(itemNo) || !caseNumber || !ctx ||
        ctx.courtName !== `COURT NO. ${court}` || !ctx.judges.length || !ctx.hearing) {
      throw new ExtractionError('Unexpected APHC case-row structure or court');
    }
    const root = itemNo.split('.')[0];
    if (group && group.match(/along with\s+(\d+)/i)?.[1] !== root) group = '';
    const parties = lines($, cells.eq(2));
    const sep = parties.findIndex((l) => /^vs\.?$/i.test(l));
    items.push({
      court: 'APHC', date, courtHall: ctx.courtName, itemNo, caseNumber, caseDetails: lines($, cells.eq(1)),
      bench: [...ctx.judges], heading: ctx.heading, section, hearing: ctx.hearing,
      petitioner: sep >= 0 ? parties.slice(0, sep).join(' ') : parties.join(' '),
      respondent: sep >= 0 ? parties.slice(sep + 1).join(' ') : '',
      petAdvocates: lines($, cells.eq(3)), resAdvocates: lines($, cells.eq(4)),
      district: clean(cells.eq(5).text()), connectedGroup: group, sourceSha256,
    });
  }
  if (!items.length) throw new ExtractionError('APHC returned no recognizable cases; check the source');
  return items;
}

const gate = createGate();

async function request(path: string, form?: Record<string, string>): Promise<{ text: string; sha256: string; fetchedAt: string }> {
  const r = await fetchOnce(gate, 'APHC', new URL(path, APHC_BASE), { body: form ? new URLSearchParams(form) : undefined });
  if (r.status < 200 || r.status >= 300) throw new ExtractionError(`APHC returned HTTP ${r.status}`);
  const charset = r.headers.get('content-type')?.match(/charset=([^;\s]+)/i)?.[1] ?? 'utf-8';
  let text: string;
  try { text = new TextDecoder(charset).decode(r.bytes); } catch { text = r.bytes.toString('utf8'); }
  return { text, sha256: sha256(r.bytes), fetchedAt: r.fetchedAt };
}

export const aphc: CourtProvider = {
  code: 'APHC',
  name: 'High Court of Andhra Pradesh',
  site: APHC_PAGE,
  async listDates() {
    return parseDates((await request('getdates.jsp?listtype=D')).text);
  },
  async listHalls(date: string) {
    const q = new URLSearchParams({ listtype1: 'D', listdate1: upstreamDate(date) });
    return parseCourts((await request(`courtlist.jsp?${q}`)).text);
  },
  async fetchHall(date: string, hall: CourtHall): Promise<HallList> {
    const r = await request('searchtype.action', { causelisttype: 'D', listdate: upstreamDate(date), caset: 'courtsearch', court: hall.code });
    return { items: parseCauseList(r.text, { date, court: hall.code, sourceSha256: r.sha256 }), sha256: r.sha256, fetchedAt: r.fetchedAt };
  },
};
