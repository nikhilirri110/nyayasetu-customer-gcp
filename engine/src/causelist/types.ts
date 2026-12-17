export type CourtCode = 'TSHC' | 'APHC';

/** A court hall's list for the day, as offered by the site's court selector. */
export interface CourtHall { code: string; name: string }

/** One listed case, as printed (text kept as published). */
export interface CauseListItem {
  court: CourtCode;
  date: string;                // YYYY-MM-DD
  courtHall: string;           // "COURT NO. 3"
  itemNo: string;              // serial number, "12" or "1.1"
  caseNumber: string;          // as printed, "WP/1234/2026"
  caseDetails: string[];       // the case and its applications
  bench: string[];             // "THE HONOURABLE SRI JUSTICE ..."
  heading: string;             // the list, "DAILY LIST", "(DAILY LIST)", "MOTION LIST"
  section: string;             // "FOR ADMISSION"
  hearing: string;             // "To be heard on ... (AT 10:30 AM - HYBRID MODE) ..."
  petitioner: string;
  respondent: string;
  petAdvocates: string[];
  resAdvocates: string[];
  district: string;
  connectedGroup: string;      // APHC "1.1 along with 1", else ''
  sourceSha256: string;        // the page it came from
}

export interface HallList { items: CauseListItem[]; sha256: string; fetchedAt: string }

export interface CourtProvider {
  code: CourtCode;
  name: string;
  /** The public page a person opens to check or refresh the list. */
  site: string;
  /** Dates with a published daily list, newest first as the site gives them. */
  listDates(): Promise<string[]>;
  listHalls(date: string): Promise<CourtHall[]>;
  fetchHall(date: string, hall: CourtHall): Promise<HallList>;
}
