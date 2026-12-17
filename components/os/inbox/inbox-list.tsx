'use client';
// Inbox list rows and the labels the Inbox shares. One row per triaged email
// from the lawyer's own mailbox; the whole row opens the email.
import * as React from 'react';
import Link from 'next/link';
import { Paperclip, Reply } from 'lucide-react';
import type { InboxCategory, InboxItemRecord } from '@/lib/os/types';
import { relTime } from '@/lib/os/format';
import { cn } from '@/lib/utils';
import { terms } from '@/lib/os/country';

export type Queue = 'leads' | 'matters' | 'quarantine' | 'other';
export const QUEUES: { key: Queue; label: string }[] = [
  { key: 'leads', label: 'New leads' },
  { key: 'matters', get label() { return `For ${terms().matters}`; } },
  { key: 'quarantine', label: 'Quarantine' },
  { key: 'other', label: 'Other' },
];

export const CATEGORY_LABEL: Record<InboxCategory, string> = {
  new_lead: 'New lead',
  get existing_matter() { return `${terms().Matter} mail`; },
  court_or_registry: 'Court or registry',
  opposing_counsel: 'Other side',
  internal: 'Internal',
  spam_or_phishing: 'Spam or phishing',
  newsletter: 'Newsletter',
  other: 'Other',
  unclassified: 'Not sorted',
};

export const DONE = new Set(['imported', 'rejected', 'archived']);

export const scoreWord = (s: number) => (s >= 0.9 ? 'matches' : s >= 0.6 ? 'likely' : 'possible');

export function urgencyLabel(u: number): { label: string; className: string } | null {
  if (u >= 3) return { label: 'Urgent', className: 'bg-blocked-soft text-blocked' };
  if (u >= 2) return { label: 'Today', className: 'bg-judgment-soft text-judgment' };
  return null;
}

export function senderName(it: Pick<InboxItemRecord, 'from_name' | 'from_email'>) {
  return it.from_name?.trim() || it.from_email || 'Unknown sender';
}

export function InboxRow({ item, href, active, matterName, rowRef }: { item: InboxItemRecord; href: string; active: boolean; matterName?: string; rowRef?: (el: HTMLAnchorElement | null) => void }) {
  const urg = urgencyLabel(item.urgency || 0);
  const top = item.candidates?.[0];
  const linked = item.matter ? matterName : '';
  // The opening of the email as one line (a bare greeting like "Hello," on its own line says nothing).
  const firstLine = (item.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  const atts = (item.attachments || []).length;
  const unread = item.status === 'new';
  return (
    <Link ref={rowRef} href={href} scroll={false} aria-current={active ? 'true' : undefined}
      className={cn('group block px-5 py-3.5 outline-none transition-colors duration-(--dur-1) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        active ? 'bg-accent-soft' : 'hover:bg-foreground/[0.03]')}>
      <div className="flex items-baseline gap-2">
        {unread && <span aria-label="New" className="size-1.5 shrink-0 translate-y-[-2px] rounded-full bg-primary" />}
        <span className={cn('min-w-0 flex-1 truncate text-[13.5px]', unread ? 'font-semibold' : 'font-medium')}>{senderName(item)}</span>
        <span className="shrink-0 text-[12px] text-muted-foreground nums">{relTime(item.received_at || item.created)}</span>
      </div>
      <p className={cn('mt-0.5 truncate text-[13.5px]', unread ? 'text-foreground' : 'text-foreground/85')}>{item.subject || '(no subject)'}</p>
      {firstLine && <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{firstLine}</p>}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-muted-foreground">
        {urg && <span className={cn('rounded px-1.5 py-px font-medium', urg.className)}>{urg.label}</span>}
        {item.category && item.category !== 'unclassified' && <span>{CATEGORY_LABEL[item.category as InboxCategory]}</span>}
        {linked ? <span className="truncate text-foreground/80">{linked}</span>
          : top ? <span className="truncate">{scoreWord(top.score)} {top.name || `a ${terms().matter}`}</span> : null}
        {item.needs_reply && <span className="inline-flex items-center gap-1"><Reply className="size-3" />Reply</span>}
        {atts > 0 && <span className="inline-flex items-center gap-1 nums"><Paperclip className="size-3" />{atts}</span>}
      </div>
    </Link>
  );
}
