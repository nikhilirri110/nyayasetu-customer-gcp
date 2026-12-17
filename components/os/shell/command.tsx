'use client';
// The Nyaya Setu command palette (⌘K / Ctrl+K). One place to jump anywhere, ask Nyaya Setu
// a question about a matter, or hand it a new objective. Matter-first: every
// instruction is bound to a matter (default: the one you are looking at).
import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Command as CommandPrimitive } from 'cmdk';
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { osApi } from '@/lib/os/pb';
import { cleanRefs } from '@/lib/os/format';
import { useShellData, lisaTone } from './shell-data';
import { Dot, LisaMark, RiskBadge } from '@/components/os/ui';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { MessageSquareText, Target, Sun, Briefcase, Stamp, Settings2, CornerDownLeft, Plus, Loader2, LibraryBig, UserCog } from 'lucide-react';
import { Plug, Inbox as InboxIcon, CalendarDays } from 'lucide-react';
import { useWorkflow } from '@/components/os/features';
import { useLiveList, useUser } from '@/lib/os/hooks';
import { terms } from '@/lib/os/country';

/** Settings, Mail and calendar, highlighted (lib/os/workflow-voice.ts uses the same path). */
const CONNECT_PATH = '/settings?connect=1#mail';

type Ctx = { open: (opts?: { query?: string; matter?: string }) => void; isMac: boolean };
const CommandCtx = React.createContext<Ctx>({ open: () => {}, isMac: true });
export const useLisaCommand = () => React.useContext(CommandCtx);

const PAGES = [
  { href: '/today', label: 'Today', icon: Sun },
  { href: '/matters', get label() { return terms().Matters; }, icon: Briefcase },
  { href: '/matters/new', get label() { return `New ${terms().matter}`; }, icon: Plus },
  { href: '/approvals', label: 'Approvals', icon: Stamp },
  { href: '/library', label: 'Library', icon: LibraryBig },
  { href: '/settings', label: 'Settings', icon: UserCog },
  { href: '/admin', label: 'Admin', icon: Settings2 },
];

// Group headings line up with the item text; items get room to breathe.
const GROUP = '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1.5';
const ITEM = 'gap-3 px-2.5 py-2';

export function LisaCommandProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [initial, setInitial] = React.useState<{ query?: string; matter?: string }>({});
  const [isMac, setIsMac] = React.useState(true);
  React.useEffect(() => { setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)); }, []);
  React.useEffect(() => {
    // Cmd+K (Mac) or Ctrl+K (Windows/Linux). e.key can be missing (autofill keydowns) or
    // non-Latin on other layouts, so fall back to the physical key; skip AltGr/Shift chords.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (e.key?.toLowerCase() !== 'k' && e.code !== 'KeyK') return;
      e.preventDefault();
      if (e.repeat) return;
      setInitial({});
      setOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const value = React.useMemo<Ctx>(() => ({ open: (o) => { setInitial(o || {}); setOpen(true); }, isMac }), [isMac]);
  return (
    <CommandCtx.Provider value={value}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="top-[max(12vh,56px)] translate-y-0 gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[640px]">
          <DialogTitle className="sr-only">Nyaya Setu</DialogTitle>
          <DialogDescription className="sr-only">Ask Nyaya Setu, give it an objective, or jump to a {terms().matter} or page.</DialogDescription>
          {open && <Palette initial={initial} onDone={() => setOpen(false)} isMac={isMac} />}
        </DialogContent>
      </Dialog>
    </CommandCtx.Provider>
  );
}

function Palette({ initial, onDone, isMac }: { initial: { query?: string; matter?: string }; onDone: () => void; isMac: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const { matters, pending, matterById } = useShellData();
  const urlMatter = pathname.match(/^\/matters\/([a-z0-9]{15})/)?.[1];
  const [query, setQuery] = React.useState(initial.query || '');
  const [matterId, setMatterId] = React.useState<string | undefined>(initial.matter || urlMatter || matters[0]?.id);
  const [busy, setBusy] = React.useState<null | 'ask' | 'objective'>(null);
  React.useEffect(() => { if (!matterId && matters[0]) setMatterId(matters[0].id); }, [matters, matterId]);
  const matter = matterById(matterId);
  const q = query.trim();
  const ql = q.toLowerCase();
  const match = (s: string) => !ql || s.toLowerCase().includes(ql);

  const go = (href: string) => { onDone(); router.push(href); };

  const submit = async (mode: 'ask' | 'objective') => {
    if (!matter || !q || busy) return;
    if (mode === 'objective' && q.length < 8) { toast.error('Describe the objective in a little more detail.'); return; }
    setBusy(mode);
    try {
      if (mode === 'ask') {
        await osApi(`/matters/${matter.id}/messages`, { method: 'POST', json: { content: q } });
        toast.success('Nyaya Setu is on it', { description: `Answering in ${matter.name}` });
        go(`/matters/${matter.id}?tab=lisa`);
      } else {
        await osApi(`/matters/${matter.id}/objective`, { method: 'POST', json: { objective: q } });
        toast.success('Objective received', { description: 'Nyaya Setu is drafting a plan for your review.' });
        go(`/matters/${matter.id}?tab=plan`);
      }
    } catch (e: any) {
      toast.error(e?.message || 'Nyaya Setu could not take that instruction');
      setBusy(null);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && q) { e.preventDefault(); submit('objective'); }
  };

  const pages = PAGES.filter((p) => match(p.label));
  const matterHits = matters.filter((m) => match(`${m.name} ${m.number}`)).slice(0, 6);
  const approvalHits = pending.filter((a) => match(`${a.title} ${matterById(a.matter)?.name || ''}`)).slice(0, 5);
  const looksLikeInstruction = q.length > 0;
  // Asking about email or the calendar: go there, or connect it in one step when it is not connected yet.
  const wf = useWorkflow();
  const me = useUser();
  const conns = useLiveList<{ id: string; features: string[]; status: string }>('connectors', { filter: me ? `user = "${me.id}"` : '', enabled: !!me && (wf.email_triage || wf.calendar) }).items;
  const aboutMail = wf.email_triage && /\b(e-?mails?|inbox|gmail|outlook|mailbox|leads?)\b/i.test(q);
  const aboutCal = wf.calendar && /\b(calendar|meetings?|schedule|appointments?|events?)\b/i.test(q);
  const hasMail = conns.some((c) => c.status === 'active' && c.features.includes('mail'));
  const hasCal = conns.some((c) => c.status === 'active' && c.features.some((f) => f === 'calendar' || f === 'calendar_write'));

  return (
    <Command shouldFilter={false} loop onKeyDown={onKeyDown} className="bg-transparent">
      <div className="flex items-center gap-3 border-b border-foreground/[0.07] px-5">
        <LisaMark className="size-5 text-[10px]" />
        <CommandPrimitive.Input
          data-slot="command-input"
          value={query}
          onValueChange={setQuery}
          placeholder="Ask Nyaya Setu, give an objective, or jump to…"
          className="h-[60px] min-w-0 flex-1 border-0 bg-transparent text-[15.5px] shadow-none outline-none ring-0 placeholder:text-muted-foreground focus:outline-none focus-visible:ring-0 focus-visible:outline-none"
        />
        {busy && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>

      {/* Matter binding: every instruction belongs to a matter. */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-b border-foreground/[0.07] px-5 py-2.5 text-xs">
        <span className="shrink-0 text-muted-foreground">{terms().Matter}</span>
        {matters.length === 0 && <span className="text-muted-foreground">No {terms().matters} yet</span>}
        {matters.map((m) => {
          const t = lisaTone(m.lisa_state);
          const on = m.id === matterId;
          return (
            <button key={m.id} type="button" onClick={() => setMatterId(m.id)}
              className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors',
                on ? 'border-primary/40 bg-primary/10 text-primary' : 'border-foreground/10 text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground')}>
              <Dot tone={t.tone} pulse={t.pulse} className="size-1.5" />
              <span className="max-w-[180px] truncate">{m.name}</span>
            </button>
          );
        })}
      </div>

      <CommandList className="max-h-[min(440px,60vh)] px-2.5 py-2.5">
        <CommandEmpty className="py-10 text-center text-sm text-muted-foreground">No matches</CommandEmpty>
        {(aboutMail || aboutCal) && (
          <CommandGroup heading={aboutMail ? 'Your email' : 'Your calendar'} className={GROUP}>
            {(aboutMail ? !hasMail : !hasCal) ? (
              <CommandItem value="__connect" onSelect={() => go(CONNECT_PATH)} className="items-start gap-3 px-2.5 py-2.5">
                <Plug className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">Connect your {aboutMail ? 'mailbox' : 'calendar'}</div>
                  <div className="truncate text-xs text-muted-foreground">{aboutMail ? 'Nyaya Setu sorts your email and drafts replies; nothing is sent without you.' : 'Your meetings next to hearings and deadlines, with clashes flagged.'} Under a minute.</div>
                </div>
              </CommandItem>
            ) : (
              <CommandItem value="__open_wf" onSelect={() => go(aboutMail ? '/inbox' : '/calendar')} className={ITEM}>
                {aboutMail ? <InboxIcon /> : <CalendarDays />}
                <span>{aboutMail ? 'Open your Inbox' : 'Open your calendar'}</span>
              </CommandItem>
            )}
          </CommandGroup>
        )}
        {looksLikeInstruction && matter && (
          <CommandGroup heading={`Nyaya Setu · ${matter.name}`} className={GROUP}>
            <CommandItem value="__ask" onSelect={() => submit('ask')} className="items-start gap-3 px-2.5 py-2.5">
              <MessageSquareText className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">Ask Nyaya Setu</div>
                <div className="truncate text-xs text-muted-foreground">Answer with citations</div>
              </div>
              <Kbd><CornerDownLeft className="size-3" /></Kbd>
            </CommandItem>
            <CommandItem value="__objective" onSelect={() => submit('objective')} className="items-start gap-3 px-2.5 py-2.5">
              <Target className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">Give Nyaya Setu this objective</div>
                <div className="truncate text-xs text-muted-foreground">Plan for your approval first</div>
              </div>
              <Kbd>{isMac ? '⌘' : 'Ctrl'}<CornerDownLeft className="size-3" /></Kbd>
            </CommandItem>
          </CommandGroup>
        )}
        {approvalHits.length > 0 && (
          <>
            {looksLikeInstruction && <CommandSeparator className="mx-2.5 my-1.5" />}
            <CommandGroup heading="Waiting for approval" className={GROUP}>
              {approvalHits.map((a) => (
                <CommandItem key={a.id} value={`a-${a.id}`} onSelect={() => go(`/approvals?id=${a.id}`)} className={ITEM}>
                  <Stamp />
                  <span className="min-w-0 flex-1 truncate">{cleanRefs(a.title)}</span>
                  <RiskBadge riskClass={a.risk_class} />
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {matterHits.length > 0 && (
          <CommandGroup heading={terms().Matters} className={GROUP}>
            {matterHits.map((m) => {
              const t = lisaTone(m.lisa_state);
              return (
                <CommandItem key={m.id} value={`m-${m.id}`} onSelect={() => go(`/matters/${m.id}`)} className={ITEM}>
                  <Dot tone={t.tone} pulse={t.pulse} />
                  <span className="min-w-0 flex-1 truncate">{m.name}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{m.number}</span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}
        {pages.length > 0 && (
          <CommandGroup heading="Go to" className={GROUP}>
            {pages.map((p) => (
              <CommandItem key={p.href} value={`p-${p.href}`} onSelect={() => go(p.href)} className={ITEM}>
                <p.icon />
                <span>{p.label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
      {/* Keyboard hints: desktop only, so phones do not get an empty strip. */}
      <div className="hidden items-center justify-end gap-4 border-t border-foreground/[0.07] px-5 py-2.5 text-[11px] text-muted-foreground sm:flex">
        <span className="inline-flex items-center gap-1"><Kbd><CornerDownLeft className="size-3" /></Kbd> ask</span>
        <span className="inline-flex items-center gap-1"><Kbd>{isMac ? '⌘' : 'Ctrl'}<CornerDownLeft className="size-3" /></Kbd> objective</span>
        <span className="inline-flex items-center gap-1"><Kbd>Esc</Kbd> close</span>
      </div>
    </Command>
  );
}

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return <kbd className={cn('inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-[5px] border border-foreground/10 bg-background/70 px-1 font-mono text-[10px] font-medium text-muted-foreground shadow-[0_1px_0_oklch(0.27_0.02_248/0.06)]', className)}>{children}</kbd>;
}
