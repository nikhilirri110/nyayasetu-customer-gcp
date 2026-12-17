'use client';
// The always-present matter header: identity, goal, team + wall, and Nyaya Setu's
// live status bar with pause/resume.
import * as React from 'react';
import { toast } from 'sonner';
import { Pause, Play, ShieldOff, Lock, Globe2, CalendarClock } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useLiveList, useNow } from '@/lib/os/hooks';
import { useBrowserOn } from '@/components/os/features';
import { dedash, shortDate } from '@/lib/os/format';
import { terms, lawyerWord } from '@/lib/os/country';
import type { MatterRecord } from '@/lib/os/types';
import { Avatar, Dot, LisaMark, Pill } from '@/components/os/ui';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { Btn, Hint, daysUntil } from './bits';
import { MatterActions } from './archive';
import { ListenButton } from '@/components/os/listening/listen-button';

export const LISA_STATE: Record<string, { label: string; tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted'; pulse?: boolean }> = {
  running: { label: 'Running', tone: 'run', pulse: true },
  planning: { label: 'Planning', tone: 'run', pulse: true },
  waiting: { label: 'Waiting on you', tone: 'judgment' },
  blocked: { label: 'Blocked', tone: 'blocked' },
  idle: { label: 'Idle', tone: 'muted' },
};

const CLASSIFICATION: Record<string, { short: string; full: string }> = {
  privileged_confidential: { short: 'Privileged', full: 'Privileged & confidential' },
  confidential: { short: 'Confidential', full: 'Confidential' },
  internal: { short: 'Internal', full: 'Internal' },
};

type Chip = { key: string; label: string; hint: string; tone: 'muted' | 'primary' | 'blocked' | 'judgment'; icon?: React.ReactNode; className?: string };

/** The matter's standing policy, said in a word or two; the tooltip says it in full. */
function policyChips(matter: MatterRecord): Chip[] {
  const chips: Chip[] = [];
  const india = matter.region === 'IN';
  chips.push({ key: 'region', label: india ? 'India' : 'US', hint: `${terms().Matter} region: ${india ? 'India' : 'United States'}`, tone: 'muted', icon: <Globe2 className="size-3" /> });
  const cls = CLASSIFICATION[matter.classification] || CLASSIFICATION.confidential;
  chips.push({ key: 'class', label: cls.short, hint: `Classification: ${cls.full}`, tone: 'primary', icon: <Lock className="size-3" /> });
  const ai = matter.client_ai_policy?.ai_permitted;
  if (ai) {
    chips.push({
      key: 'ai',
      label: ai === 'yes' ? 'Client AI allowed' : ai === 'conditional' ? 'Client AI conditional' : 'Client AI not allowed',
      hint: ai === 'yes' ? `The client permits AI on this ${terms().matter}.` : ai === 'conditional' ? `The client permits AI on this ${terms().matter}, with conditions.` : `The client does not permit AI on this ${terms().matter}.`,
      tone: ai === 'no' ? 'blocked' : 'muted',
      className: ai === 'yes' ? 'hidden sm:inline-flex' : undefined,
    });
  }
  const send = matter.execution_policy?.class_3;
  if (send) {
    chips.push({
      key: 'send',
      label: send === 'approval' ? 'Sends need approval' : send === 'blocked' ? 'Sends blocked' : 'Sends automatic',
      hint: send === 'approval' ? `External sends wait for ${lawyerWord()} approval (${terms().matter} policy, class 3).` : send === 'blocked' ? `External sends are blocked on this ${terms().matter} (${terms().matter} policy, class 3).` : `External sends go without approval (${terms().matter} policy, class 3).`,
      tone: send === 'blocked' ? 'blocked' : 'muted',
      className: 'hidden sm:inline-flex',
    });
  }
  return chips;
}

export function MatterHeader() {
  const { matter, client, userById } = useMatter();
  const now = useNow(60_000);
  if (!matter) return null;
  const days = daysUntil(matter.target_date, now);
  const team = (matter.team || []).map((id) => userById(id)).filter(Boolean);
  const walled = (matter.walled_users || []).length;

  return (
    <header className="space-y-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            <span className="font-mono" aria-label={`${terms().MatterNumber} ${matter.number}`}>#{matter.number}</span>
            {client?.name && <><span aria-hidden>·</span><span className="max-w-full truncate">{client.name}</span></>}
            {matter.practice && <><span aria-hidden className="hidden sm:inline">·</span><span className="hidden sm:inline">{matter.practice}</span></>}
            {matter.phase && <><span aria-hidden className="hidden sm:inline">·</span><span className="hidden sm:inline">{matter.phase}</span></>}
          </div>
          <h1 className="mt-2 font-serif text-[28px] leading-[1.12] tracking-[-0.015em] text-balance sm:text-[32px]">{matter.name}</h1>
          <ul aria-label={`${terms().Matter} policy`} className="mt-3.5 flex flex-wrap items-center gap-1.5">
            {policyChips(matter).map((c) => (
              <li key={c.key} className={cn('inline-flex', c.className)}>
                <Hint label={c.hint}>
                  <span tabIndex={0} className="inline-flex cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Pill tone={c.tone} icon={c.icon}>{c.label}</Pill>
                  </span>
                </Hint>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <div className="flex -space-x-1.5">
            {team.slice(0, 6).map((u) => <Avatar key={u!.id} name={`${u!.name}, ${u!.title}`} initials={u!.initials} className="size-7 text-[10px]" />)}
          </div>
          {walled > 0 && (
            <Hint label={`${walled} ${walled === 1 ? 'person is' : 'people are'} screened from this ${terms().matter} by an ethical wall. They cannot see it, search it or receive Nyaya Setu’s output from it; every attempt is logged.`}>
              <span tabIndex={0} className="inline-flex cursor-default items-center gap-1 rounded-full border px-2 py-0.5 text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <ShieldOff className="size-3.5" aria-hidden /> {walled} screened
              </span>
            </Hint>
          )}
          <ListenButton matter={matter.id} className="h-8 px-3 text-[13px]" />
          <MatterActions />
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-8">
        <Goal text={dedash(matter.objective)} />
        {matter.target_date && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] text-muted-foreground sm:pt-0.5">
            <CalendarClock className="size-4" aria-hidden /> {shortDate(matter.target_date)}
            {days !== null && <span className={cn('nums', days <= 14 && days >= 0 && 'font-medium text-judgment', days < 0 && 'text-blocked')}>· {days >= 0 ? `${days} days to go` : `${-days} days past`}</span>}
          </span>
        )}
      </div>
    </header>
  );
}

/** The goal, clamped to two lines; a quiet toggle shows the rest only when there is more. */
function Goal({ text }: { text: string }) {
  const ref = React.useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = React.useState(false);
  const [more, setMore] = React.useState(false);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => setMore(el.scrollHeight - el.clientHeight > 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open]);
  return (
    <div className="min-w-0 max-w-[92ch]">
      <p ref={ref} id="matter-goal" className={cn('text-[15px] leading-relaxed text-pretty', !open && 'line-clamp-2')}>
        <span className="mr-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Goal</span>
        <span className={cn(!text && 'text-muted-foreground')}>{text || 'No objective yet'}</span>
      </p>
      {(more || open) && (
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="matter-goal"
          className="mt-1 rounded-sm text-[12.5px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  );
}

/** Nyaya Setu's live status line, used in the sticky bar. */
/** Nyaya Setu working in its browser for this matter: one click to watch, or to help when it is waiting. */
function BrowserTaskLink({ matter }: { matter: string }) {
  const on = useBrowserOn();
  const { items } = useLiveList<{ id: string; status: string }>('browser_tasks', { filter: `matter = "${matter}" && (status = "queued" || status = "running" || status = "waiting")`, enabled: on, limit: 1 });
  const t = items[0];
  if (!t) return null;
  const waiting = t.status === 'waiting';
  return (
    <a href={`/matters/${matter}?tab=browser&task=${t.id}`} className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium', waiting ? 'bg-judgment-soft text-judgment' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
      <Globe2 className="size-3.5" />{waiting ? 'Browser needs you' : 'Nyaya Setu is browsing'}
    </a>
  );
}

export function LisaStatusBar({ compact }: { compact?: boolean }) {
  const { matter, plan } = useMatter();
  const [busy, setBusy] = React.useState(false);
  if (!matter) return null;
  const st = LISA_STATE[matter.lisa_state] || LISA_STATE.idle;
  const act = async (action: 'pause' | 'resume') => {
    if (!plan) return;
    setBusy(true);
    try {
      await osApi(`/plans/${plan.id}`, { method: 'POST', json: { action } });
      toast.success(action === 'pause' ? 'Nyaya Setu paused. It will stop after the current unit of work.' : 'Nyaya Setu resumed');
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <div className={cn('flex min-w-0 items-center gap-2.5', compact ? 'text-[13px]' : 'text-sm')}>
      <LisaMark state={matter.lisa_state} className={compact ? 'size-5 text-[10px]' : ''} />
      <span className="inline-flex shrink-0 items-center gap-1.5 font-medium">
        <Dot tone={st.tone} pulse={st.pulse} /> Nyaya Setu · {st.label}
      </span>
      {matter.lisa_note && <span className="min-w-0 truncate text-muted-foreground" title={dedash(matter.lisa_note)}>{dedash(matter.lisa_note)}</span>}
      <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
        <BrowserTaskLink matter={matter.id} />
        {plan?.status === 'running' && <Btn variant="ghost" className="h-7 px-2" disabled={busy} onClick={() => act('pause')}><Pause /> Pause</Btn>}
        {plan?.status === 'paused' && <Btn variant="outline" className="h-7 px-2" disabled={busy} onClick={() => act('resume')}><Play /> Resume</Btn>}
      </span>
    </div>
  );
}
