'use client';
// The original file, rendered as the lawyer would see it in Word, Excel or a
// PDF reader. The stored text view (locators, evidence marks) lives next to it.
import * as React from 'react';
import { AlertTriangle, Download } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import type { SourceRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { applyFontFallbacks, PREVIEW_CSS, sanitizeRenderedLinks } from '@/components/document-viewer/viewer-content';
import { Btn, Skel } from './bits';

export type OriginalKind = 'docx' | 'sheet' | 'pdf' | 'image' | null;

const ext = (name: string) => (name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();

export function originalKind(s: Pick<SourceRecord, 'filename' | 'file'>): OriginalKind {
  if (!s.file) return null;
  const e = ext(s.filename || s.file);
  if (e === 'docx' || e === 'docm') return 'docx';
  if (['xlsx', 'xlsm', 'xls', 'xlsb', 'ods', 'csv', 'tsv'].includes(e)) return 'sheet';
  if (e === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'].includes(e)) return 'image';
  return null;
}

/** Downloads a protected source file with a short-lived PocketBase file token. */
export async function fetchSourceBlob(s: SourceRecord): Promise<Blob> {
  const client = pb();
  const token = await client.files.getToken();
  const res = await fetch(client.files.getURL(s, s.file, { token }));
  if (!res.ok) throw new Error(`Could not load the file (${res.status})`);
  return res.blob();
}

function useSourceBlob(s: SourceRecord) {
  const [state, setState] = React.useState<{ blob: Blob | null; error: string | null }>({ blob: null, error: null });
  React.useEffect(() => {
    let cancelled = false;
    setState({ blob: null, error: null });
    fetchSourceBlob(s).then((blob) => !cancelled && setState({ blob, error: null })).catch((e) => !cancelled && setState({ blob: null, error: e?.message || 'Could not load the file' }));
    return () => { cancelled = true; };
  }, [s.id, s.file]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

function useBlobUrl(blob: Blob | null, type?: string) {
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(type ? new Blob([blob], { type }) : blob);
    setUrl(u);
    return () => { URL.revokeObjectURL(u); setUrl(null); };
  }, [blob, type]);
  return url;
}

export async function downloadSource(s: SourceRecord) {
  const blob = await fetchSourceBlob(s);
  const u = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = u; a.download = s.filename || s.file; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 2000);
}

export function OriginalView({ source, kind }: { source: SourceRecord; kind: Exclude<OriginalKind, null> }) {
  const { blob, error } = useSourceBlob(source);
  if (error) return <Failed message={error} />;
  if (!blob) return <div className="space-y-3 p-8">{Array.from({ length: 10 }).map((_, i) => <Skel key={i} className="h-4" />)}</div>;
  if (kind === 'docx') return <DocxView blob={blob} />;
  if (kind === 'sheet') return <SheetView blob={blob} name={source.filename || source.file} />;
  if (kind === 'pdf') return <PdfView blob={blob} title={source.title} />;
  return <ImageView blob={blob} alt={source.title} />;
}

function Failed({ message }: { message: string }) {
  return <p className="m-6 flex items-start gap-2 rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {message}. The Text view still shows what Nyaya Setu indexed.</p>;
}

// Page chrome for docx-preview: our paper backdrop instead of its grey wrapper.
const PAGE_CSS = `
.os-docx .docx-preview-document-wrapper { background: transparent; padding: 20px 0 4px; }
.os-docx .docx-preview-document-wrapper > section.docx-preview-document { box-shadow: 0 1px 2px rgb(0 0 0 / .06), 0 10px 30px -12px rgb(0 0 0 / .22); margin-bottom: 20px; color: #1a1a1a; }
`;

function DocxView({ blob }: { blob: Blob }) {
  const scroller = React.useRef<HTMLDivElement>(null);
  const body = React.useRef<HTMLDivElement>(null);
  const styles = React.useRef<HTMLDivElement>(null);
  const pageWidth = React.useRef(0);
  const [scale, setScale] = React.useState(1);
  const [ready, setReady] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const fit = React.useCallback(() => {
    const w = scroller.current?.clientWidth || 0;
    if (w && pageWidth.current) setScale(Math.min(1, (w - 24) / pageWidth.current));
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const el = body.current;
    if (!el) return;
    el.innerHTML = '';
    if (styles.current) styles.current.innerHTML = '';
    setReady(false);
    import('docx-preview')
      .then((d) => d.renderAsync(blob, el, styles.current || undefined, {
        className: 'docx-preview-document', inWrapper: true, ignoreWidth: false, ignoreHeight: false, ignoreFonts: false,
        breakPages: true, renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true, renderChanges: true,
      }))
      .then(() => {
        // Untrusted file: drop javascript:/data: hyperlinks before anyone can click them.
        sanitizeRenderedLinks(el);
        if (cancelled) return;
        applyFontFallbacks(el);
        requestAnimationFrame(() => {
          pageWidth.current = el.querySelector<HTMLElement>('section.docx-preview-document')?.getBoundingClientRect().width || 816;
          fit();
          setReady(true);
        });
      })
      .catch((e) => !cancelled && setError(`Could not render this Word file: ${e?.message || e}`));
    return () => { cancelled = true; };
  }, [blob, fit]);

  React.useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  if (error) return <Failed message={error} />;
  return (
    <div ref={scroller} className="os-docx relative h-full overflow-auto">
      <div ref={styles} />
      <style>{PREVIEW_CSS + PAGE_CSS}</style>
      <div ref={body} className={cn('docx-preview-body transition-opacity', ready ? 'opacity-100' : 'opacity-0')} style={{ zoom: scale }} />
      {!ready && <div className="absolute inset-0 space-y-3 p-8">{Array.from({ length: 10 }).map((_, i) => <Skel key={i} className="h-4" />)}</div>}
    </div>
  );
}

const MAX_ROWS = 2000;
const MAX_COLS = 60;
const colName = (n: number) => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

interface Sheet { name: string; rows: string[][]; totalRows: number; totalCols: number; spans: Map<string, { r: number; c: number }>; hidden: Set<string> }

function SheetView({ blob, name }: { blob: Blob; name: string }) {
  const [sheets, setSheets] = React.useState<Sheet[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [active, setActive] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const XLSX = await import('xlsx');
      const buf = new Uint8Array(await blob.arrayBuffer());
      const wb = /\.tsv$/i.test(name) ? XLSX.read(new TextDecoder().decode(buf), { type: 'string', FS: '\t' }) : XLSX.read(buf, { type: 'array' });
      const out: Sheet[] = wb.SheetNames.map((n) => {
        const ws = wb.Sheets[n];
        const all = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: '', blankrows: true });
        const totalCols = all.reduce((m, r) => Math.max(m, r.length), 0);
        const rows = all.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS).map((v) => String(v ?? '')));
        const spans = new Map<string, { r: number; c: number }>();
        const hidden = new Set<string>();
        const origin = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s : { r: 0, c: 0 };
        for (const m of (ws['!merges'] || []) as { s: { r: number; c: number }; e: { r: number; c: number } }[]) {
          const r0 = m.s.r - origin.r, c0 = m.s.c - origin.c;
          spans.set(`${r0}:${c0}`, { r: m.e.r - m.s.r + 1, c: m.e.c - m.s.c + 1 });
          for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) if (r !== m.s.r || c !== m.s.c) hidden.add(`${r - origin.r}:${c - origin.c}`);
        }
        return { name: n, rows, totalRows: all.length, totalCols, spans, hidden };
      });
      if (!cancelled) setSheets(out);
    })().catch((e) => !cancelled && setError(`Could not read this spreadsheet: ${e?.message || e}`));
    return () => { cancelled = true; };
  }, [blob, name]);

  if (error) return <Failed message={error} />;
  if (!sheets) return <div className="space-y-2 p-6">{Array.from({ length: 12 }).map((_, i) => <Skel key={i} className="h-5" />)}</div>;
  const sh = sheets[Math.min(active, sheets.length - 1)];
  const cols = Math.min(MAX_COLS, Math.max(1, sh.totalCols));
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="min-h-0 flex-1 overflow-auto">
        {!sh.rows.length ? <p className="p-8 text-sm text-muted-foreground">This sheet is empty.</p> : (
          <table className="border-separate border-spacing-0 font-mono text-[12px] tabular-nums">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-30 h-6 min-w-10 border-r border-b bg-muted" />
                {Array.from({ length: cols }).map((_, c) => <th key={c} className="sticky top-0 z-20 h-6 min-w-24 border-r border-b bg-muted px-2 text-center text-[11px] font-medium text-muted-foreground">{colName(c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {sh.rows.map((row, r) => (
                <tr key={r}>
                  <th className="sticky left-0 z-10 border-r border-b bg-muted px-2 text-right text-[11px] font-medium text-muted-foreground">{r + 1}</th>
                  {Array.from({ length: cols }).map((_, c) => {
                    const k = `${r}:${c}`;
                    if (sh.hidden.has(k)) return null;
                    const span = sh.spans.get(k);
                    const v = row[c] || '';
                    const numeric = /^[-+($]?[\d,.]+%?\)?$/.test(v.trim());
                    return <td key={c} rowSpan={span?.r} colSpan={span?.c} title={v.length > 40 ? v : undefined}
                      className={cn('max-w-80 truncate border-r border-b px-2 py-1 font-sans text-[12.5px] whitespace-nowrap', numeric && 'text-right font-mono text-[12px]', r === 0 && 'font-medium')}>{v}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(sh.totalRows > MAX_ROWS || sh.totalCols > MAX_COLS) && (
          <p className="px-4 py-3 text-xs text-muted-foreground">Showing the first {Math.min(sh.totalRows, MAX_ROWS).toLocaleString()} of {sh.totalRows.toLocaleString()} rows and {cols} of {sh.totalCols} columns. Download the file to see the rest.</p>
        )}
      </div>
      {sheets.length > 1 && (
        <div role="tablist" aria-label="Sheets" className="flex shrink-0 gap-0.5 overflow-x-auto border-t bg-muted/40 px-2 [scrollbar-width:thin]">
          {sheets.map((s, i) => (
            <button key={s.name} role="tab" aria-selected={i === active} onClick={() => setActive(i)}
              className={cn('-mt-px shrink-0 border-t-2 px-3 py-1.5 text-xs whitespace-nowrap', i === active ? 'border-primary bg-background font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PdfView({ blob, title }: { blob: Blob; title: string }) {
  const url = useBlobUrl(blob, 'application/pdf');
  if (!url) return null;
  return <iframe src={url} title={title} className="size-full border-0 bg-background" />;
}

function ImageView({ blob, alt }: { blob: Blob; alt: string }) {
  const url = useBlobUrl(blob);
  if (!url) return null;
  return <div className="flex min-h-full items-start justify-center p-6">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={url} alt={alt} className="max-w-full rounded-sm shadow-md" /></div>;
}

export function DownloadBtn({ source }: { source: SourceRecord }) {
  const [busy, setBusy] = React.useState(false);
  return <Btn disabled={busy} onClick={async () => { setBusy(true); try { await downloadSource(source); } finally { setBusy(false); } }}><Download /> Download</Btn>;
}
