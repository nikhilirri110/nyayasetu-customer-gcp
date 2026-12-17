/**
 * Matter cost attribution — what the firm can bill back.
 *
 * Firms buy AI out of an overhead budget and then cannot tell a client what
 * their matter consumed. That is a real commercial problem and nobody in this
 * market has solved it well, even though the data has been sitting in
 * `agent_runs.cost` the whole time. Attributing spend to a MATTER (and through
 * it to a client and a practice group) turns an unrecoverable cost into a
 * disbursement the firm can decide to recover.
 *
 * The rollup is computed from `agent_runs` rather than the `usage_periods`
 * ledger because only runs carry `case_id`. The two agree in total: billRunCost
 * writes the same figure to both.
 *
 * Every figure crossing this boundary goes through `customerVisibleUsage`, the
 * same markup the sidebar meter and the mobile usage endpoint apply. A billback
 * report that disagreed with the meter would be worse than no report.
 */
import type PocketBase from 'pocketbase';
import { customerVisibleUsage } from '@/lib/billing/usage-display';
import { terms } from '@/lib/os/country';

export interface MatterCost {
  caseId: string;
  caseName: string;
  clientName?: string;
  clientMatterNumber?: string;
  practiceGroup?: string;
  /** Customer-visible spend for the period, 2dp. */
  cost: number;
  runs: number;
  /** Distinct fee-earners who ran something on this matter. */
  people: number;
  lastRun?: string;
}

export interface BillbackReport {
  period: string;
  from: string;
  to: string;
  totalCost: number;
  /** Spend on runs with no case attached (general research, drafting outside a matter). */
  unattributedCost: number;
  matters: MatterCost[];
  byPracticeGroup: { practiceGroup: string; cost: number; runs: number }[];
  byPerson: { userId: string; name: string; email: string; cost: number; runs: number }[];
}

const round2 = (v: number) => Math.round(v * 100) / 100;

interface RunRow {
  id: string;
  case_id?: string;
  user_id?: string;
  cost?: number;
  practice_group?: string;
  created: string;
}

/**
 * Month bounds as ISO strings PocketBase will compare correctly.
 *
 * PocketBase compares date fields lexically against `YYYY-MM-DD HH:MM:SS`, so a
 * JavaScript ISO string with its `T` and `Z` sorts wrong at the boundary. Build
 * the shape it actually stores.
 */
export function periodBounds(periodKey: string): { from: string; to: string } {
  const [year, month] = periodKey.split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));
  const fmt = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
  return { from: fmt(start), to: fmt(end) };
}

/**
 * Build the firm's billback report for one calendar month.
 *
 * `admin` must be the superuser client: this crosses every matter in the firm,
 * including ones the calling administrator is not a member of. That is
 * intentional and is exactly why the route in front of it is admin-only.
 */
export async function buildBillbackReport(
  admin: PocketBase,
  orgId: string,
  periodKey: string,
): Promise<BillbackReport> {
  const { from, to } = periodBounds(periodKey);

  const runs = (await admin
    .collection('agent_runs')
    .getFullList({
      filter: admin.filter('org_id = {:orgId} && created >= {:from} && created < {:to}', {
        orgId,
        from,
        to,
      }),
      fields: 'id,case_id,user_id,cost,practice_group,created',
      sort: '-created',
    })
    .catch(() => [])) as unknown as RunRow[];

  const byCase = new Map<string, { cost: number; runs: number; people: Set<string>; last: string }>();
  const byGroup = new Map<string, { cost: number; runs: number }>();
  const byUser = new Map<string, { cost: number; runs: number }>();
  let total = 0;
  let unattributed = 0;

  for (const run of runs) {
    const cost = Number(run.cost) || 0;
    total += cost;

    if (run.case_id) {
      const entry = byCase.get(run.case_id) ?? { cost: 0, runs: 0, people: new Set<string>(), last: run.created };
      entry.cost += cost;
      entry.runs += 1;
      if (run.user_id) entry.people.add(run.user_id);
      if (run.created > entry.last) entry.last = run.created;
      byCase.set(run.case_id, entry);
    } else {
      unattributed += cost;
    }

    const group = run.practice_group || 'Unassigned';
    const g = byGroup.get(group) ?? { cost: 0, runs: 0 };
    g.cost += cost;
    g.runs += 1;
    byGroup.set(group, g);

    if (run.user_id) {
      const u = byUser.get(run.user_id) ?? { cost: 0, runs: 0 };
      u.cost += cost;
      u.runs += 1;
      byUser.set(run.user_id, u);
    }
  }

  const [caseRecords, userRecords] = await Promise.all([
    fetchByIds(admin, 'cases', [...byCase.keys()], 'id,name,clientName,client_matter_number,practice_group'),
    fetchByIds(admin, 'users', [...byUser.keys()], 'id,name,email'),
  ]);

  const matters: MatterCost[] = [...byCase.entries()]
    .map(([caseId, entry]) => {
      const record = caseRecords.get(caseId) as Record<string, unknown> | undefined;
      return {
        caseId,
        caseName: (record?.name as string) || `Unknown ${terms().matter}`,
        clientName: (record?.clientName as string) || undefined,
        clientMatterNumber: (record?.client_matter_number as string) || undefined,
        practiceGroup: (record?.practice_group as string) || undefined,
        cost: round2(customerVisibleUsage(entry.cost)),
        runs: entry.runs,
        people: entry.people.size,
        lastRun: entry.last,
      };
    })
    .sort((a, b) => b.cost - a.cost);

  return {
    period: periodKey,
    from,
    to,
    totalCost: round2(customerVisibleUsage(total)),
    unattributedCost: round2(customerVisibleUsage(unattributed)),
    matters,
    byPracticeGroup: [...byGroup.entries()]
      .map(([practiceGroup, v]) => ({
        practiceGroup,
        cost: round2(customerVisibleUsage(v.cost)),
        runs: v.runs,
      }))
      .sort((a, b) => b.cost - a.cost),
    byPerson: [...byUser.entries()]
      .map(([userId, v]) => {
        const record = userRecords.get(userId) as Record<string, unknown> | undefined;
        return {
          userId,
          name: (record?.name as string) || '',
          email: (record?.email as string) || '',
          cost: round2(customerVisibleUsage(v.cost)),
          runs: v.runs,
        };
      })
      .sort((a, b) => b.cost - a.cost),
  };
}

/** Chunked id lookup — PocketBase rejects a filter string over ~3.5k characters. */
async function fetchByIds(
  admin: PocketBase,
  collection: string,
  ids: string[],
  fields: string,
): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  for (let i = 0; i < ids.length; i += 40) {
    const params: Record<string, string> = {};
    const clause = ids
      .slice(i, i + 40)
      .map((id, n) => {
        params[`id${n}`] = id;
        return `id = {:id${n}}`;
      })
      .join(' || ');
    const rows = await admin
      .collection(collection)
      .getFullList({ filter: admin.filter(clause, params), fields })
      .catch(() => []);
    for (const row of rows) out.set(row.id, row);
  }
  return out;
}

/** CSV a finance team can paste into a billing system, one row per matter. */
export function billbackCsv(report: BillbackReport): string {
  const escape = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [
    ['Period', 'Client', `Client/${terms().MatterNumber}`, terms().Matter, 'Practice group', 'AI cost (USD)', 'Runs', 'People'],
    ...report.matters.map((m) => [
      report.period,
      m.clientName ?? '',
      m.clientMatterNumber ?? '',
      m.caseName,
      m.practiceGroup ?? '',
      m.cost.toFixed(2),
      m.runs,
      m.people,
    ]),
  ];
  if (report.unattributedCost > 0) {
    rows.push([report.period, '', '', `Unattributed (no ${terms().matter})`, '', report.unattributedCost.toFixed(2), '', '']);
  }
  return rows.map((r) => r.map(escape).join(',')).join('\n');
}
