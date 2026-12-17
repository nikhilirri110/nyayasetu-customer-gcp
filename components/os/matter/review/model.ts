// Tabular review: shared types, templates and pure helpers (no React).
import type { WorkProductRecord } from '@/lib/os/types';

export type ColType = 'yes_no' | 'text' | 'date' | 'amount';
export interface GridColumn { key: string; question: string; type: ColType }
export interface GridCell { answer?: string; note?: string; evidence?: string; verified?: boolean; locator?: string; p?: number; screen?: boolean }
export interface GridRow { source: string; document: string; counterparty?: string; cells: Record<string, GridCell>; error?: string }
export interface GridData { columns: GridColumn[]; rows: GridRow[]; fast_screen?: boolean }

export const TYPE_LABEL: Record<ColType, string> = { yes_no: 'Yes / No', text: 'Text', date: 'Date', amount: 'Amount' };

export interface Template { id: string; name: string; blurb: string; title: string; columns: { question: string; type: ColType }[] }

export const TEMPLATES: Template[] = [
  {
    id: 'coc', name: 'M&A change-of-control sweep', blurb: 'Triggers, consents, termination rights, notice, law', title: 'Change-of-control sweep',
    columns: [
      { question: 'Change of control triggers?', type: 'yes_no' },
      { question: 'Consent required from counterparty?', type: 'yes_no' },
      { question: 'Termination right on change of control?', type: 'yes_no' },
      { question: 'Notice period', type: 'text' },
      { question: 'Governing law', type: 'text' },
    ],
  },
  {
    id: 'commercial', name: 'Commercial terms', blurb: 'Term, termination, liability cap, exclusivity, assignment', title: 'Commercial terms',
    columns: [
      { question: 'Term & renewal', type: 'text' },
      { question: 'Termination for convenience?', type: 'yes_no' },
      { question: 'Cap on liability', type: 'amount' },
      { question: 'Exclusivity?', type: 'yes_no' },
      { question: 'Assignment restrictions', type: 'text' },
    ],
  },
  {
    id: 'employment', name: 'Employment CoC', blurb: 'Triggers, severance, 280G, retention', title: 'Employment change-of-control',
    columns: [
      { question: 'Single or double trigger', type: 'text' },
      { question: 'Severance multiple', type: 'text' },
      { question: '280G gross-up?', type: 'yes_no' },
      { question: 'Retention payments amount', type: 'amount' },
    ],
  },
];

/** Stable, unique a-z0-9_ keys (≤ 40 chars) derived from question text. */
export function keysFor(questions: string[]): string[] {
  const seen = new Set<string>();
  return questions.map((q, i) => {
    let base = q.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 34) || `q${i + 1}`;
    if (/^[0-9]/.test(base)) base = `q_${base}`.slice(0, 34);
    let k = base, n = 2;
    while (seen.has(k)) k = `${base}_${n++}`;
    seen.add(k);
    return k;
  });
}

export function gridData(wp: WorkProductRecord | null | undefined): GridData {
  const d = wp?.data || {};
  return { columns: Array.isArray(d.columns) ? d.columns : [], rows: Array.isArray(d.rows) ? d.rows : [], fast_screen: !!d.fast_screen };
}

export const isNotAddressed = (a?: string) => !a || a === '—' || a === '-' || /^not addressed/i.test(a.trim());

/** Normalised bucket used by the per-column answer filter. */
export function answerBucket(col: GridColumn, cell?: GridCell): string {
  const a = (cell?.answer || '').trim();
  if (isNotAddressed(a)) return 'Not addressed';
  if (col.type === 'yes_no') {
    if (/^yes\b/i.test(a)) return 'Yes';
    if (/^no\b/i.test(a)) return 'No';
    return 'Other';
  }
  return 'Answered';
}

export function yesNo(a?: string): 'yes' | 'no' | null {
  const x = (a || '').trim();
  if (/^yes\b/i.test(x)) return 'yes';
  if (/^no\b/i.test(x)) return 'no';
  return null;
}

/** Split "Yes, only on assignment" (or a dashed variant) into the pill and the remainder. */
export function splitYesNo(a?: string): { yn: 'yes' | 'no' | null; rest: string } {
  const yn = yesNo(a);
  if (!yn) return { yn, rest: a || '' };
  return { yn, rest: (a || '').replace(/^(yes|no)\b[\s.,;:—–-]*/i, '').trim() };
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function gridCsv(g: GridData): string {
  const head = ['Document', 'Counterparty'];
  for (const c of g.columns) head.push(c.question, `${c.question} (source)`, `${c.question} (${g.fast_screen ? 'screen p(yes)' : 'verified'})`, `${c.question} (note)`);
  const lines = [head.map(csvCell).join(',')];
  for (const r of g.rows) {
    const line: unknown[] = [r.document, r.counterparty || ''];
    for (const c of g.columns) {
      const x = r.cells?.[c.key] || {};
      line.push(r.error ? `ERROR: ${r.error}` : x.answer || '', x.locator || '',
        x.screen ? (typeof x.p === 'number' ? x.p.toFixed(2) : '') : x.evidence ? (x.verified ? 'verified' : 'NOT VERIFIED') : '', x.note || '');
    }
    lines.push(line.map(csvCell).join(','));
  }
  return '﻿' + lines.join('\r\n');
}

export function downloadText(name: string, text: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function gridStats(g: GridData) {
  let answered = 0, verified = 0, cited = 0;
  for (const r of g.rows) for (const c of g.columns) {
    const x = r.cells?.[c.key];
    if (!x || isNotAddressed(x.answer)) continue;
    answered++;
    if (x.evidence) { cited++; if (x.verified) verified++; }
  }
  return { answered, verified, cited };
}
