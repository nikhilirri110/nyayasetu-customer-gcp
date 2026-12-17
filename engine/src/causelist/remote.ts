// Nyaya Setu: a court provider that reads through the shared cause-list reader
// (src/causelist-server.ts) instead of from the court. Every firm engine on the
// server uses it, so the courts see one reader, not one per firm.
import { BlockedError, ExtractionError } from './fetcher.js';
import type { CourtCode, CourtHall, CourtProvider, HallList } from './types.js';

const NAMES: Record<CourtCode, { name: string; site: string }> = {
  TSHC: { name: 'High Court for the State of Telangana', site: 'https://causelist.tshc.gov.in/' },
  APHC: { name: 'High Court of Andhra Pradesh', site: 'https://aphc.gov.in/Hcdbs/' },
};

export function remoteProvider(code: CourtCode, base: string, info = NAMES[code]): CourtProvider & { site: string } {
  const root = base.replace(/\/+$/, '');
  let site = info.site;
  async function call<T>(path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${root}/causelist/${code}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10 * 60_000),
      });
    } catch (e: any) {
      throw new ExtractionError(`Shared cause-list reader unreachable (${String(e?.name || 'Error')})`);
    }
    const data: any = await res.json().catch(() => ({}));
    if (res.headers.get('x-court-site')) site = res.headers.get('x-court-site')!;
    if (!res.ok) {
      if (data?.blocked) throw new BlockedError(String(data.error || 'The court site showed a captcha or a block page'));
      throw new ExtractionError(String(data?.error || `Shared cause-list reader answered ${res.status}`), res.status);
    }
    return data as T;
  }
  return {
    code, name: info.name,
    get site() { return site; },
    listDates: () => call<string[]>('/dates'),
    listHalls: (date: string) => call<CourtHall[]>(`/${encodeURIComponent(date)}/halls`),
    fetchHall: (date: string, hall: CourtHall) => call<HallList>(`/${encodeURIComponent(date)}/hall`, hall),
  };
}
