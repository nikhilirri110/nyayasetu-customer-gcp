'use client';
// The Outlook task pane.
// Read mode:    Summary · Reply · File (add to matter)
// Compose mode: Improve the draft in place.
// Nothing is ever sent: replies open in Outlook's reply form for the lawyer.
import * as React from 'react';
import { AlertTriangle, Check, FileText, FolderInput, ListChecks, Paperclip, Reply, Sparkles, WandSparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AuditLine, Btn, Chip, ErrorNote, fieldCls, Label, Panel, PaneHeader, TabBar, Working, type TabDef, plural } from '../kit';
import { addinFetch, ApiError, useLisaCall, useSession, webUrl, type AddinMatter } from '../session';
import { createMailStore, officeMail, openExternal, previewMail, type MailAdapter, type MailItem } from '../office';
import { PreviewMessage } from '../preview-canvas';
import { PaneFrame } from '../frame';
import { uploadToMatter } from '../word/save';
import { plain } from '../answer';
import { terms } from '@/lib/os/country';

interface EmailResult { summary: string[]; requests: string[]; deadlines: { title: string; due_text: string }[]; reply: string; injection_warning: string }

type Tab = 'summary' | 'reply' | 'file';
const TABS: TabDef<Tab>[] = [
  { id: 'summary', label: 'Summary', icon: ListChecks },
  { id: 'reply', label: 'Reply', icon: Reply },
  { id: 'file', label: 'File', icon: FolderInput },
];

// ── Matter suggestion: names, numbers and parties found in the email ───────
const STOP = new Set(['project', 'matter', 'acquisition', 'series', 'the', 'and', 'inc', 'llc', 'ltd', 'limited', 'corp', 'corporation', 'company', 'holdings', 'group', 'fund', 'partners', 'private', 'with', 'from']);
function keysFor(m: AddinMatter) {
  const words = [m.name, ...m.parties, m.client].join(' ').split(/[^A-Za-z0-9-]+/).filter((w) => w.length >= 4 && !STOP.has(w.toLowerCase()));
  return [...new Set([...words.map((w) => w.toLowerCase()), ...(m.number ? [m.number.toLowerCase()] : [])])];
}
export function suggestMatter(matters: AddinMatter[], item: MailItem): AddinMatter | null {
  const subject = item.subject.toLowerCase();
  const body = item.body.slice(0, 20000).toLowerCase();
  let best: { m: AddinMatter; score: number } | null = null;
  for (const m of matters) {
    let score = 0;
    for (const k of keysFor(m)) {
      const re = new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
      score += (subject.match(re)?.length || 0) * 3 + Math.min(5, body.match(re)?.length || 0);
    }
    if (score > 0 && (!best || score > best.score)) best = { m, score };
  }
  return best?.m || null;
}

function emlOf(item: MailItem) {
  const date = item.date ? new Date(item.date).toUTCString() : new Date().toUTCString();
  const hdr = [
    `From: ${item.from}${item.fromEmail && !item.from.includes('<') ? ` <${item.fromEmail}>` : ''}`,
    item.to.length ? `To: ${item.to.join(', ')}` : '',
    item.cc.length ? `Cc: ${item.cc.join(', ')}` : '',
    `Subject: ${item.subject}`,
    `Date: ${date}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
  ].filter(Boolean).join('\r\n');
  const name = `${(item.subject || 'Email').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Email'}.eml`;
  return new File([`${hdr}\r\n\r\n${item.body.replace(/\r?\n/g, '\r\n')}`], name, { type: 'message/rfc822' });
}

const FILEABLE = /\.(docx|pdf)$/i;

export function OutlookPane({ preview }: { preview: boolean }) {
  const { session, matterId, setMatter } = useSession();
  const store = React.useMemo(() => createMailStore(), []);
  const mail = React.useMemo<MailAdapter>(() => (preview ? previewMail(store) : officeMail()), [preview, store]);
  const [item, setItem] = React.useState<MailItem | null>(null);
  const [itemErr, setItemErr] = React.useState('');
  const [tab, setTab] = React.useState<Tab>('summary');
  const [dismissed, setDismissed] = React.useState(false);
  const [version, setVersion] = React.useState(0);

  // Preview: a real matter document stands in for the email body.
  const candidates = React.useMemo(() => (matterId ? [matterId] : (session?.matters || []).map((m) => m.id)), [matterId, session?.matters]);
  React.useEffect(() => {
    if (!preview || !candidates.length) return;
    let cancelled = false;
    store.set({ status: 'loading' });
    (async () => {
      let last = `No ${terms().matter} has an indexed document yet`;
      for (const m of candidates) {
        try {
          const r = await addinFetch<{ title: string; text: string }>(`/sample?matter=${m}`);
          if (cancelled) return;
          store.set({
            status: 'ready',
            item: { mode: 'read', from: 'Preview sample', fromEmail: 'preview@councilgpt.local', to: [session?.user.email || ''], cc: [], subject: r.title, date: new Date().toISOString(), body: r.text.slice(0, 12000), attachments: [] },
          });
          setVersion((v) => v + 1);
          return;
        } catch (e: any) { last = e.message; }
      }
      if (!cancelled) store.set({ status: 'error', error: last });
    })();
    return () => { cancelled = true; };
  }, [preview, candidates, store, session?.user.email]);

  const load = React.useCallback(async () => {
    if (mail.kind === 'preview' && !store.get().item) return;
    try { setItem(await mail.read()); setItemErr(''); setDismissed(false); } catch (e: any) { setItem(null); setItemErr(e.message); }
  }, [mail, store]);
  React.useEffect(() => { load(); }, [load, version]);
  React.useEffect(() => mail.onItemChanged(() => setVersion((v) => v + 1)), [mail]);

  const suggestion = React.useMemo(() => (item && session && item.mode === 'read' ? suggestMatter(session.matters, item) : null), [item, session]);
  const showSuggest = suggestion && suggestion.id !== matterId && !dismissed;

  const canvas = <PreviewMessage store={store} />;

  if (item?.mode === 'compose') {
    return (
      <PaneFrame preview={preview} canvas={canvas}>
        <PaneHeader preview={preview} hostLabel="Outlook" />
        <ImprovePanel mail={mail} onChanged={() => setVersion((v) => v + 1)} />
      </PaneFrame>
    );
  }

  return (
    <PaneFrame preview={preview} canvas={canvas}>
      <PaneHeader preview={preview} hostLabel="Outlook">
        <TabBar tabs={TABS} value={tab} onChange={setTab} />
      </PaneHeader>
      {item && (
        <div className="border-b px-3 py-2.5">
          <p className="truncate text-[13px] font-medium" title={item.subject}>{item.subject || '(no subject)'}</p>
          <p className="truncate text-xs text-muted-foreground" title={item.fromEmail}>{item.from}{item.attachments.length ? ` · ${plural(item.attachments.length, 'attachment')}` : ''}</p>
          {showSuggest && (
            <div className="mt-2 flex items-center gap-2 rounded-md bg-primary/6 px-2.5 py-1.5 text-xs">
              <Sparkles className="size-3.5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">Looks like <span className="font-medium">{suggestion.name}</span></span>
              <Btn size="sm" tone="ghost" className="h-6 text-primary" onClick={() => setMatter(suggestion.id)}>Use</Btn>
              <button aria-label="Dismiss suggestion" onClick={() => setDismissed(true)} className="grid size-6 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/45"><X className="size-3.5" /></button>
            </div>
          )}
        </div>
      )}
      {itemErr && <div className="p-3"><ErrorNote error={itemErr} onRetry={load} /></div>}
      {!item && !itemErr && <div className="space-y-2 p-3" aria-hidden>{[80, 50].map((w) => <div key={w} className="h-3 rounded bg-muted motion-safe:animate-pulse" style={{ width: `${w}%` }} />)}</div>}
      {item && (
        <SummaryAndReply key={`${item.subject}|${version}`} item={item} mail={mail} tab={tab} />
      )}
    </PaneFrame>
  );
}

function SummaryAndReply({ item, mail, tab }: { item: MailItem; mail: MailAdapter; tab: Tab }) {
  const { matterId } = useSession();
  const summary = useLisaCall<EmailResult>();
  const reply = useLisaCall<EmailResult>();
  const [instruction, setInstruction] = React.useState('');
  const [draft, setDraft] = React.useState('');
  const [opened, setOpened] = React.useState(false);

  const payload = (extra: Record<string, unknown> = {}) => ({
    matter: matterId || undefined, from: `${item.from} <${item.fromEmail}>`, subject: item.subject, body: item.body, surface: 'outlook', ...extra,
  });
  const stages = ['Reading the email…', ...(matterId ? [`Checking the ${terms().matter} record…`] : []), 'Pulling out requests and deadlines…'];
  const replyStages = ['Reading the email…', ...(matterId ? [`Checking the ${terms().matter} record…`] : []), 'Drafting a reply for your review…'];

  const summarize = () => summary.run((signal) => addinFetch<EmailResult>('/email', { method: 'POST', signal, json: payload() }));
  async function draftReply(instr = instruction) {
    setOpened(false);
    if (!instr.trim() && summary.data?.reply) { setDraft(summary.data.reply); reply.setData(summary.data); return; }
    const r = await reply.run((signal) => addinFetch<EmailResult>('/email', { method: 'POST', signal, json: payload({ instruction: instr.trim() || undefined }) }));
    if (r) setDraft(plain(r.reply));
  }

  const warn = summary.data?.injection_warning || reply.data?.injection_warning;

  return (
    <>
      <div hidden={tab !== 'summary'}>
        <Panel id="summary">
          {warn && <Injection text={warn} />}
          {!summary.data && !summary.busy && (
            <Btn tone="primary" className="w-full" onClick={summarize}><ListChecks /> Summarize</Btn>
          )}
          {summary.busy && <Working stages={stages} startedAt={summary.startedAt} onStop={summary.stop} />}
          {summary.error && <ErrorNote error={summary.error} onRetry={summarize} />}
          {summary.data && (
            <div className="space-y-4">
              <Section title="Summary">
                <ul className="space-y-1.5 text-[13px] leading-relaxed">
                  {summary.data.summary.map((s, i) => <li key={i} className="flex gap-2"><span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-foreground/40" /><span className="text-pretty">{s}</span></li>)}
                </ul>
              </Section>
              {summary.data.requests.length > 0 && (
                <Section title="They ask">
                  <ol className="space-y-1.5 text-[13px] leading-relaxed">
                    {summary.data.requests.map((s, i) => <li key={i} className="flex gap-2"><span className="w-4 shrink-0 font-mono text-[11px] leading-5 text-muted-foreground">{i + 1}</span><span className="text-pretty">{s}</span></li>)}
                  </ol>
                </Section>
              )}
              {summary.data.deadlines.length > 0 && (
                <Section title="Deadlines">
                  <ul className="divide-y rounded-md border">
                    {summary.data.deadlines.map((d, i) => (
                      <li key={i} className="flex items-baseline justify-between gap-3 px-2.5 py-1.5 text-[13px]">
                        <span className="min-w-0 text-pretty">{d.title}</span>
                        <span className="shrink-0 font-medium text-judgment tabular-nums">{d.due_text}</span>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
              <Btn size="sm" tone="ghost" onClick={summarize}>Summarize again</Btn>
              <AuditLine />
            </div>
          )}
        </Panel>
      </div>

      <div hidden={tab !== 'reply'}>
        <Panel id="reply">
          {warn && <Injection text={warn} />}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Reply presets">
            {['Acknowledge and confirm next steps', 'Push back firmly', 'Ask for more time', 'Request the missing documents'].map((p) => (
              <Chip key={p} active={instruction === p} onClick={() => { setInstruction(p); draftReply(p); }}>{p}</Chip>
            ))}
          </div>
          <div>
            <Label htmlFor="rp-inst">Instruction</Label>
            <textarea id="rp-inst" rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) draftReply(); }}
              placeholder="Agree to the extension if they confirm the consent timetable"
              className={cn(fieldCls, 'resize-y py-2 leading-snug')} />
          </div>
          <Btn tone="primary" className="w-full" onClick={() => draftReply()} disabled={reply.busy}><Reply /> Draft reply</Btn>
          {reply.busy && <Working stages={replyStages} startedAt={reply.startedAt} onStop={reply.stop} />}
          {reply.error && <ErrorNote error={reply.error} onRetry={() => draftReply()} />}
          {draft && !reply.busy && (
            <div className="space-y-2.5">
              <textarea aria-label="Reply draft" value={draft} onChange={(e) => { setDraft(e.target.value); setOpened(false); }}
                rows={Math.min(18, Math.max(8, draft.split('\n').length + 2))}
                className={cn(fieldCls, 'resize-y py-2 text-[13px] leading-relaxed')} />
              <Btn tone="primary" className="w-full" onClick={async () => { await mail.openReply(draft); setOpened(true); }}>
                {opened ? <><Check /> Reply opened. Review and send</> : <><Reply /> Open reply</>}
              </Btn>
              <p className="text-[11px] text-muted-foreground">Opens Outlook’s reply form. Nothing is sent until you send it.</p>
              <AuditLine />
            </div>
          )}
        </Panel>
      </div>

      <div hidden={tab !== 'file'}>
        <FilePanel item={item} mail={mail} />
      </div>
    </>
  );
}

function Injection({ text }: { text: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg bg-blocked-soft px-3 py-2.5 text-[13px] text-blocked">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div>
        <p className="font-medium">Instructions aimed at AI found in this email</p>
        <p className="mt-0.5 text-blocked/90 text-pretty">{text} Nyaya Setu ignored them. Treat the email with care.</p>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-semibold tracking-[0.07em] text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

function FilePanel({ item, mail }: { item: MailItem; mail: MailAdapter }) {
  const { matter, expired } = useSession();
  const fileable = item.attachments.filter((a) => FILEABLE.test(a.name));
  const [picked, setPicked] = React.useState<Record<string, boolean>>(() => Object.fromEntries(fileable.map((a) => [a.id, true])));
  const [state, setState] = React.useState<'idle' | 'working' | 'done'>('idle');
  const [error, setError] = React.useState<ApiError | null>(null);
  const [count, setCount] = React.useState(0);

  if (!matter) {
    return (
      <Panel id="file">
        <div className="rounded-lg border border-dashed px-4 py-8 text-center">
          <p className="text-[13px] font-medium">Pick a {terms().matter}</p>
          <p className="mt-1 text-xs text-muted-foreground">Choose the {terms().matter} above to file this email to its record.</p>
        </div>
      </Panel>
    );
  }

  async function file() {
    if (!matter) return;
    setState('working'); setError(null);
    try {
      const files = [emlOf(item)];
      for (const a of fileable) if (picked[a.id]) { const f = await mail.attachment(a); if (f) files.push(f); }
      await uploadToMatter(matter.id, files, { folder: 'correspondence', origin: 'email' });
      setCount(files.length);
      setState('done');
    } catch (e: any) {
      const err = e instanceof ApiError ? e : new ApiError(500, e?.message || 'Could not file this email');
      if (err.status === 401) expired();
      setError(err); setState('idle');
    }
  }

  return (
    <Panel id="file">
      <ul className="divide-y rounded-lg border bg-card">
        <li className="flex items-center gap-2 px-3 py-2 text-[13px]"><FileText className="size-3.5 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">This email (.eml)</span><Check className="size-3.5 text-ok" /></li>
        {item.attachments.map((a) => {
          const ok = FILEABLE.test(a.name) && mail.capabilities.attachments;
          return (
            <li key={a.id} className="flex items-center gap-2 px-3 py-2 text-[13px]">
              <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
              <label className={cn('flex min-w-0 flex-1 items-center gap-2', !ok && 'text-muted-foreground')}>
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                {ok ? <input type="checkbox" checked={!!picked[a.id]} onChange={(e) => setPicked((p) => ({ ...p, [a.id]: e.target.checked }))} className="size-3.5 accent-[var(--primary)]" />
                  : <span className="text-[11px]">{FILEABLE.test(a.name) ? 'Needs newer Outlook' : 'Not filed'}</span>}
              </label>
            </li>
          );
        })}
      </ul>
      {state === 'done' ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-lg bg-ok-soft px-3 py-2.5 text-[13px] text-ok">
            <Check className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">Filed {plural(count, 'item')} to {matter.name}</p>
              <p className="mt-0.5 text-ok/90">Nyaya Setu will check what this changes on the {terms().matter} and report back.</p>
            </div>
          </div>
          <Btn onClick={() => openExternal(webUrl(`/matters/${matter.id}?tab=documents`))}>Open {terms().matter}</Btn>
        </div>
      ) : (
        <>
          <Btn tone="primary" className="w-full" onClick={file} disabled={state === 'working' || mail.kind === 'preview'}>
            <FolderInput /> {state === 'working' ? 'Filing…' : `Add to ${matter.name}`}
          </Btn>
          <p className="text-xs leading-relaxed text-muted-foreground text-pretty">
            {mail.kind === 'preview'
              ? `Preview: the sample is already on the ${terms().matter}, so filing is off here. In Outlook this files the email and its Word/PDF attachments to correspondence.`
              : 'Files to correspondence. Nyaya Setu reads it and reports what changed.'}
          </p>
        </>
      )}
      {error && <ErrorNote error={error} onRetry={file} />}
    </Panel>
  );
}

function ImprovePanel({ mail, onChanged }: { mail: MailAdapter; onChanged: () => void }) {
  const { matterId } = useSession();
  const call = useLisaCall<{ title: string; text: string; notes: string[] }>();
  const [instruction, setInstruction] = React.useState('');
  const [text, setText] = React.useState('');
  const [applied, setApplied] = React.useState(false);
  const [empty, setEmpty] = React.useState(false);

  async function go(instr = instruction) {
    const cur = await mail.read();
    if (!cur.body.trim()) { setEmpty(true); return; }
    setEmpty(false); setApplied(false);
    const r = await call.run((signal) => addinFetch('/draft', {
      method: 'POST', signal,
      json: {
        matter: matterId || undefined, surface: 'outlook',
        instruction: `Improve this email draft${instr.trim() ? `: ${instr.trim()}` : ''}. Keep the lawyer's meaning and facts; return only the email body, no subject line.`,
        context: `Subject: ${cur.subject}\nTo: ${cur.to.join(', ')}\n\n${cur.body}`,
      },
    }));
    if (r) setText(plain(r.text));
  }

  return (
    <Panel id="improve">
      <p className="font-serif text-[17px] leading-snug">Improve your draft</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Presets">
        {['Tighter', 'More formal', 'Warmer', 'Firmer'].map((p) => <Chip key={p} active={instruction === p} onClick={() => { setInstruction(p); go(p); }}>{p}</Chip>)}
      </div>
      <textarea aria-label="Instruction" rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)}
        placeholder="Make the ask on the consent timetable explicit" className={cn(fieldCls, 'resize-y py-2 leading-snug')} />
      <Btn tone="primary" className="w-full" onClick={() => go()} disabled={call.busy}><WandSparkles /> Improve</Btn>
      {empty && <p role="alert" className="text-[13px] text-judgment">Write a rough draft in the message first.</p>}
      {call.busy && <Working stages={['Reading your draft…', 'Tightening the language…']} startedAt={call.startedAt} onStop={call.stop} />}
      {call.error && <ErrorNote error={call.error} onRetry={() => go()} />}
      {text && !call.busy && (
        <div className="space-y-2.5">
          <textarea aria-label="Improved draft" value={text} onChange={(e) => { setText(e.target.value); setApplied(false); }}
            rows={Math.min(18, Math.max(8, text.split('\n').length + 2))} className={cn(fieldCls, 'resize-y py-2 text-[13px] leading-relaxed')} />
          <Btn tone="primary" className="w-full" onClick={async () => { await mail.setBody(text); setApplied(true); onChanged(); }}>
            {applied ? <><Check /> Draft replaced</> : 'Replace my draft'}
          </Btn>
          <AuditLine />
        </div>
      )}
    </Panel>
  );
}
