'use client';
// Audit & integrity: the firm-wide hash chain and recent events.
import * as React from 'react';
import { Link2, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EmptyState, Panel, SectionTitle, Stat, LisaMark, Avatar } from '@/components/os/ui';
import { useLiveList, useNow } from '@/lib/os/hooks';
import { osApi } from '@/lib/os/pb';
import { dateTime, relTime, usd } from '@/lib/os/format';
import type { EventRecord, UserRecord } from '@/lib/os/types';
import { ErrorNote, Lede, Mono, Skeleton, TableSkeleton } from './shared';
import { matterText, terms } from '@/lib/os/country';

interface Verify { events: number; tampered: number; orphaned: number; ok: boolean; checked_at: string }

/** A server clock a little ahead of the browser must not read "in a moment". */
const ago = (iso: string, now: number) => { const r = relTime(iso, now); return r.startsWith('in ') ? 'just now' : r; };

/** Summaries often open with the actor's name; show it once. */
function EventLine({ actor, summary }: { actor: string; summary: string }) {
  if (summary.startsWith(`${actor} `)) return <><span className="font-medium">{actor}</span>{summary.slice(actor.length)}</>;
  return <><span className="font-medium">{actor}</span> <span className="text-muted-foreground">·</span> {summary}</>;
}

export function AuditIntegrity({ me }: { me: UserRecord | null }) {
  const now = useNow();
  const [v, setV] = React.useState<Verify | null>(null);
  const [vErr, setVErr] = React.useState<string | null>(null);
  const [checking, setChecking] = React.useState(false);
  const { items: events, loading, error } = useLiveList<EventRecord>('events', { limit: 50, sort: '-created' });

  const verify = React.useCallback(async () => {
    setChecking(true);
    try { setV(await osApi<Verify>('/audit-verify')); setVErr(null); }
    catch (e: any) { setVErr(e?.message || 'Verification failed'); }
    finally { setChecking(false); }
  }, []);
  React.useEffect(() => { if (me) verify(); }, [me, verify]);

  return (
    <div className="space-y-10">
      <Lede>Append-only and hash-chained: altering any past event breaks the chain, and verification shows where.</Lede>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <Panel className="p-5 sm:p-6">
          <SectionTitle action={<button type="button" onClick={verify} disabled={checking} className="-my-1 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"><RefreshCw className={cn('size-3.5', checking && 'animate-spin')} aria-hidden />Verify now</button>}>Chain verification</SectionTitle>
          {vErr ? <ErrorNote message={vErr} /> : !v ? (
            <div className="space-y-2"><Skeleton className="h-7 w-48" /><Skeleton className="h-4 w-64" /></div>
          ) : (
            <div>
              <div className={cn('flex items-center gap-2 text-[17px] font-medium', v.ok ? 'text-ok' : 'text-blocked')}>
                {v.ok ? <ShieldCheck className="size-5" aria-hidden /> : <ShieldAlert className="size-5" aria-hidden />}
                {v.ok ? 'Intact: no tampering detected' : 'Integrity failure'}
              </div>
              <div className="mt-5 grid grid-cols-3 gap-4">
                <Stat label="Events checked" value={v.events.toLocaleString()} />
                <Stat label="Hash mismatches" value={v.tampered} tone={v.tampered ? 'blocked' : undefined} />
                <Stat label="Broken links" value={v.orphaned} tone={v.orphaned ? 'blocked' : undefined} />
              </div>
              <p className="mt-5 border-t pt-4 text-xs text-muted-foreground">Recomputed server-side across the firm {ago(v.checked_at, now)}. {terms().Matter} exports carry each event’s hash.</p>
            </div>
          )}
        </Panel>

        <Panel className="p-5 sm:p-6">
          <SectionTitle>How the chain works</SectionTitle>
          <div className="no-scrollbar flex items-stretch gap-1.5 overflow-x-auto pb-1">
            {['n − 2', 'n − 1', 'n'].map((n, i) => (
              <React.Fragment key={n}>
                <div className="min-w-[128px] flex-1 rounded-lg border bg-foreground/[0.025] p-2.5 font-mono text-[11px] leading-relaxed">
                  <div className="text-muted-foreground">event {n}</div>
                  <div>prev: <span className="text-muted-foreground">{['9f2c…a1', '4be0…7d', 'c81a…03'][i]}</span></div>
                  <div>hash: <span className="text-foreground">{['4be0…7d', 'c81a…03', 'e5d7…9b'][i]}</span></div>
                </div>
                {i < 2 && <Link2 className="size-3.5 shrink-0 self-center text-muted-foreground" aria-hidden />}
              </React.Fragment>
            ))}
          </div>
          <p className="mt-4 font-mono text-[11.5px] leading-relaxed text-foreground/75">hash = SHA-256(prev_hash ‖ type, summary, actor, {terms().matter}, resource, detail)</p>
          <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">Events record metadata and decisions, never privileged document text.</p>
        </Panel>
      </div>

      <section>
        <SectionTitle action={<span className="text-xs text-muted-foreground">Latest 50 · live</span>}>Recent firm events</SectionTitle>
        {error ? <ErrorNote message={error} /> : loading ? <TableSkeleton rows={8} /> : !events.length ? (
          <EmptyState title="No events yet" body={`Opening a ${terms().matter}, running a plan or changing a policy writes here.`} />
        ) : (
          <ol className="divide-y divide-border/70 rounded-xl border bg-card">
            {events.map((e) => (
              <li key={e.id} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-5 py-3.5 sm:grid-cols-[auto_1fr_auto]">
                <span className="mt-0.5">{e.actor_type === 'lisa' ? <LisaMark className="size-5 text-[10px]" /> : e.actor_type === 'user' ? <Avatar name={e.actor_label} className="size-5 text-[9px]" /> : <span className="grid size-5 place-items-center rounded-full bg-muted font-mono text-[9px] text-muted-foreground">SYS</span>}</span>
                <div className="min-w-0">
                  <p className="text-[13.5px] leading-snug"><EventLine actor={e.actor_label || e.actor_type} summary={matterText(e.summary || '')} /></p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <Mono className="text-xs">{e.type}</Mono>
                    {e.model && <span>· {e.model}</span>}
                    {!!e.cost_usd && <span title="API-equivalent cost">· {usd(e.cost_usd)} API-equiv.</span>}
                    {e.hash && <span className="font-mono text-muted-foreground/80">· #{e.hash.slice(0, 10)}</span>}
                  </p>
                </div>
                <time className="col-start-2 whitespace-nowrap text-xs text-muted-foreground nums sm:col-start-3" title={dateTime(e.created)}>{relTime(e.created, now)}</time>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Firm events, plus events on {terms().matters} you can see. Ethical walls apply here too.</p>
      </section>
    </div>
  );
}
