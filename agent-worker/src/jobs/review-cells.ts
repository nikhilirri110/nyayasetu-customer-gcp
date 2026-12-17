/**
 * Pure logic for table-review extraction runs.
 *
 * buildWorkList: which cells need extracting — empty, unlocked cells of
 * configured columns, optionally scoped to specific columns/rows. Skipping
 * filled cells is what makes retries and re-runs natural resumes.
 *
 * mergeCellResults: applies extraction results onto a FRESH copy of the rows
 * (read-merge-write). A cell the user filled or locked since the work list was
 * built is left alone — user edits always win over the machine.
 */

export type ReviewColumn = {
  id: string;
  name: string;
  config?: { id?: string; label?: string; format?: string; prompt: string };
};

export type WorkItem = {
  rowId: string;
  documentId: string;
  documentName: string;
  columnId: string;
  prompt: string;
  format?: string;
};

export type CellResult = { rowId: string; columnId: string; value: string; citation: string };

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

export function buildWorkList(
  rows: any[],
  columns: ReviewColumn[],
  columnIds?: string[],
  rowIds?: string[],
): WorkItem[] {
  const wantedCols = columns.filter(
    (c) => c?.config?.prompt && (!columnIds?.length || columnIds.includes(c.id)),
  );
  const items: WorkItem[] = [];
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.documentId) continue;
    if (rowIds?.length && !rowIds.includes(row.id)) continue;
    for (const col of wantedCols) {
      if (!isEmpty(row[col.id])) continue;
      const meta = row[`_meta_${col.id}`];
      if (meta && typeof meta === 'object' && (meta as any).locked) continue;
      items.push({
        rowId: row.id,
        documentId: String(row.documentId),
        documentName: String(row.documentName || ''),
        columnId: col.id,
        prompt: col.config!.prompt,
        format: col.config!.format,
      });
    }
  }
  return items;
}

export function mergeCellResults(
  rows: any[],
  results: CellResult[],
): { rows: any[]; applied: number } {
  const byRow = new Map<string, CellResult[]>();
  for (const r of results) {
    const list = byRow.get(r.rowId) ?? [];
    list.push(r);
    byRow.set(r.rowId, list);
  }
  let applied = 0;
  const next = rows.map((row) => {
    const hits = row && byRow.get(row.id);
    if (!hits) return row;
    let out = row;
    for (const hit of hits) {
      const meta = (out[`_meta_${hit.columnId}`] as Record<string, unknown>) || {};
      if (!isEmpty(out[hit.columnId]) || meta.locked) continue;
      out = {
        ...out,
        [hit.columnId]: hit.value,
        [`_meta_${hit.columnId}`]: { ...meta, citation: hit.citation },
      };
      applied++;
    }
    return out;
  });
  return { rows: next, applied };
}
