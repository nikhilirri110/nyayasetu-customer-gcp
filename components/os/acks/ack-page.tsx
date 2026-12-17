'use client';
// /acks/[id] (push ack_needed, "Nyaya Setu needs your OK to submit..."): the
// acknowledgement waiting for the advocate.
import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { useDirectory } from '@/lib/os/hooks';
import type { AcknowledgementRecord } from '@/components/os/round2-types';
import type { BrowserTask } from '@/components/os/browser/workspace';
import { AckPanel, cancelAck } from './ack-sheet';
import { isAckKind } from './ack';
import { terms } from '@/lib/os/country';

type State =
  | { kind: 'loading' }
  | { kind: 'ack'; rec: AcknowledgementRecord; shot: string | null }
  | { kind: 'none' };

async function loadAck(id: string): Promise<{ rec: AcknowledgementRecord; shot: string | null } | null> {
  const rec = await pb().collection('acknowledgements').getOne<AcknowledgementRecord>(id).catch(() => null);
  if (!rec) return null;
  let shot: string | null = null;
  if (rec.screenshot) {
    const token = await pb().files.getToken().catch(() => '');
    shot = pb().files.getURL(rec as any, rec.screenshot, token ? { token } : undefined);
  }
  return { rec, shot };
}

/**
 * The id is the acknowledgement (push ack_needed links /m/acks/<ack id>). A
 * pending one is Nyaya Setu's request: Proceed gives it (POST /api/os/acks with its
 * id, the payload shown and the exact text), Cancel voids it; Nyaya Setu reads the
 * answer on the record and carries on or stops. Any other status shows read
 * only. An older link may name the browser task: its waiting request is used.
 */
export function AckPage({ id }: { id: string }) {
  const [st, setSt] = React.useState<State>({ kind: 'loading' });
  const [done, setDone] = React.useState<'given' | 'cancelled' | null>(null);
  const { byId } = useDirectory();
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      let hit = await loadAck(id);
      if (!hit) {
        const task = await pb().collection('browser_tasks').getOne<BrowserTask>(id).catch(() => null);
        if (task && task.status === 'waiting' && task.ask?.kind === 'ack' && task.ask.ack) hit = await loadAck(task.ask.ack);
      }
      if (!cancelled) setSt(hit ? { kind: 'ack', ...hit } : { kind: 'none' });
    })();
    return () => { cancelled = true; };
  }, [id]);
  React.useEffect(() => { document.title = 'Your OK · Nyaya Setu'; }, []);

  const matterId = st.kind === 'ack' ? st.rec.matter : '';
  const back = matterId ? `/matters/${matterId}?tab=court` : '/today';
  const pending = st.kind === 'ack' && st.rec.status === 'pending';
  return (
    <div className="mx-auto w-full max-w-[640px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <Link href={back} className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />{matterId ? `Back to the ${terms().matter}` : 'Today'}</Link>
      <h1 className="mt-3 flex items-center gap-2 font-serif text-[26px] leading-tight tracking-[-0.015em]"><ShieldCheck className="size-6 text-primary" />Check before Nyaya Setu proceeds</h1>
      <div className="mt-6">
        {st.kind === 'loading' && <div className="h-64 animate-pulse rounded-xl bg-muted" />}
        {st.kind === 'none' && <p className="text-[14px] text-muted-foreground">Nothing is waiting for your OK here. It may have been answered already, or Nyaya Setu stopped the task.</p>}
        {st.kind === 'ack' && done && (
          <p className="text-[14px]">{done === 'given' ? `Thank you. Nyaya Setu carries on and you can watch on the ${terms().matter} page.` : 'Stopped. Nyaya Setu will not do this.'} <Link href={back} className="text-primary hover:underline">Open the {terms().matter}</Link></p>
        )}
        {st.kind === 'ack' && !done && pending && (
          <AckPanel kind={isAckKind(st.rec.kind) ? st.rec.kind : 'portal_submit'} payload={st.rec.payload || {}} matter={st.rec.matter || undefined} pending={st.rec.id} screenshot={st.shot}
            onGiven={() => setDone('given')}
            onCancel={async () => { await cancelAck(st.rec.id); setDone('cancelled'); }} />
        )}
        {st.kind === 'ack' && !done && !pending && (
          <AckPanel kind={isAckKind(st.rec.kind) ? st.rec.kind : 'portal_submit'} payload={st.rec.payload || {}} matter={st.rec.matter} screenshot={st.shot}
            given={{ at: st.rec.given_at || st.rec.created, by: byId(st.rec.user)?.name, status: st.rec.status }} onGiven={() => {}} onCancel={() => {}} />
        )}
      </div>
    </div>
  );
}
