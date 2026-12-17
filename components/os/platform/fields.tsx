'use client';
// Small form pieces shared by onboarding and the firm page.
import * as React from 'react';
import { Check, Copy, Loader2, Mail, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { platformApi } from './api';

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('block space-y-1.5', className)}>
      <span className="text-[13px] font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export const selectCls = 'h-9 w-full rounded-lg border bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20';

/** Free-text list with suggestions: type and press Enter, or pick a suggestion. */
export function ChipsInput({ value, onChange, suggestions = [], placeholder, label }: { value: string[]; onChange: (v: string[]) => void; suggestions?: string[]; placeholder?: string; label: string }) {
  const [text, setText] = React.useState('');
  const add = (v: string) => {
    const t = v.trim();
    if (t && !value.some((x) => x.toLowerCase() === t.toLowerCase())) onChange([...value, t]);
    setText('');
  };
  const rest = suggestions.filter((s) => !value.includes(s));
  return (
    <div className="space-y-2">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border bg-card px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring/30">
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-[13px]">
            {v}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} aria-label={`Remove ${v}`} className="text-muted-foreground hover:text-foreground"><X className="size-3" /></button>
          </span>
        ))}
        <input
          value={text} onChange={(e) => setText(e.target.value)} aria-label={label}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text); } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)); }}
          onBlur={() => text && add(text)}
          placeholder={value.length ? '' : placeholder}
          className="min-w-[8rem] flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      {!!rest.length && (
        <div className="flex flex-wrap gap-1.5">
          {rest.slice(0, 16).map((s) => (
            <button key={s} type="button" onClick={() => onChange([...value, s])} className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground hover:border-foreground/30 hover:text-foreground">+ {s}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Toggle({ checked, onChange, title, body }: { checked: boolean; onChange: (v: boolean) => void; title: string; body: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-start gap-3 rounded-lg border bg-card px-4 py-3 text-left hover:border-foreground/20">
      <span className={cn('mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors', checked ? 'bg-run' : 'bg-muted')}>
        <span className={cn('size-4 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
      </span>
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">{body}</span>
      </span>
    </button>
  );
}

export interface IssuedLink { name: string; email: string; role: string; link: string; expires: string; emailed?: boolean }

export function LinkList({ links, title }: { links: IssuedLink[]; title: string }) {
  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); toast.success(`${what} copied`); } catch { toast.error('Copy blocked. Select the text instead.'); }
  };
  const all = links.map((l) => `${l.name} (${l.role}): ${l.link}`).join('\n');
  const unsent = links.filter((l) => !l.emailed).length;
  return (
    <div className="rounded-xl border border-run/25 bg-run/[0.04] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-[13.5px] font-medium">{title}</p>
        {links.length > 1 && <Button size="sm" variant="outline" onClick={() => copy(all, 'All links')}><Copy />Copy all</Button>}
      </div>
      <ul className="mt-3 space-y-2.5">
        {links.map((l) => (
          <li key={l.link} className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
              <span className="font-medium">{l.name}</span> <span className="text-muted-foreground">· {l.email} · {l.role}</span>
              {l.emailed
                ? <span className="ml-auto inline-flex items-center gap-1 text-xs text-run"><Mail className="size-3.5" aria-hidden />Emailed</span>
                : <span className="ml-auto text-xs text-blocked">Not emailed. Send this link yourself</span>}
            </div>
            <div className="flex gap-2">
              <Input readOnly value={l.link} onFocus={(e) => e.currentTarget.select()} className="h-8 font-mono text-xs" aria-label={`Link for ${l.name}`} />
              <Button size="sm" variant="outline" onClick={() => copy(l.link, 'Link')}><Copy /></Button>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        {unsent === 0
          ? 'Each person has been emailed their own link from CouncilGPT. '
          : `${unsent === links.length ? 'The email could not be sent' : `${unsent} of ${links.length} could not be emailed`}: send ${unsent === 1 ? 'that link' : 'those links'} yourself (email or WhatsApp). `}
        Each link works once and expires {links[0]?.expires && Date.parse(links[0].expires) - Date.now() < 2 * 86400_000 ? 'in 24 hours' : 'in 7 days'}. The links are shown only now. The person picks their own password.
      </p>
    </div>
  );
}

const KINDS: [string, string][] = [['playbook', 'Playbook (Nyaya Setu reads the positions)'], ['template', 'Templates'], ['precedent', 'Precedents'], ['form', 'Forms'], ['checklist', 'Checklists'], ['guidance', 'Guidance notes'], ['other', 'Other']];

/** Upload the firm's own knowledge into its library (platform owner, at onboarding). */
export function KnowledgeUploader({ firmId, onDone }: { firmId: string; onDone?: () => void }) {
  const [kind, setKind] = React.useState('playbook');
  const [practice, setPractice] = React.useState('');
  const [files, setFiles] = React.useState<File[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [results, setResults] = React.useState<{ title: string; kind: string; positions?: number; error?: string }[]>([]);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const upload = async () => {
    if (!files.length) return;
    setBusy(true);
    try {
      const fd = new FormData();
      for (const f of files) fd.append('files', f, f.name);
      fd.append('kind', kind);
      if (practice) fd.append('practice', practice);
      const r = await platformApi<{ created: any[] }>(`/firms/${firmId}/library`, { method: 'POST', body: fd });
      setResults((p) => [...r.created, ...p]);
      const ok = r.created.filter((c) => !c.error).length;
      if (ok) toast.success(`${ok} added to the firm's library`);
      if (r.created.some((c) => c.error)) toast.error('Some files could not be added');
      setFiles([]);
      if (inputRef.current) inputRef.current.value = '';
      onDone?.();
    } catch (e: any) { toast.error(e?.message || 'Upload failed'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
        <Field label="What these files are"><select value={kind} onChange={(e) => setKind(e.target.value)} className={selectCls}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Practice area (optional)"><Input value={practice} onChange={(e) => setPractice(e.target.value)} placeholder="e.g. Corporate / M&A" className="h-9" /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={inputRef} type="file" multiple accept=".docx,.pdf,.txt,.md" onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 20))} className="max-w-full text-[13px] file:mr-3 file:rounded-md file:border file:bg-card file:px-3 file:py-1.5 file:text-[13px]" />
        <Button size="sm" onClick={upload} disabled={busy || !files.length}>{busy ? <Loader2 className="animate-spin" /> : <Upload />}{busy ? (kind === 'playbook' ? 'Nyaya Setu is reading' : 'Uploading') : `Add ${files.length || ''}`.trim()}</Button>
      </div>
      <p className="text-xs text-muted-foreground">Word, PDF or text, up to 20 at a time. Playbooks take a minute each while Nyaya Setu reads the positions; the firm reviews them in Library.</p>
      {!!results.length && (
        <ul className="divide-y rounded-lg border bg-card text-[13px]">
          {results.map((r, i) => (
            <li key={i} className="flex items-center gap-2 px-3 py-2">
              {r.error ? <X className="size-3.5 shrink-0 text-blocked" /> : <Check className="size-3.5 shrink-0 text-ok" />}
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{r.error || (r.kind === 'playbook' ? `${r.positions ?? 0} positions` : r.kind)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
