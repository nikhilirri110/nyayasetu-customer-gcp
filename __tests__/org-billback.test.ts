import { describe, expect, it } from 'vitest';
import { billbackCsv, periodBounds, type BillbackReport } from '@/lib/org/billback';

/**
 * Matter cost attribution turns an unrecoverable overhead into a disbursement a
 * firm can bill. That only holds if the numbers are right and the export is
 * clean enough to hand to a finance team, so both are asserted here.
 */

describe('periodBounds', () => {
  it('produces the space-separated shape PocketBase compares correctly', () => {
    // A JavaScript ISO string ("2026-09-01T00:00:00.000Z") sorts wrong against
    // PocketBase's stored "2026-09-01 00:00:00" at the month boundary.
    const { from, to } = periodBounds('2026-09');
    expect(from).toBe('2026-09-01 00:00:00');
    expect(to).toBe('2026-10-01 00:00:00');
    expect(from).not.toContain('T');
  });

  it('rolls over the year at December', () => {
    expect(periodBounds('2026-12')).toEqual({
      from: '2026-12-01 00:00:00',
      to: '2027-01-01 00:00:00',
    });
  });

  it('handles February without inventing a 30th', () => {
    expect(periodBounds('2027-02').to).toBe('2027-03-01 00:00:00');
  });
});

const REPORT: BillbackReport = {
  period: '2026-09',
  from: '2026-09-01 00:00:00',
  to: '2026-10-01 00:00:00',
  totalCost: 412.5,
  unattributedCost: 12.5,
  matters: [
    {
      caseId: 'c1',
      caseName: 'Acquisition of Northwind Ltd',
      clientName: 'Contoso plc',
      clientMatterNumber: '10432-006',
      practiceGroup: 'Corporate',
      cost: 300,
      runs: 42,
      people: 5,
    },
    {
      caseId: 'c2',
      caseName: 'Smith v. Jones, "the boundary dispute"',
      clientName: 'Smith, A.',
      practiceGroup: 'Litigation',
      cost: 100,
      runs: 11,
      people: 2,
    },
  ],
  byPracticeGroup: [
    { practiceGroup: 'Corporate', cost: 300, runs: 42 },
    { practiceGroup: 'Litigation', cost: 100, runs: 11 },
  ],
  byPerson: [],
};

describe('billbackCsv', () => {
  it('writes a header plus one row per matter', () => {
    const lines = billbackCsv(REPORT).split('\n');
    expect(lines[0]).toBe(
      'Period,Client,Client/Matter number,Matter,Practice group,AI cost (USD),Runs,People',
    );
    // 1 header + 2 matters + 1 unattributed line.
    expect(lines).toHaveLength(4);
  });

  it('escapes a matter name containing commas and quotes', () => {
    // A case name like 'Smith v. Jones, "the boundary dispute"' would otherwise
    // shift every subsequent column in the finance team's spreadsheet.
    const csv = billbackCsv(REPORT);
    expect(csv).toContain('"Smith v. Jones, ""the boundary dispute"""');
  });

  it('carries the client/matter number so the row maps to the billing system', () => {
    expect(billbackCsv(REPORT)).toContain('10432-006');
  });

  it('shows unattributed spend as its own line rather than hiding it', () => {
    const lines = billbackCsv(REPORT).split('\n');
    expect(lines[lines.length - 1]).toContain('Unattributed (no matter)');
    expect(lines[lines.length - 1]).toContain('12.50');
  });

  it('omits the unattributed line when everything is attached to a matter', () => {
    const csv = billbackCsv({ ...REPORT, unattributedCost: 0 });
    expect(csv).not.toContain('Unattributed');
    expect(csv.split('\n')).toHaveLength(3);
  });

  it('formats money to two decimals', () => {
    expect(billbackCsv(REPORT)).toContain(',300.00,');
  });
});
