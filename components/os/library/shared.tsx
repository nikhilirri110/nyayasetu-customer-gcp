'use client';
// Library-local primitives: the glass chrome material, role checks, copy /
// download helpers and small form controls.
import * as React from 'react';
import { toast } from 'sonner';
import { Search } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { useUser } from '@/lib/os/hooks';
import { cn } from '@/lib/utils';

/** Liquid-glass chrome: the shared `glass` utility in app/globals.css
 *  (opaque under reduced transparency). Chrome only: bars, sheet headers. */
export const GLASS = 'glass';

export const CURATOR_ROLES = ['partner', 'admin', 'knowledge'];

export function useCanCurate() {
  const user = useUser();
  return !!user && CURATOR_ROLES.includes(user.role);
}

export async function copyText(text: string, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label);
  } catch {
    toast.error('Copy blocked by the browser. Select the text instead');
  }
}

/** POST JSON to an /api/os route and save the binary response as a file. */
export async function downloadDocx(title: string, text: string) {
  const res = await fetch('/api/os/library/docx', {
    method: 'POST',
    headers: { Authorization: `Bearer ${pb().authStore.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, text }),
  });
  if (!res.ok) { toast.error('Could not build the Word file'); return; }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[^\w\- ]+/g, '').trim().slice(0, 80) || 'Draft'}.docx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** multipart upload to an /api/os route (osApi() sets JSON only). */
export async function upload<T = any>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`/api/os${path}`, { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Upload failed (${res.status})`);
  return data as T;
}

export function Select({ value, onChange, label, options, className, 'aria-label': aria }: {
  value: string; onChange: (v: string) => void; label?: string; options: [string, string][]; className?: string; 'aria-label'?: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={aria || label}
      className={cn('h-9 max-w-[220px] rounded-lg border bg-card px-2.5 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20', value ? 'text-foreground' : 'text-muted-foreground', className)}>
      {label !== undefined && <option value="">{label}</option>}
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

export function SearchBox({ value, onChange, placeholder, className, autoFocus, onEnter }: {
  value: string; onChange: (v: string) => void; placeholder: string; className?: string; autoFocus?: boolean; onEnter?: () => void;
}) {
  return (
    <div className={cn('relative', className)}>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} aria-label={placeholder}
        onKeyDown={(e) => { if (e.key === 'Enter') onEnter?.(); }}
        className="h-9 w-full rounded-lg border bg-card pr-3 pl-8 text-[14px] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20" />
    </div>
  );
}

/** A calm progress line for slow Nyaya Setu calls: names the work and the elapsed time. */
export function Working({ label, className }: { label: string; className?: string }) {
  const [s, setS] = React.useState(0);
  React.useEffect(() => { const t = setInterval(() => setS((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  return (
    <div className={cn('flex items-center gap-3 rounded-lg border bg-card px-3.5 py-3 text-[13px]', className)} role="status" aria-live="polite">
      <span className="relative flex size-2"><span className="absolute inset-0 animate-ping rounded-full bg-run opacity-60 motion-reduce:animate-none" /><span className="relative size-2 rounded-full bg-run" /></span>
      <span className="flex-1">{label}</span>
      <span className="font-mono text-xs text-muted-foreground tabular-nums">{s}s</span>
    </div>
  );
}

export const POSITION_LABEL: Record<string, string> = { favorable: 'Favorable', balanced: 'Balanced', concessive: 'Concessive', fallback: 'Fallback' };
export const POSITION_TONE: Record<string, 'ok' | 'primary' | 'judgment' | 'muted'> = { favorable: 'ok', balanced: 'primary', concessive: 'judgment', fallback: 'muted' };
export const KIND_LABEL: Record<string, string> = { template: 'Template', precedent: 'Precedent', form: 'Form', checklist: 'Checklist', guidance: 'Guidance', other: 'Other' };
