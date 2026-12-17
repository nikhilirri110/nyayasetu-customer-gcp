'use client';
// Save: file the open document to the matter record. Nyaya Setu picks it up and
// reports what changed against the record.
import * as React from 'react';
import { ArrowUpRight, Check, FileUp } from 'lucide-react';
import { Btn, ErrorNote, Panel } from '../kit';
import { ApiError, getToken, useSession, webUrl } from '../session';
import { openExternal, type DocAdapter } from '../office';
import { terms } from '@/lib/os/country';

export async function uploadToMatter(matterId: string, files: File[], opts: { folder?: string; origin?: 'upload' | 'email' } = {}) {
  const fd = new FormData();
  for (const f of files) fd.append('files', f, f.name);
  if (opts.folder) fd.append('folder', opts.folder);
  fd.append('origin', opts.origin || 'upload');
  const res = await fetch(`/api/os/matters/${matterId}/sources`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error || `Upload failed (${res.status})`);
  return data as { created: string[] };
}

export function SaveTab({ doc }: { doc: DocAdapter }) {
  const { matter, expired } = useSession();
  const [title, setTitle] = React.useState('');
  const [state, setState] = React.useState<'idle' | 'reading' | 'uploading' | 'done'>('idle');
  const [error, setError] = React.useState<ApiError | null>(null);
  const [sent, setSent] = React.useState<{ name: string; size: number } | null>(null);

  React.useEffect(() => { doc.title().then(setTitle).catch(() => setTitle('This document')); }, [doc]);
  React.useEffect(() => { setState('idle'); setSent(null); setError(null); }, [matter?.id]);

  async function save() {
    if (!matter) return;
    setError(null);
    try {
      setState('reading');
      const file = await doc.file();
      setState('uploading');
      await uploadToMatter(matter.id, [file]);
      setSent({ name: file.name, size: file.size });
      setState('done');
    } catch (e: any) {
      const err = e instanceof ApiError ? e : new ApiError(500, e?.message || 'Could not save');
      if (err.status === 401) expired();
      setError(err);
      setState('idle');
    }
  }

  if (!matter) {
    return (
      <Panel id="save">
        <div className="rounded-lg border border-dashed px-4 py-8 text-center">
          <p className="text-[13px] font-medium">Pick a {terms().matter}</p>
          <p className="mt-1 text-xs text-muted-foreground">Choose the {terms().matter} above to file this document to its record.</p>
        </div>
      </Panel>
    );
  }

  return (
    <Panel id="save">
      <div className="rounded-lg border bg-card p-3">
        <p className="font-serif text-[16px] leading-snug text-pretty">{title || '…'}</p>
        <p className="mt-1 text-xs text-muted-foreground">→ {matter.name}{matter.number ? ` · ${matter.number}` : ''}</p>
      </div>

      {state === 'done' && sent ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-lg bg-ok-soft px-3 py-2.5 text-[13px] text-ok">
            <Check className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">Filed to the {terms().matter}</p>
              <p className="mt-0.5 text-ok/90">Nyaya Setu will review {sent.name} against the record and report what changed.</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Btn onClick={() => openExternal(webUrl(`/matters/${matter.id}?tab=documents`))}><ArrowUpRight /> Open {terms().matter}</Btn>
            <Btn tone="ghost" onClick={() => setState('idle')}>Save a new version</Btn>
          </div>
        </div>
      ) : (
        <>
          <Btn tone="primary" className="w-full" onClick={save} disabled={state !== 'idle' || doc.kind === 'preview'}>
            <FileUp /> {state === 'reading' ? 'Reading the file…' : state === 'uploading' ? 'Uploading…' : `Save this document to the ${terms().matter}`}
          </Btn>
          <p className="text-xs leading-relaxed text-muted-foreground text-pretty">
            {doc.kind === 'preview'
              ? `Preview: this document is already on the ${terms().matter}, so saving is off here. In Word this uploads the open .docx.`
              : `Uploads the current .docx as a new source. Nyaya Setu compares it with what the ${terms().matter} already holds and flags what changed.`}
          </p>
        </>
      )}
      {error && <ErrorNote error={error} onRetry={save} />}
    </Panel>
  );
}
