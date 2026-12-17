// Tabular work product (consent matrix, issue register, review grid) → a flat
// table for CSV, and a formatted Excel workbook: title block, bold shaded header,
// frozen header row, filters, wrapped text and sensible column widths.
// Server-only: it pulls in `exceljs`.
import ExcelJS from 'exceljs';
import { dedash } from './format';
import { serverCountry } from './country';

export interface FlatTable { columns: { key: string; label: string }[]; rows: string[][] }

const str = (v: unknown) => dedash(v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/\[\[E:[a-z0-9]+\]\]/g, '').trim();
const yesNo = (v: unknown) => (v === true ? 'Yes' : v === false ? 'No' : '');

/** The same columns the Work page shows, flattened to strings. */
export function flattenRows(wp: { kind: string; data?: any }): FlatTable {
  const rows: any[] = Array.isArray(wp.data?.rows) ? wp.data.rows : [];
  if (wp.kind === 'consent_matrix') {
    const cols = [['n', '#'], ['counterparty', 'Counterparty'], ['agreement', 'Agreement'], ['section', 'Clause'], ['requirement', 'Requirement'], ['consent_required', 'Consent'], ['severity', 'Severity'], ['action', 'Next action'], ['status', 'Status'], ['quote', 'Source text'], ['verified', 'Quote verified']];
    return { columns: cols.map(([key, label]) => ({ key, label })), rows: rows.map((r, n) => cols.map(([k]) => (k === 'n' ? String(n + 1) : k === 'verified' ? yesNo(r.verified) : str(r[k])))) };
  }
  if (wp.kind === 'issue_register') {
    const cols = [['ref', 'Ref'], ['severity', 'Severity'], ['title', 'Issue'], ['topic', 'Topic'], ['document', 'Document'], ['section', 'Clause'], ['consent_required', 'Consent'], ['status', 'Status'], ['verified', 'Quote verified']];
    return { columns: cols.map(([key, label]) => ({ key, label })), rows: rows.map((r) => cols.map(([k]) => (k === 'verified' ? yesNo(r.verified) : k === 'status' ? str(r.status).replace(/_/g, ' ') : str(r[k])))) };
  }
  if (Array.isArray(wp.data?.columns)) {
    const cols: any[] = wp.data.columns;
    return {
      columns: [{ key: 'document', label: 'Document' }, ...cols.map((c) => ({ key: String(c.key), label: str(c.label || c.key) }))],
      rows: rows.filter((r) => !r.error).map((r) => [str(r.document), ...cols.map((c) => str(r.cells?.[c.key]?.answer) || '-')]),
    };
  }
  const first = rows[0] || {};
  const keys = Object.keys(first).filter((k) => typeof first[k] !== 'object' && k !== 'evidence' && k !== 'issue');
  return { columns: keys.map((k) => ({ key: k, label: k.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) })), rows: rows.map((r) => keys.map((k) => str(r[k]))) };
}

export function toCsv(t: FlatTable): string {
  const q = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return '﻿' + [t.columns.map((c) => q(c.label)), ...t.rows.map((r) => r.map(q))].map((r) => r.join(',')).join('\r\n');
}

export interface XlsxMeta { title: string; kindLabel: string; matterName: string; matterNumber?: string; version?: number; privileged?: boolean; final?: boolean }

export async function renderXlsx(t: FlatTable, meta: XlsxMeta): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Nyaya Setu';
  wb.lastModifiedBy = 'Nyaya Setu';
  wb.created = new Date();
  wb.title = dedash(meta.title);
  const name = dedash(meta.kindLabel).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1';
  const ws = wb.addWorksheet(name, { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 1 as ExcelJS.PaperSize, margins: { left: 0.5, right: 0.5, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 } } });
  const font = { name: 'Arial', size: 10 };
  const ncol = Math.max(1, t.columns.length);
  const legend = [meta.privileged === false ? 'CONFIDENTIAL' : `PRIVILEGED AND CONFIDENTIAL | ${serverCountry().code === 'IN' ? 'LEGAL ADVICE' : 'ATTORNEY WORK PRODUCT'}`, meta.final ? '' : 'DRAFT'].filter(Boolean).join(' | ');

  // Title block (rows 1 to 3), then the header on row 5.
  ws.getCell(1, 1).value = dedash(meta.title);
  ws.getCell(1, 1).font = { name: 'Arial', size: 14, bold: true };
  ws.getCell(2, 1).value = dedash(`${meta.matterName}${meta.matterNumber ? ` (${serverCountry().terms.matterNo} ${meta.matterNumber})` : ''} | ${meta.kindLabel}${meta.version ? ` v${meta.version}` : ''} | ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`);
  ws.getCell(2, 1).font = { ...font, color: { argb: 'FF404040' } };
  ws.getCell(3, 1).value = legend;
  ws.getCell(3, 1).font = { ...font, bold: true, color: { argb: 'FF7F1D1D' } };
  const HEAD = 5;
  const header = ws.getRow(HEAD);
  t.columns.forEach((c, i) => { header.getCell(i + 1).value = c.label; });
  header.font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } };
  header.alignment = { vertical: 'middle', wrapText: true };
  header.height = 22;
  for (let i = 1; i <= ncol; i++) {
    header.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
    header.getCell(i).border = { bottom: { style: 'thin', color: { argb: 'FF1F2937' } } };
  }
  t.rows.forEach((r, ri) => {
    const row = ws.getRow(HEAD + 1 + ri);
    r.forEach((v, i) => { row.getCell(i + 1).value = /^\d+$/.test(v) && v.length < 10 && t.columns[i]?.key === 'n' ? Number(v) : v; });
    row.font = font;
    row.alignment = { vertical: 'top', wrapText: true };
    for (let i = 1; i <= ncol; i++) {
      row.getCell(i).border = { bottom: { style: 'hair', color: { argb: 'FFBFBFBF' } } };
      if (ri % 2 === 1) row.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F7F5' } };
    }
  });

  // Width from content: short columns stay narrow, prose columns cap at 60 and wrap.
  t.columns.forEach((c, i) => {
    const lens = [c.label.length, ...t.rows.map((r) => (r[i] || '').length)];
    const p90 = lens.sort((a, b) => a - b)[Math.floor(lens.length * 0.9)] || 8;
    ws.getColumn(i + 1).width = Math.min(60, Math.max(6, Math.ceil(p90 * 1.1) + 2));
  });
  ws.views = [{ state: 'frozen', ySplit: HEAD, xSplit: 0, topLeftCell: `A${HEAD + 1}`, activeCell: `A${HEAD + 1}` }];
  if (t.rows.length) ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: HEAD + t.rows.length, column: ncol } };
  ws.headerFooter = { oddHeader: `&R&"Arial,Bold"&8${legend}`, oddFooter: `&L&"Arial"&8${dedash(meta.matterName).replace(/&/g, '&&')}&R&"Arial"&8Page &P of &N` };
  ws.pageSetup.printTitlesRow = `${HEAD}:${HEAD}`;

  return Buffer.from(await wb.xlsx.writeBuffer());
}
