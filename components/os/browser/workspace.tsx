'use client';
// One browser's workspace: the live view, the job form, the task Nyaya Setu is on
// (with what it is waiting for) and earlier tasks. Used on a matter's Browser
// tab (that matter's own browser and saved session, shared by its team) and on
// the Browser page (the lawyer's own browser, for work outside a matter).
import * as React from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Square, Check, X, Hand, Play, Trash2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useLiveList, useUser } from '@/lib/os/hooks';
import { osApi } from '@/lib/os/pb';
import { LiveView, type LiveViewHandle } from '@/components/os/browser/live-view';
import { LisaMarkdown } from '@/components/os/lisa-markdown';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { AckPayload } from '@/components/os/round2-types';
import { cancelAck, PendingAckSheet } from '@/components/os/acks/ack-sheet';
import { terms } from '@/lib/os/country';

export type Step = { at: string; kind: 'action' | 'note' | 'ask' | 'lawyer' | 'result' | 'error'; text: string };
export type BrowserTask = {
  id: string; user: string; goal: string; start_url: string; matter: string; status: 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'stopped';
  steps: Step[] | null; ask: BrowserAsk | null;
  result: string; error: string; url: string; cost_usd: number; created: string; finished_at: string;
};

/**
 * What Nyaya Setu waits for. `ack`: the browser policy stopped before a submit,
 * upload, payment, signature or agreement; the advocate acknowledges exactly
 * what will happen (components/os/acks) before it carries on.
 */
export type BrowserAsk = {
  kind: 'captcha' | 'login' | 'approval' | 'question' | 'stuck' | 'ack' | 'otp';
  message: string; at: string;
  ack_kind?: string; action?: string; payload?: AckPayload | null; screenshot?: string; ack?: string;
};

export const LIVE = new Set(['queued', 'running', 'waiting']);
export const STATUS: Record<BrowserTask['status'], string> = { queued: 'Starting', running: 'Working', waiting: 'Needs you', done: 'Done', failed: 'Did not finish', stopped: 'Stopped' };

export function BrowserWorkspace({ matter, intro }: { matter?: string; intro?: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const me = useUser();
  // This browser's tasks: the matter's (anyone on the team), or the lawyer's own outside matters.
  const filter = matter ? `matter = "${matter}"` : me ? `user = "${me.id}" && matter = ""` : '';
  const { items: tasks, loading } = useLiveList<BrowserTask>('browser_tasks', { filter, sort: '-created', limit: 30, enabled: !!filter });
  const live = tasks.find((t) => LIVE.has(t.status)) || null;
  const selectedId = params.get('task') || live?.id || '';
  const selected = tasks.find((t) => t.id === selectedId) || null;
  const view = React.useRef<LiveViewHandle>(null);
  const pick = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set('task', id);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section className="flex min-w-0 flex-col gap-3">
        {intro}
        <LiveView ref={view} matter={matter} />
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          Nyaya Setu stops and waits before anything that submits, pays, files, sends or agrees, and whenever a site asks for a password, a code or a CAPTCHA: take over, do it, then hand back. Sites signed in to here stay signed in{matter ? ` for this ${terms().matter}` : ''}.
        </p>
      </section>

      <aside className="flex min-w-0 flex-col gap-6">
        {selected && LIVE.has(selected.status) ? (
          <TaskPanel task={selected} view={view} />
        ) : (
          <>
            <NewTask matter={matter} disabled={!!live} onStarted={pick} />
            {selected && <TaskPanel task={selected} view={view} />}
          </>
        )}
        <History tasks={tasks} loading={loading} selectedId={selected?.id || ''} onPick={pick} />
        <ForgetBrowser matter={matter} disabled={!!live} />
      </aside>
    </div>
  );
}

function NewTask({ matter, disabled, onStarted }: { matter?: string; disabled: boolean; onStarted: (id: string) => void }) {
  const [goal, setGoal] = React.useState('');
  const [url, setUrl] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const r = await osApi<{ task: string }>('/browser/tasks', { method: 'POST', json: { goal, url, matter: matter || '' } });
      setGoal(''); setUrl('');
      onStarted(r.task);
    } catch (e: any) {
      toast.error(e?.message || 'Nyaya Setu could not start');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <h2 className="text-[14px] font-medium">Give Nyaya Setu a job</h2>
      <Textarea className="mt-3 min-h-24 text-[13.5px]" placeholder={matter ? 'Look up the hearing date for this ticket on the county court portal and note what to bring.' : 'Compare the filing fees on these two court sites.'} value={goal} onChange={(e) => setGoal(e.target.value)} />
      <Input className="mt-2 text-[13px]" placeholder="Start at (optional), e.g. iapps.courts.state.ny.us" value={url} onChange={(e) => setUrl(e.target.value)} />
      <Button className="mt-3 w-full" disabled={disabled || busy || goal.trim().length < 8} onClick={start}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}Start
      </Button>
      {disabled && <p className="mt-2 text-[12px] text-muted-foreground">Nyaya Setu is already working in this browser.</p>}
    </div>
  );
}

export function TaskPanel({ task, view }: { task: BrowserTask; view: React.RefObject<LiveViewHandle | null> }) {
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const steps = task.steps || [];
  const list = React.useRef<HTMLOListElement>(null);
  React.useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [steps.length]);
  const [ackOpen, setAckOpen] = React.useState(false);
  const control = async (action: 'approve' | 'deny' | 'answer' | 'resume' | 'stop', text?: string) => {
    setBusy(true);
    try {
      const r = await osApi<{ ok: boolean; message?: string }>(`/browser/tasks/${task.id}`, { method: 'POST', json: { action, note: text } });
      if (!r.ok && r.message) toast(r.message);
      setNote('');
    } catch (e: any) {
      toast.error(e?.message || 'That did not go through');
    } finally {
      setBusy(false);
    }
  };
  const live = LIVE.has(task.status);
  const ask = task.status === 'waiting' ? task.ask : null;

  return (
    <div className="rounded-xl border border-line bg-card">
      <div className="flex items-start gap-3 border-b border-line p-4">
        <div className="min-w-0 flex-1">
          <p className={cn('text-[11.5px] font-medium tracking-wide uppercase', task.status === 'waiting' ? 'text-judgment' : task.status === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>
            {live && task.status !== 'waiting' && <Loader2 className="mr-1 inline size-3 animate-spin" />}{STATUS[task.status]}
          </p>
          <p className="mt-1 text-[13.5px] leading-snug">{task.goal}</p>
        </div>
        {live && <Button size="sm" variant="ghost" className="h-7 shrink-0" disabled={busy} onClick={() => control('stop')}><Square className="size-3.5" />Stop</Button>}
      </div>

      {ask && (
        <div className="border-b border-line bg-judgment-soft p-4">
          <p className="text-[13.5px] leading-snug">{ask.message}</p>
          {ask.kind === 'approval' && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => control('approve')}><Check className="size-3.5" />Approve</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => control('deny', note || undefined)}><X className="size-3.5" />Don&apos;t</Button>
              <Input className="h-8 min-w-40 flex-1 text-[12.5px]" placeholder="Why not, or what instead (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          )}
          {ask.kind === 'question' && (
            <div className="mt-3 flex gap-2">
              <Input className="h-8 flex-1 text-[12.5px]" placeholder="Your answer" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && note.trim()) void control('answer', note); }} />
              <Button size="sm" disabled={busy || !note.trim()} onClick={() => control('answer', note)}>Reply</Button>
            </div>
          )}
          {ask.kind === 'ack' && (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" disabled={busy || !ask.ack} onClick={() => setAckOpen(true)}><Check className="size-3.5" />Review and acknowledge</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (ask.ack) void cancelAck(ask.ack); else void control('deny'); }}><X className="size-3.5" />Stop this</Button>
              </div>
              {ask.ack && <PendingAckSheet id={ask.ack} open={ackOpen} onOpenChange={setAckOpen} />}
            </>
          )}
          {(ask.kind === 'captcha' || ask.kind === 'login' || ask.kind === 'stuck' || ask.kind === 'otp') && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => view.current?.take()}><Hand className="size-3.5" />Take over</Button>
              <Button size="sm" disabled={busy} onClick={() => { view.current?.giveBack(); void control('resume'); }}><Play className="size-3.5" />Done, carry on</Button>
            </div>
          )}
        </div>
      )}

      {task.result && (
        <div className="border-b border-line p-4">
          <LisaMarkdown content={task.result} className="text-[13.5px]" />
        </div>
      )}
      {task.status === 'failed' && task.error && <p className="border-b border-line p-4 text-[13px] text-destructive">{task.error}</p>}

      <ol ref={list} className="max-h-[420px] space-y-2 overflow-y-auto p-4 text-[12.5px]">
        {steps.length === 0 && <li className="text-muted-foreground">Nyaya Setu is opening the browser.</li>}
        {steps.map((s, i) => (
          <li key={i} className={cn('leading-snug', s.kind === 'note' ? 'text-foreground' : s.kind === 'error' ? 'text-destructive' : s.kind === 'ask' || s.kind === 'lawyer' ? 'text-judgment' : 'text-muted-foreground')}>
            <span className="nums mr-2 text-muted-foreground/70">{new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>{s.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

function History({ tasks, loading, selectedId, onPick }: { tasks: BrowserTask[]; loading: boolean; selectedId: string; onPick: (id: string) => void }) {
  const past = tasks.filter((t) => !LIVE.has(t.status));
  if (loading || !past.length) return null;
  return (
    <section aria-label="Earlier tasks">
      <h2 className="mb-2 text-[12px] font-medium tracking-wide text-muted-foreground uppercase">Earlier</h2>
      <ul className="divide-y divide-line rounded-xl border border-line bg-card">
        {past.slice(0, 12).map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => onPick(t.id)} className={cn('block w-full px-4 py-3 text-left hover:bg-muted/50', t.id === selectedId && 'bg-muted/60')}>
              <p className="line-clamp-2 text-[13px] leading-snug">{t.goal}</p>
              <p className="mt-1 text-[11.5px] text-muted-foreground">{STATUS[t.status]} · {new Date(t.created.replace(' ', 'T')).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ForgetBrowser({ matter, disabled }: { matter?: string; disabled: boolean }) {
  const [busy, setBusy] = React.useState(false);
  const forget = async () => {
    setBusy(true);
    try {
      await osApi('/browser/forget', { method: 'POST', json: { matter: matter || '' } });
      toast.success(matter ? `This ${terms().matter}'s browser was cleared. It is signed out of every site.` : 'Your browser was cleared. You are signed out of every site there.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not clear the browser');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="ghost" size="sm" className="self-start text-muted-foreground" disabled={disabled || busy} onClick={forget}>
      <Trash2 className="size-3.5" />Sign this browser out of every site
    </Button>
  );
}
