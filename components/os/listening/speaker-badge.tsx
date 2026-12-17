'use client';
// A speaker's colour badge: name (or "Speaker A") over the role. Tapping it
// opens a small editor: one tap sets the role, or type a name. Edits are kept
// by Nyaya Setu (the server marks the speaker as edited).
import * as React from 'react';
import { Check } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { ROLE_LABEL, type SpeakerRole } from '@/lib/os/types-pilot';
import { badgeText, shownName, speakerStyle } from './speaker-palette';
import type { SpeakerInfo } from './types';

const ROLES: SpeakerRole[] = ['advocate', 'client', 'other'];

export const BADGE_CLS = 'bg-(--spk-bg) text-(--spk-fg) dark:bg-(--spk-bg-dark) dark:text-(--spk-fg-dark)';

export type SpeakerChange = { role?: SpeakerRole; name?: string };

function Face({ label, info }: { label: string; info?: Partial<SpeakerInfo> }) {
  const t = badgeText(label, info as SpeakerInfo | undefined);
  return (
    <>
      <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold leading-tight">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
        <span className="truncate">{t.title}</span>
      </span>
      {t.role && <span className="pl-3 text-[11px] leading-tight opacity-80">{t.role}</span>}
    </>
  );
}

export function SpeakerBadge({ label, info, onChange, disabled, className }: {
  label: string;
  info?: Partial<SpeakerInfo>;
  /** Absent: a plain badge, not editable. */
  onChange?: (change: SpeakerChange) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const t = badgeText(label, info as SpeakerInfo | undefined);
  const cls = cn('inline-flex min-w-0 max-w-[10rem] shrink-0 flex-col items-start rounded-lg px-2 py-1 text-left', BADGE_CLS, className);
  const style = speakerStyle(label) as React.CSSProperties;
  if (!onChange) return <span className={cls} style={style} data-speaker={label}><Face label={label} info={info} /></span>;

  const role = info?.role as SpeakerRole | undefined;
  const saveName = () => {
    const v = name.trim().slice(0, 80);
    if (v === shownName(info as SpeakerInfo)) { setOpen(false); return; }
    onChange({ name: v });
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setName(shownName(info as SpeakerInfo)); }}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} className={cn(cls, 'transition-[filter] hover:brightness-95 disabled:opacity-60 dark:hover:brightness-110')} style={style} data-speaker={label}
          aria-label={`${t.title}${t.role ? `, ${t.role}` : ''}. Change role or name`}>
          <Face label={label} info={info} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3">
        <p className="text-[12px] text-muted-foreground">Speaker {label}</p>
        <div role="group" aria-label="Role" className="mt-2 grid grid-cols-3 gap-1">
          {ROLES.map((r) => (
            <button key={r} type="button" aria-pressed={role === r} onClick={() => { if (role !== r) onChange({ role: r }); setOpen(false); }}
              className={cn('inline-flex h-8 items-center justify-center gap-1 rounded-md border text-[12.5px] font-medium transition-colors',
                role === r ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-card hover:bg-muted')}>
              {role === r && <Check className="size-3" aria-hidden />}{ROLE_LABEL[r]}
            </button>
          ))}
        </div>
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
          <label htmlFor={`spk-name-${label}`} className="text-[12px] text-muted-foreground">Name</label>
          <div className="mt-1 flex gap-1.5">
            <input id={`spk-name-${label}`} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={`Speaker ${label}`}
              className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-[13px] outline-none focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/20" />
            <button type="submit" className="inline-flex h-8 shrink-0 items-center rounded-md bg-primary px-2.5 text-[12.5px] font-medium text-primary-foreground hover:bg-primary/90">Save</button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
