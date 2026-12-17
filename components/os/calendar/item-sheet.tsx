'use client';
// One calendar item, opened: what it is, where, and what the lawyer can do
// with it (confirm a date Nyaya Setu found, mark it met or missed, put it in their
// own calendar, join the meeting, file an event under its matter).
import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { ArrowUpRight, CalendarPlus, Check, Loader2, MapPin, TriangleAlert, Video, Link2, Gavel } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useLiveList } from '@/lib/os/hooks';
import { hallAndItem, type CalItem, type Clash } from '@/lib/os/calendar';
import { benchLabel } from '@/lib/os/causelist';
import type { ProposalRecord } from '@/lib/os/types';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useShellData } from '@/components/os/shell/shell-data';
import { KIND_STYLE, KIND_TEXT, fmtDay, itemDay, recordId, whenLabel } from './shared';
import { cn } from '@/lib/utils';
import { terms } from '@/lib/os/country';

export function ItemSheet({ item, clashes, canWrite, onClose, onChanged }: { item: CalItem | null; clashes: Clash[]; canWrite: boolean; onClose: () => void; onChanged: () => void }) {
  const { matterById } = useShellData();
  const [busy, setBusy] = React.useState<string | null>(null);
  const links = useLiveList<ProposalRecord>('proposals', { filter: 'status = "pending" && change = "link_event"', enabled: !!item?.suggestedMatter });
  const i = item;
  const mine = i ? clashes.filter((c) => c.a === i.id || c.b === i.id) : [];
  const isDate = i && (i.kind === 'hearing' || i.kind === 'filing' || i.kind === 'deadline');
  const open = i && i.status !== 'met' && i.status !== 'missed' && i.status !== 'waived';

  const act = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try { await fn(); toast.success(done); onChanged(); } catch (e: any) { toast.error('Not done', { description: e?.message }); } finally { setBusy(null); }
  };
  const deadline = (action: string) => act(action, () => osApi(`/deadlines/${recordId(i!)}`, { method: 'PATCH', json: { action } }), action === 'confirm' ? 'Date confirmed' : `Marked ${action}`);
  const proposal = i?.suggestedMatter ? links.items.find((p) => p.payload?.event === recordId(i)) : undefined;

  return (
    <Sheet open={!!i} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-md">
        {i && (
          <>
            <SheetHeader className="border-b border-line pb-4">
              <div className="flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
                <span className={cn('size-2 rounded-full', KIND_STYLE[i.kind].dot)} />
                {KIND_TEXT[i.kind]}
                {i.unconfirmed && <span className="rounded border border-dashed border-judgment/60 px-1.5 text-judgment">unconfirmed</span>}
                {i.status && i.status !== 'open' && i.kind !== 'event' && i.status !== 'confirmed' && <span className="rounded bg-muted px-1.5 capitalize">{i.status}</span>}
              </div>
              <SheetTitle className="font-serif text-[22px] leading-tight font-normal">{i.title}</SheetTitle>
              <SheetDescription className="text-[13.5px]">
                {fmtDay(itemDay(i), { weekday: 'long', month: 'long', day: 'numeric' })} · {whenLabel(i)}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-5 p-4 text-[13.5px]">
              {mine.length > 0 && (
                <div className="space-y-1 rounded-lg border border-blocked/30 bg-blocked/[0.06] px-3 py-2.5">
                  {mine.map((c, n) => <p key={n} className="flex items-start gap-2 text-blocked"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{c.reason}</p>)}
                </div>
              )}
              <dl className="space-y-2.5">
                {i.matterName && <Row label={terms().Matter}>{i.matter ? <Link href={`/matters/${i.matter}`} className="font-medium text-primary hover:underline">{i.matterName}</Link> : i.matterName}</Row>}
                {i.court && <Row label="Court"><span className="inline-flex items-center gap-1.5"><Gavel className="size-3.5 text-muted-foreground" />{i.court}</span></Row>}
                {i.itemNo && <Row label="Listed"><span className="font-medium nums">{hallAndItem({ court_hall: i.courtHall, item_no: i.itemNo })}</span></Row>}
                {!!i.bench?.length && <Row label="Bench">{benchLabel(i.bench)}</Row>}
                {i.location && <Row label="Where"><span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5 text-muted-foreground" />{i.location}</span></Row>}
                {i.personName && <Row label="Who">{i.personName}</Row>}
              </dl>
              {i.unconfirmed && <p className="text-[12.5px] leading-5 text-muted-foreground">Nyaya Setu took this date from a document, email or hearing note. Check it against the source, then confirm.</p>}
              {i.kind === 'busy' && <p className="text-[12.5px] text-muted-foreground">A colleague's own calendar shows them busy. Titles are never shared.</p>}

              <div className="flex flex-wrap gap-2">
                {isDate && i.unconfirmed && open && <Button size="sm" onClick={() => deadline('confirm')} disabled={!!busy}>{busy === 'confirm' ? <Loader2 className="animate-spin" /> : <Check />}Confirm date</Button>}
                {isDate && open && i.status === 'open' && <Button size="sm" variant="outline" onClick={() => deadline('met')} disabled={!!busy}>{busy === 'met' && <Loader2 className="animate-spin" />}Mark met</Button>}
                {isDate && open && i.status === 'open' && <Button size="sm" variant="outline" onClick={() => deadline('missed')} disabled={!!busy}>{busy === 'missed' && <Loader2 className="animate-spin" />}Mark missed</Button>}
                {isDate && !open && <Button size="sm" variant="outline" onClick={() => deadline('reopen')} disabled={!!busy}>Reopen</Button>}
                {isDate && canWrite && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => act('cal', async () => {
                  const r = await osApi<{ url: string }>(`/deadlines/${recordId(i)}/calendar`, { method: 'POST' });
                  if (r.url) window.open(r.url, '_blank', 'noopener');
                }, 'Added to your calendar')}>{busy === 'cal' ? <Loader2 className="animate-spin" /> : <CalendarPlus />}Add to my calendar</Button>}
                {i.kind === 'task' && i.status === 'open' && <Button size="sm" onClick={() => act('task', () => osApi(`/tasks/${recordId(i)}`, { method: 'PATCH', json: { status: 'done' } }), 'Task done')} disabled={!!busy}>{busy === 'task' ? <Loader2 className="animate-spin" /> : <Check />}Mark done</Button>}
                {i.meetingUrl && <Button size="sm" asChild><a href={i.meetingUrl} target="_blank" rel="noopener noreferrer"><Video />Join</a></Button>}
                {i.webLink && <Button size="sm" variant="outline" asChild><a href={i.webLink} target="_blank" rel="noopener noreferrer"><ArrowUpRight />Open in your calendar</a></Button>}
                {i.suggestedMatter && proposal && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => act('link', () => osApi(`/proposals/${proposal.id}`, { method: 'POST', json: { action: 'approve' } }), `Linked to the ${terms().matter}`)}>{busy === 'link' ? <Loader2 className="animate-spin" /> : <Link2 />}Link to {matterById(i.suggestedMatter)?.name || `the ${terms().matter}`}</Button>}
                {i.href && i.matter && <Button size="sm" variant="ghost" asChild><Link href={i.href}>Open {terms().matter}</Link></Button>}
              </div>
              {isDate && !canWrite && <p className="text-[12px] text-muted-foreground">To put dates in your own calendar, connect it with "Add events" on in <Link href="/settings#mail" className="text-primary hover:underline">Settings</Link>.</p>}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}
