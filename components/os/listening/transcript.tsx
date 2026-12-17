'use client';
// Who said what. Each speaker has one colour everywhere (A..H, shared with the
// phone app); the badge shows the name when Nyaya Setu is sure of it (or the lawyer
// typed it) with the role under it. Tapping a badge changes the role in one tap
// or sets a name; Swap exchanges Advocate and Client. While live, the view
// follows the newest line unless the lawyer scrolled up to read, in which case
// a "New lines" pill takes them down.
import * as React from 'react';
import { ArrowDown, ArrowLeftRight } from 'lucide-react';
import { toast } from 'sonner';
import type { ConversationRecord, ConversationSegment, SpeakerRole } from '@/lib/os/types-pilot';
import { relabelSpeaker } from './api';
import { SpeakerBadge, type SpeakerChange } from './speaker-badge';
import { NEW_LINES_TEXT, initialPin, isPinned, onLines, onScroll } from './scroll-pin';
import type { SpeakerInfo } from './types';

const ORDER: SpeakerRole[] = ['advocate', 'client', 'other'];
export const nextRole = (r?: SpeakerRole): SpeakerRole => (r ? ORDER[(ORDER.indexOf(r) + 1) % ORDER.length] : 'advocate');

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

type Conv = Pick<ConversationRecord, 'id' | 'segments'> & { speakers?: SpeakerInfo[] | null };

/** Speaker label to what is known of them: the speaker list, else the role on their pieces. */
export function speakerInfo(c: Pick<Conv, 'speakers' | 'segments'>): Record<string, Partial<SpeakerInfo>> {
  const out: Record<string, Partial<SpeakerInfo>> = {};
  for (const s of c.segments || []) {
    const cur = out[s.speaker];
    if (!cur) out[s.speaker] = { label: s.speaker, ...(s.role ? { role: s.role } : {}) };
    else if (!cur.role && s.role) cur.role = s.role;
  }
  for (const s of c.speakers || []) out[s.label] = { ...out[s.label], ...s };
  return out;
}

/** Speaker label to role (kept for callers that only need roles). */
export function speakerRoles(c: Pick<Conv, 'speakers' | 'segments'>): Record<string, SpeakerRole | undefined> {
  return Object.fromEntries(Object.entries(speakerInfo(c)).map(([k, v]) => [k, v.role]));
}

/** Consecutive pieces by the same speaker read as one turn. */
export function turns(segments: ConversationSegment[]) {
  const out: { speaker: string; start: number; text: string; key: string }[] = [];
  for (const s of [...segments].sort((a, b) => a.i - b.i)) {
    const last = out[out.length - 1];
    if (last && last.speaker === s.speaker) last.text += ` ${s.text.trim()}`;
    else out.push({ speaker: s.speaker, start: s.start, text: s.text.trim(), key: `${s.i}` });
  }
  return out.filter((t) => t.text);
}

/** Height of the conversation page's bottom bar (it sets this variable), so "at the bottom" means above it. */
const bottomBar = () => {
  if (typeof window === 'undefined') return 0;
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--listening-dock-h')) || 0;
};

function useFollow(live: boolean, count: number) {
  const endRef = React.useRef<HTMLDivElement>(null);
  const [pin, setPin] = React.useState(() => initialPin(count));
  const pinRef = React.useRef(pin);
  pinRef.current = pin;
  // Our own smooth scroll passes through "not at the bottom": ignore that briefly.
  const autoUntil = React.useRef(0);

  const toEnd = React.useCallback((smooth = true) => {
    autoUntil.current = Date.now() + 900;
    endRef.current?.scrollIntoView?.({ block: 'end', behavior: smooth ? 'smooth' : 'auto' });
    setPin((s) => ({ ...s, pinned: true, pill: false }));
  }, []);

  React.useEffect(() => {
    if (!live) return;
    if (count) toEnd(false);
    const h = () => {
      const el = endRef.current;
      if (!el) return;
      const at = isPinned(el.getBoundingClientRect().top, window.innerHeight, bottomBar());
      if (!at && Date.now() < autoUntil.current) return;
      setPin((s) => onScroll(s, at));
    };
    window.addEventListener('scroll', h, { passive: true });
    window.addEventListener('resize', h);
    return () => { window.removeEventListener('scroll', h); window.removeEventListener('resize', h); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  React.useEffect(() => {
    if (!live) return;
    const r = onLines(pinRef.current, count);
    if (r.state !== pinRef.current) setPin(r.state);
    if (r.scroll) toEnd();
  }, [live, count, toEnd]);

  return { endRef, pill: live && pin.pill, toEnd };
}

export function Transcript({ conversation, live, editable = true }: { conversation: Conv; live?: boolean; editable?: boolean }) {
  const [override, setOverride] = React.useState<Record<string, Partial<SpeakerInfo>>>({});
  const [busy, setBusy] = React.useState(false);
  const base = speakerInfo(conversation);
  const info: Record<string, Partial<SpeakerInfo>> = { ...base };
  for (const [k, v] of Object.entries(override)) info[k] = { ...info[k], ...v };
  const labels = Object.keys(info).sort();
  const list = turns(conversation.segments || []);
  const { endRef, pill, toEnd } = useFollow(!!live, (conversation.segments || []).length);
  // A server update wins over our optimistic edits once it arrives.
  const serverLabels = JSON.stringify(conversation.speakers || []);
  React.useEffect(() => { setOverride({}); }, [serverLabels]);

  const relabel = async (changes: [string, SpeakerChange][]) => {
    const before = override;
    setOverride((o) => {
      const n = { ...o };
      for (const [label, ch] of changes) n[label] = { ...n[label], ...ch, ...(ch.name !== undefined ? { name: ch.name } : {}), edited: true };
      return n;
    });
    setBusy(true);
    try {
      for (const [label, ch] of changes) await relabelSpeaker(conversation.id, label, ch);
    } catch (e: any) {
      setOverride(before);
      toast.error('The speaker was not changed', { description: e?.message });
    } finally { setBusy(false); }
  };

  const adv = labels.filter((l) => info[l]?.role === 'advocate');
  const cli = labels.filter((l) => info[l]?.role === 'client');
  const canSwap = editable && adv.length === 1 && cli.length === 1;
  const change = (label: string) => (editable ? (ch: SpeakerChange) => void relabel([[label, ch]]) : undefined);

  if (!list.length) {
    return (
      <p className="py-6 text-[13px] text-muted-foreground">
        {live ? 'Listening. What is said appears here after each pause.' : 'No speech was transcribed.'}
      </p>
    );
  }

  return (
    <div>
      {labels.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="mr-1">Speakers</span>
          {labels.map((l) => <SpeakerBadge key={l} label={l} info={info[l]} onChange={change(l)} disabled={busy} />)}
          {canSwap && (
            <button type="button" disabled={busy} onClick={() => void relabel([[adv[0], { role: 'client' }], [cli[0], { role: 'advocate' }]])}
              className="inline-flex h-7 items-center gap-1 rounded-full px-2 font-medium text-foreground hover:bg-muted disabled:opacity-60">
              <ArrowLeftRight className="size-3" aria-hidden />Swap Advocate and Client
            </button>
          )}
        </div>
      )}
      <ol className="space-y-4">
        {list.map((t) => (
          <li key={t.key} className="flex flex-col gap-1.5 sm:grid sm:grid-cols-[9rem_1fr] sm:gap-x-3">
            <div className="min-w-0"><SpeakerBadge label={t.speaker} info={info[t.speaker]} onChange={change(t.speaker)} disabled={busy} /></div>
            <p className="min-w-0 text-[14px] leading-relaxed">
              <span className="mr-2 font-mono text-[11px] text-muted-foreground nums">{clock(t.start)}</span>
              {t.text}
            </p>
          </li>
        ))}
      </ol>
      <div ref={endRef} />
      {pill && (
        <div className="pointer-events-none sticky bottom-[calc(var(--listening-dock-h,0px)+1rem)] z-30 flex justify-center pt-3">
          <button type="button" onClick={() => toEnd()}
            className="glass-strong pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-foreground">
            <ArrowDown className="size-3.5" aria-hidden />{NEW_LINES_TEXT}
          </button>
        </div>
      )}
    </div>
  );
}
