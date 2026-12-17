'use client';
// The acknowledgement, a hard stop (spec section 9): before anything on a real
// court site or a real document going out, the advocate sees exactly what will
// happen (site, action, fields and values, documents with previews, fee, a
// screenshot of the page) and ticks one box with the exact text, then Proceed.
// Cancel stops the action. No "remember my choice": every action asks again.
// POST /api/os/acks with agree and the text records it (who, when, device, a
// hash of the payload, the screenshot).
import * as React from 'react';
import { ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import type { AckKind, AckPayload, AcknowledgementRecord } from '@/components/os/round2-types';
import { pb } from '@/lib/os/pb';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { osCall, callError } from '@/components/os/round2-api';
import { ACK_KIND_LABEL, ACK_TEXT, ackBody, ackCancelBody, isAckKind, ackDocumentLine, ackFee, ackFieldRows, ackPreviewHref, screenshotSrc } from './ack';

export interface AckGiven { id: string; payload_hash?: string }

export interface AckProps {
  kind: AckKind;
  payload: AckPayload;
  matter?: string;
  browserTask?: string;
  /** The request Nyaya Setu is waiting on (a pending acknowledgement): Proceed gives it. */
  pending?: string;
  /** A screenshot URL when it is not in the payload (the ack record's file). */
  screenshot?: string | null;
  onGiven: (ack: AckGiven) => void | Promise<void>;
  onCancel: () => void;
  /** Shown already given: read only. */
  given?: { at: string; by?: string; status: string } | null;
}

/** What will happen, the box and the two buttons. Used in the sheet and on /acks/[id]. */
export function AckPanel({ kind, payload, matter, browserTask, pending, screenshot, onGiven, onCancel, given }: AckProps) {
  const [ticked, setTicked] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const fields = ackFieldRows(payload.fields);
  const docs = payload.documents || [];
  const fee = ackFee(payload.fee);
  const shot = screenshotSrc(screenshot || payload.screenshot);
  const proceed = async () => {
    if (!ticked) return;
    setBusy(true);
    const r = await osCall<{ id: string; payload_hash?: string }>('/acks', { json: ackBody({ kind, payload, matter, browserTask, pending }) });
    if (!r.ok || !r.data?.id) { setBusy(false); toast.error(callError(r)); return; }
    try { await onGiven({ id: r.data.id, payload_hash: r.data.payload_hash }); } finally { setBusy(false); }
  };
  const id = React.useId();

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13.5px]">
        {payload.site && <><dt className="text-muted-foreground">Site</dt><dd className="break-words font-medium">{payload.site}</dd></>}
        <dt className="text-muted-foreground">Action</dt>
        <dd className="font-medium">{ACK_KIND_LABEL[kind]}{payload.action && payload.action !== kind ? <span className="font-normal text-muted-foreground">: {String(payload.action)}</span> : null}</dd>
        {fee && <><dt className="text-muted-foreground">Fee</dt><dd className="font-medium nums">{fee}</dd></>}
      </dl>

      {fields.length > 0 && (
        <section>
          <h3 className="text-[12px] font-medium tracking-wide text-muted-foreground uppercase">What Nyaya Setu will enter</h3>
          <dl className="mt-2 divide-y divide-line rounded-xl border bg-card text-[13px]">
            {fields.map((f, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-3 py-2">
                <dt className="text-muted-foreground">{f.label}</dt>
                <dd className="break-words font-medium">{f.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {docs.length > 0 && (
        <section>
          <h3 className="text-[12px] font-medium tracking-wide text-muted-foreground uppercase">Documents</h3>
          <ul className="mt-2 divide-y divide-line rounded-xl border bg-card text-[13px]">
            {docs.map((d, i) => {
              const href = ackPreviewHref(d, matter);
              return (
                <li key={i} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1 break-words">{ackDocumentLine(d)}</span>
                  {href && <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-primary hover:underline">Preview<ExternalLink className="size-3" /></a>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {shot && (
        <section>
          <h3 className="text-[12px] font-medium tracking-wide text-muted-foreground uppercase">The page now</h3>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot} alt="Screenshot of the court site as it is now" className="mt-2 w-full rounded-xl border" />
        </section>
      )}

      {given ? (
        <p className="flex items-start gap-2 rounded-xl border border-ok/30 bg-ok-soft px-3 py-2.5 text-[13px]">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-ok" />
          <span>Acknowledged {new Date(String(given.at).replace(' ', 'T')).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{given.by ? ` by ${given.by}` : ''}. {given.status === 'used' ? 'Nyaya Setu has carried it out.' : given.status === 'void' ? 'It no longer applies: something changed, so a new acknowledgement is needed.' : 'Nyaya Setu can carry it out once.'}</span>
        </p>
      ) : (
        <>
          <label htmlFor={id} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 text-[13.5px] leading-5', ticked ? 'border-primary/40 bg-accent-soft' : 'bg-card')}>
            <input id={id} type="checkbox" className="mt-0.5 size-4 shrink-0" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
            <span>{ACK_TEXT}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button onClick={proceed} disabled={!ticked || busy}>{busy && <Loader2 className="animate-spin" />}Proceed</Button>
            <Button variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
          </div>
        </>
      )}
    </div>
  );
}

export function AckSheet({ open, onOpenChange, ...props }: AckProps & { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <div className="border-b p-5 pr-12">
          <SheetTitle className="text-[17px]">Check before Nyaya Setu proceeds</SheetTitle>
          <SheetDescription className="mt-1 text-[13px]">This acts on a real site or sends a real document. Nyaya Setu stops here until you agree.</SheetDescription>
        </div>
        <div className="p-5">
          <AckPanel {...props} onCancel={() => { props.onCancel(); onOpenChange(false); }} onGiven={async (a) => { await props.onGiven(a); onOpenChange(false); }} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** A request Nyaya Setu made (a pending acknowledgement), with its screenshot's address. */
export interface PendingAck { rec: AcknowledgementRecord; shot: string | null }

/** Read an acknowledgement through PocketBase (the user and the matter team may). Null while loading or when it is not there. */
export function useAckRecord(id: string | null | undefined): { ack: PendingAck | null; loading: boolean } {
  const [st, setSt] = React.useState<{ ack: PendingAck | null; loading: boolean }>({ ack: null, loading: !!id });
  React.useEffect(() => {
    if (!id) { setSt({ ack: null, loading: false }); return; }
    let gone = false;
    setSt({ ack: null, loading: true });
    void (async () => {
      const rec = await pb().collection('acknowledgements').getOne<AcknowledgementRecord>(id).catch(() => null);
      let shot: string | null = null;
      if (rec?.screenshot) {
        const token = await pb().files.getToken().catch(() => '');
        shot = pb().files.getURL(rec as any, rec.screenshot, token ? { token } : undefined);
      }
      if (!gone) setSt({ ack: rec ? { rec, shot } : null, loading: false });
    })();
    return () => { gone = true; };
  }, [id]);
  return st;
}

/** Say no to Nyaya Setu's request: the acknowledgement is void and it does not do it. */
export async function cancelAck(id: string) {
  const r = await osCall('/acks', { json: ackCancelBody(id) });
  if (!r.ok && r.status !== 409) toast.error(callError(r));
}

/**
 * The sheet for a request Nyaya Setu made in its browser (ask kind "ack"): it reads
 * the request (payload, screenshot), Proceed gives it, Cancel voids it. Nyaya Setu
 * sees the answer on the record and carries on (or stops); nothing else is sent.
 */
export function PendingAckSheet({ id, open, onOpenChange, onDone }: { id: string; open: boolean; onOpenChange: (o: boolean) => void; onDone?: (given: boolean) => void }) {
  const { ack, loading } = useAckRecord(open ? id : null);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <div className="border-b p-5 pr-12">
          <SheetTitle className="text-[17px]">Check before Nyaya Setu proceeds</SheetTitle>
          <SheetDescription className="mt-1 text-[13px]">This acts on a real site or sends a real document. Nyaya Setu stops here until you agree.</SheetDescription>
        </div>
        <div className="p-5">
          {loading ? <div className="h-48 animate-pulse rounded-xl bg-muted" /> : !ack || ack.rec.status !== 'pending' ? (
            <p className="text-[13.5px] text-muted-foreground">Nothing is waiting for your OK here. It may have been answered already, or Nyaya Setu stopped.</p>
          ) : (
            <AckPanel kind={isAckKind(ack.rec.kind) ? ack.rec.kind : 'portal_submit'} payload={ack.rec.payload || {}} matter={ack.rec.matter || undefined} pending={ack.rec.id} screenshot={ack.shot}
              onGiven={() => { onDone?.(true); onOpenChange(false); }}
              onCancel={() => { void cancelAck(ack.rec.id).then(() => onDone?.(false)); onOpenChange(false); }} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
