'use client';
// One email in the Inbox: what it says (plain text, untrusted, never HTML),
// why Nyaya Setu put it in this queue, and what the lawyer can do with it. Nyaya Setu
// reads it, drafts a reply into the lawyer's own mailbox (never sends), files
// it under a matter or imports it. Leads open the new-matter wizard.
import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Archive, ArrowLeft, ArrowUpRight, BellOff, Check, FileInput, FolderInput, Loader2, MoreHorizontal, Paperclip, RotateCcw,
  ShieldAlert, ShieldCheck, Sparkles, TriangleAlert, UserPlus, X,
} from 'lucide-react';
import type { InboxCategory, InboxItemRecord, LeadRecord, LisaJobRecord, MatterRecord } from '@/lib/os/types';
import { osApi } from '@/lib/os/pb';
import { dateTime, fileSize, relTime } from '@/lib/os/format';
import { Pill, SectionTitle } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { CATEGORY_LABEL, DONE, scoreWord, senderName, urgencyLabel } from './inbox-list';
import { terms } from '@/lib/os/country';

const CATEGORIES: InboxCategory[] = ['new_lead', 'existing_matter', 'court_or_registry', 'opposing_counsel', 'internal', 'spam_or_phishing', 'newsletter', 'other'];

export async function inboxAction(id: string, body: Record<string, unknown>) {
  return osApi<any>(`/inbox/${id}`, { method: 'POST', json: body });
}

function MatterPicker({ matters, value, onChange, label = terms().Matter }: { matters: MatterRecord[]; value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-9 w-full min-w-0 sm:w-[300px]"><SelectValue placeholder={`Choose a ${terms().matter}`} /></SelectTrigger>
      <SelectContent>
        {matters.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}{m.number ? ` (${m.number})` : ''}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function InboxDetail({ item, lead, job, matters, matterById, vendorLabel, onBack }: {
  item: InboxItemRecord;
  lead?: LeadRecord;
  job?: LisaJobRecord;
  matters: MatterRecord[];
  matterById: (id?: string) => MatterRecord | undefined;
  vendorLabel: string;
  onBack: () => void;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [fileTo, setFileTo] = React.useState(item.matter || item.candidates?.[0]?.matter || '');
  const [remember, setRemember] = React.useState(true);
  const [importOpen, setImportOpen] = React.useState(false);
  const [muteOpen, setMuteOpen] = React.useState(false);
  const quarantined = item.queue === 'quarantine';
  const done = DONE.has(item.status);
  const linked = item.matter ? matterById(item.matter) : undefined;
  const urg = urgencyLabel(item.urgency || 0);
  const reading = !!job && (job.status === 'queued' || job.status === 'running');
  const failed = job?.status === 'failed' ? job.error : '';
  const choosable = matters.filter((m) => m.status !== 'closed');

  React.useEffect(() => { setFileTo(item.matter || item.candidates?.[0]?.matter || ''); }, [item.id, item.matter, item.candidates]);

  const run = async (key: string, body: Record<string, unknown>, ok?: string) => {
    setBusy(key);
    try {
      const r = await inboxAction(item.id, body);
      if (ok) toast.success(ok);
      return r;
    } catch (e: any) {
      toast.error('Not done', { description: e?.message });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const leadAction = async (action: 'reject' | 'info_requested') => {
    if (!lead) return;
    setBusy(`lead-${action}`);
    try {
      await osApi(`/leads/${lead.id}`, { method: 'POST', json: { action } });
      toast.success(action === 'reject' ? 'Marked not a fit' : 'Marked waiting for information');
    } catch (e: any) { toast.error('Not done', { description: e?.message }); }
    finally { setBusy(null); }
  };

  const read = () => run('read', { action: 'read', ...(item.matter ? { matter: item.matter } : {}) });

  return (
    <div className="mx-auto w-full max-w-[860px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <button onClick={onBack} className="mb-6 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground lg:hidden"><ArrowLeft className="size-4" />Inbox</button>

      <header>
        <h1 className="font-serif text-[24px] leading-[1.2] tracking-[-0.015em] text-balance break-words md:text-[26px]">{item.subject || '(no subject)'}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-muted-foreground">
          {urg && <span className={cn('rounded px-1.5 py-px text-[12px] font-medium', urg.className)}>{urg.label}</span>}
          {item.category && <Pill tone={item.category === 'spam_or_phishing' ? 'blocked' : item.category === 'new_lead' ? 'primary' : 'muted'}>{CATEGORY_LABEL[item.category as InboxCategory]}</Pill>}
          {item.needs_reply && <Pill tone="judgment">Expects a reply</Pill>}
          {done && <Pill tone="muted">{item.status === 'imported' ? 'Imported' : item.status === 'rejected' ? 'Rejected' : 'Archived'}</Pill>}
          {linked && <Link href={`/matters/${linked.id}`} className="font-medium text-primary hover:underline">{linked.name}</Link>}
        </div>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13px]">
          <dt className="text-muted-foreground">From</dt>
          <dd className="min-w-0 break-words">{senderName(item)}{item.from_name && item.from_email ? <span className="text-muted-foreground"> &lt;{item.from_email}&gt;</span> : null}</dd>
          {!!item.to?.length && (<><dt className="text-muted-foreground">To</dt><dd className="min-w-0 truncate">{item.to.join(', ')}</dd></>)}
          {!!item.cc?.length && (<><dt className="text-muted-foreground">Cc</dt><dd className="min-w-0 truncate">{item.cc.join(', ')}</dd></>)}
          <dt className="text-muted-foreground">Received</dt>
          <dd>{dateTime(item.received_at || item.created)} <span className="text-muted-foreground">({relTime(item.received_at || item.created)})</span></dd>
        </dl>
        {item.web_link && (
          <a href={item.web_link} target="_blank" rel="noreferrer noopener" className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">Open in {vendorLabel}<ArrowUpRight className="size-3.5" /></a>
        )}
      </header>

      {quarantined && (
        <div role="alert" className="mt-6 flex gap-3 rounded-xl border border-blocked/30 bg-blocked-soft px-4 py-3 text-[13.5px]">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-blocked" />
          <div className="min-w-0">
            <p className="font-medium text-blocked">Quarantined</p>
            <p className="mt-0.5 text-foreground/85">{item.quarantine_reason || 'Nyaya Setu held this email back.'} Nyaya Setu does not read or import it. Links and attachments are not opened.</p>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {quarantined ? (
          <>
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run('release', { action: 'release' }, 'Released from quarantine')}>{busy === 'release' ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Release</Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run('archive', { action: 'archive' }, 'Archived')}><Archive />Keep it out</Button>
          </>
        ) : done ? (
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run('restore', { action: 'restore' }, 'Back in the inbox')}>{busy === 'restore' ? <Loader2 className="animate-spin" /> : <RotateCcw />}Restore</Button>
        ) : (
          <>
            {!lead && <Button size="sm" disabled={!!busy || reading} onClick={read}>{busy === 'read' || reading ? <Loader2 className="animate-spin" /> : <Sparkles />}{item.read ? 'Read again' : 'Read with Nyaya Setu'}</Button>}
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setImportOpen(true)}><FileInput />Import to {terms().matter}</Button>
            {item.status === 'new' && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run('reviewed', { action: 'reviewed' }, 'Marked reviewed')}><Check />Reviewed</Button>}
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run('archive', { action: 'archive' }, 'Archived')}><Archive />Archive</Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {!done && <DropdownMenuItem onSelect={() => run('reject', { action: 'reject' }, 'Rejected')}><X className="mr-2 size-4" />Reject</DropdownMenuItem>}
            {!quarantined && <DropdownMenuItem onSelect={() => run('quarantine', { action: 'quarantine' }, 'Moved to quarantine')}><ShieldAlert className="mr-2 size-4" />Move to quarantine</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setMuteOpen(true)}><BellOff className="mr-2 size-4" />Never show this sender</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Lead */}
      {lead && !quarantined && (
        <section className="mt-8 rounded-xl border bg-card p-5">
          <SectionTitle action={<Pill tone={lead.status === 'converted' ? 'ok' : lead.status === 'rejected' ? 'muted' : 'primary'}>{lead.status === 'new' ? 'New lead' : lead.status === 'info_requested' ? 'Waiting for information' : lead.status === 'converted' ? 'Converted' : 'Not a fit'}</Pill>}>Prospective client</SectionTitle>
          <p className="text-[13.5px]">{lead.name || lead.email}{lead.name && lead.email ? <span className="text-muted-foreground"> {lead.email}</span> : null}</p>
          {lead.converted_matter && <p className="mt-1 text-[13px]">Now <Link href={`/matters/${lead.converted_matter}`} className="font-medium text-primary hover:underline">{matterById(lead.converted_matter)?.name || `a ${terms().matter}`}</Link></p>}
          {lead.status !== 'converted' && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" asChild><Link href={`/matters/new?lead=${lead.id}`}><UserPlus />Open new {terms().matter}</Link></Button>
              <Button size="sm" variant="outline" disabled={!!busy || reading} onClick={read}>{busy === 'read' || reading ? <Loader2 className="animate-spin" /> : <Sparkles />}Ask for details</Button>
              {lead.status !== 'info_requested' && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => leadAction('info_requested')}>Waiting for info</Button>}
              {lead.status !== 'rejected' && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => leadAction('reject')}>Not a fit</Button>}
            </div>
          )}
          <p className="mt-3 text-[12.5px] text-muted-foreground">No {terms().matter} is opened until you submit the new-{terms().matter} form. Run the conflict check there.</p>
        </section>
      )}

      {/* Nyaya Setu reading */}
      {(reading || failed) && !item.read && (
        <div className="mt-8 flex items-center gap-2 text-[13.5px] text-muted-foreground">
          {reading ? <><Loader2 className="size-4 animate-spin" />Nyaya Setu is reading</> : <span className="text-blocked">Nyaya Setu could not read it: {failed}</span>}
        </div>
      )}
      {item.read && <LisaRead item={item} vendorLabel={vendorLabel} reading={reading} />}

      {/* The email */}
      <section className="mt-8">
        <SectionTitle>Email</SectionTitle>
        <div className="rounded-xl border bg-card px-5 py-4">
          <p className="text-[13.5px] leading-6 break-words whitespace-pre-wrap">{item.snippet || 'No text.'}</p>
          {!quarantined && (item.snippet || '').length >= 1990 && <p className="mt-3 text-[12px] text-muted-foreground">Shortened. Nyaya Setu reads the whole email when you ask.</p>}
        </div>
        {!!item.attachments?.length && (
          <ul className="mt-3 space-y-1.5">
            {item.attachments.map((a) => (
              <li key={a.id} className="flex items-center gap-2 text-[13px]">
                <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">{a.name}</span>
                <span className="shrink-0 text-muted-foreground nums">{fileSize(a.size)}</span>
                {a.risky && <Pill tone="blocked" icon={<TriangleAlert className="size-3" />}>{a.risky === 'archive' ? 'Archive, not opened' : 'Executable or macro'}</Pill>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* File under a matter */}
      {!quarantined && !done && (
        <section className="mt-8">
          <SectionTitle>File under a {terms().matter}</SectionTitle>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <MatterPicker matters={choosable} value={fileTo} onChange={setFileTo} />
            <Button size="sm" variant="outline" disabled={!fileTo || !!busy || fileTo === item.matter} onClick={() => run('link', { action: 'link', matter: fileTo, remember }, `Filed under the ${terms().matter}`)}>{busy === 'link' ? <Loader2 className="animate-spin" /> : <FolderInput />}File</Button>
          </div>
          <label className="mt-3 flex items-center gap-2 text-[13px] text-muted-foreground">
            <Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} />Remember this sender for the {terms().matter}
          </label>
        </section>
      )}

      {/* Why Nyaya Setu put it here */}
      <WhyHere item={item} busy={!!busy} onCategory={(c) => run('category', { action: 'category', category: c }, 'Moved')} />

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} item={item} matters={choosable} defaultMatter={fileTo} />

      <AlertDialog open={muteOpen} onOpenChange={setMuteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Never show mail from {item.from_email}?</AlertDialogTitle>
            <AlertDialogDescription>New mail from this sender goes straight to Done. It stays in your mailbox; only the Inbox here hides it.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { void run('mute', { action: 'mute' }, 'Sender hidden'); }}>Hide this sender</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function LisaRead({ item, vendorLabel, reading }: { item: InboxItemRecord; vendorLabel: string; reading: boolean }) {
  const r = item.read!;
  const [reply, setReply] = React.useState(r.reply || '');
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => { setReply(r.reply || ''); }, [r.reply, r.at]);

  const saveDraft = async () => {
    setSaving(true);
    try {
      const d = await inboxAction(item.id, { action: 'draft', body: reply });
      toast.success(`Draft saved in ${vendorLabel}`, { description: 'Not sent. Review and send it from your mailbox.', ...(d?.url ? { action: { label: 'Open', onClick: () => window.open(d.url, '_blank', 'noopener') } } : {}) });
    } catch (e: any) { toast.error('Draft not saved', { description: e?.message }); }
    finally { setSaving(false); }
  };

  return (
    <section className="mt-8 rounded-xl border bg-card p-5">
      <SectionTitle action={reading ? <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />Reading again</span> : r.at ? <span className="text-[12px] text-muted-foreground">{relTime(r.at)}</span> : null}>Nyaya Setu read it</SectionTitle>
      {r.injection_warning && (
        <div role="alert" className="mb-4 flex gap-2.5 rounded-lg border border-judgment/30 bg-judgment-soft px-3.5 py-2.5 text-[13px]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-judgment" />
          <p><span className="font-medium">Caution: </span>{r.injection_warning}</p>
        </div>
      )}
      {!!r.summary?.length && (
        <ul className="list-disc space-y-1 pl-5 text-[13.5px] leading-6">{r.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
      )}
      {!!r.requests?.length && (
        <div className="mt-4">
          <h3 className="text-[12.5px] font-medium text-muted-foreground">They ask for</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-[13.5px] leading-6">{r.requests.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      )}
      {!!r.deadlines?.length && (
        <div className="mt-4">
          <h3 className="text-[12.5px] font-medium text-muted-foreground">Dates found</h3>
          <ul className="mt-1 space-y-1 text-[13.5px]">{r.deadlines.map((d, i) => <li key={i}><span className="font-medium">{d.due_text}</span>: {d.title}</li>)}</ul>
          {item.matter
            ? <p className="mt-1.5 text-[12.5px] text-muted-foreground">Proposed to the {terms().matter}&apos;s dates. Approve them in <Link href="/approvals?tab=proposals" className="font-medium text-primary hover:underline">Approvals</Link>.</p>
            : <p className="mt-1.5 text-[12.5px] text-muted-foreground">File the email under a {terms().matter} and read it again to propose these dates.</p>}
        </div>
      )}
      {r.reply !== undefined && (
        <div className="mt-5">
          <label htmlFor={`reply-${item.id}`} className="text-[12.5px] font-medium text-muted-foreground">Draft reply</label>
          <Textarea id={`reply-${item.id}`} value={reply} onChange={(e) => setReply(e.target.value)} rows={8} className="mt-1.5 text-[13.5px] leading-6" />
          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            <Button size="sm" variant="outline" disabled={saving || reply.trim().length < 2} onClick={saveDraft}>{saving ? <Loader2 className="animate-spin" /> : null}Save as draft in {vendorLabel}</Button>
            {r.draft_url ? <a href={r.draft_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">Open draft<ArrowUpRight className="size-3.5" /></a> : null}
            <span className="text-[12px] text-muted-foreground">Nyaya Setu never sends it. You send it from your mailbox.</span>
          </div>
        </div>
      )}
    </section>
  );
}

function WhyHere({ item, busy, onCategory }: { item: InboxItemRecord; busy: boolean; onCategory: (c: InboxCategory) => void }) {
  const signals = (item.signals || []).filter((s) => s.detail);
  const cands = item.candidates || [];
  const d = item.decision;
  return (
    <section className="mt-8">
      <SectionTitle>Why it is here</SectionTitle>
      <div className="space-y-3 text-[13px]">
        {!!cands.length && (
          <ul className="space-y-2">
            {cands.map((c) => (
              <li key={c.matter}>
                <span className="font-medium">{c.name || `A ${terms().matter}`}</span> <span className="text-muted-foreground">({scoreWord(c.score)})</span>
                {!!c.reasons?.length && <span className="text-muted-foreground">: {c.reasons.join('; ')}</span>}
              </li>
            ))}
          </ul>
        )}
        {!!signals.length && <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">{signals.map((s, i) => <li key={i}>{s.detail}</li>)}</ul>}
        <p className="text-muted-foreground">
          {item.triaged_by === 'lawyer' ? 'You sorted this.' : d?.model ? `Sorted by rules and a decision model (${d.model}).` : d?.skipped ? `${d.skipped}.` : 'Sorted by rules.'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Wrong place?</span>
          <Select value={item.category && item.category !== 'unclassified' ? item.category : undefined} onValueChange={(v) => onCategory(v as InboxCategory)} disabled={busy}>
            <SelectTrigger aria-label="Category" className="h-8 w-[200px]"><SelectValue placeholder="Choose a category" /></SelectTrigger>
            <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c} value={c}>{CATEGORY_LABEL[c]}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
    </section>
  );
}

function ImportDialog({ open, onOpenChange, item, matters, defaultMatter }: { open: boolean; onOpenChange: (v: boolean) => void; item: InboxItemRecord; matters: MatterRecord[]; defaultMatter: string }) {
  const safe = (item.attachments || []).filter((a) => !a.risky);
  const [matter, setMatter] = React.useState(defaultMatter);
  const [includeEmail, setIncludeEmail] = React.useState(true);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [remember, setRemember] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    setMatter(defaultMatter);
    setPicked(new Set((item.attachments || []).filter((a) => !a.risky).map((a) => a.id)));
  }, [open, defaultMatter, item.attachments]);

  const submit = async () => {
    setBusy(true);
    try {
      const r = await inboxAction(item.id, { action: 'import', matter, attachments: [...picked], include_email: includeEmail, remember });
      const n = r?.created?.length || 0;
      toast.success(n ? `${n} item${n === 1 ? '' : 's'} added to the ${terms().matter}` : 'Nothing new to add', { description: r?.skipped?.length ? `Skipped: ${r.skipped.join(', ')}` : 'Nyaya Setu indexes them and reports what changed.' });
      onOpenChange(false);
    } catch (e: any) { toast.error('Not imported', { description: e?.message }); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import to a {terms().matter}</DialogTitle>
          <DialogDescription>The email and the files you choose join the {terms().matter} record. Nyaya Setu treats them as untrusted until reviewed.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <MatterPicker matters={matters} value={matter} onChange={setMatter} />
          <label className="flex items-center gap-2 text-[13.5px]"><Checkbox checked={includeEmail} onCheckedChange={(v) => setIncludeEmail(v === true)} />The email itself</label>
          {safe.length > 0 && (
            <div className="space-y-2">
              <p className="text-[12.5px] font-medium text-muted-foreground">Attachments</p>
              {safe.map((a) => (
                <label key={a.id} className="flex items-center gap-2 text-[13.5px]">
                  <Checkbox checked={picked.has(a.id)} onCheckedChange={(v) => setPicked((s) => { const n = new Set(s); if (v === true) n.add(a.id); else n.delete(a.id); return n; })} />
                  <span className="min-w-0 truncate">{a.name}</span><span className="shrink-0 text-muted-foreground nums">{fileSize(a.size)}</span>
                </label>
              ))}
            </div>
          )}
          {(item.attachments || []).some((a) => a.risky) && <p className="text-[12.5px] text-muted-foreground">Executables, macros and archives are never imported.</p>}
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground"><Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} />Remember this sender for the {terms().matter}</label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !matter || (!includeEmail && !picked.size)} onClick={submit}>{busy && <Loader2 className="animate-spin" />}Import</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
