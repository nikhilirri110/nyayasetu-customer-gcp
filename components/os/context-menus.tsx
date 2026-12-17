'use client';
// Right-click menus for the things people point at: matters, pages, approvals,
// work product and documents. Each wraps one element (the trigger) and takes
// the props a parent Slot passes it (a tooltip trigger), so it can sit
// between a TooltipTrigger and its Link. Text fields keep the browser menu.
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Archive, ArchiveRestore, ArrowUpRight, Briefcase, Copy, ExternalLink, FileText, Link2, Trash2 } from 'lucide-react';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { LisaMark } from '@/components/os/ui';
import { useLisaCommand } from '@/components/os/shell/command';
import { ArchiveMatterDialog, restoreMatter, useCanArchive } from '@/components/os/matter/archive';
import { isArchived } from '@/lib/os/matter-archive';
import type { MatterRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

type TriggerProps = Omit<React.ComponentProps<typeof ContextMenuTrigger>, 'children' | 'asChild'> & { children: React.ReactElement };

const absolute = (href: string) => new URL(href, window.location.origin).toString();

export async function copyText(text: string, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast.success(done); } catch { toast.error('Could not copy'); }
}

/** Open, open in a new tab and copy link: the rows every link-shaped item gets. */
function LinkItems({ href }: { href: string }) {
  const router = useRouter();
  return (
    <>
      <ContextMenuItem onSelect={() => router.push(href)}><ArrowUpRight /> Open</ContextMenuItem>
      <ContextMenuItem onSelect={() => window.open(absolute(href), '_blank', 'noopener')}><ExternalLink /> Open in new tab</ContextMenuItem>
      <ContextMenuItem onSelect={() => copyText(absolute(href), 'Link copied')}><Link2 /> Copy link</ContextMenuItem>
    </>
  );
}

/** Any link: pages in the sidebar, rows that go somewhere. `extra` adds rows below. */
export function LinkMenu({ href, label, extra, children, ...trigger }: TriggerProps & { href: string; label?: string; extra?: React.ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild {...trigger}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        {label && <ContextMenuLabel>{label}</ContextMenuLabel>}
        <LinkItems href={href} />
        {extra && <><ContextMenuSeparator />{extra}</>}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** A matter wherever it is listed: open it, ask Nyaya Setu about it, copy its number, archive or restore. */
export function MatterMenu({ matter, href, children, ...trigger }: TriggerProps & {
  matter: Pick<MatterRecord, 'id' | 'name'> & Partial<MatterRecord>;
  /** Where Open goes (a tab of the matter); defaults to the matter. */
  href?: string;
}) {
  const { open } = useLisaCommand();
  const can = useCanArchive(matter as MatterRecord);
  const [confirm, setConfirm] = React.useState(false);
  const archived = isArchived(matter);
  const to = href || `/matters/${matter.id}`;
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild {...trigger}>{children}</ContextMenuTrigger>
        <ContextMenuContent className="w-60">
          <ContextMenuLabel>{matter.name}</ContextMenuLabel>
          <LinkItems href={to} />
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => open({ matter: matter.id })}><LisaMark className="size-4" /> Ask Nyaya Setu about this {terms().matter}</ContextMenuItem>
          {matter.number && <ContextMenuItem onSelect={() => copyText(String(matter.number), `${terms().MatterNumber} copied`)}><Copy /> Copy {terms().matterNumber}</ContextMenuItem>}
          {can && matter.status && (
            <>
              <ContextMenuSeparator />
              {archived
                ? <ContextMenuItem onSelect={() => void restoreMatter(matter as MatterRecord)}><ArchiveRestore /> Restore {terms().matter}</ContextMenuItem>
                : <ContextMenuItem onSelect={() => setConfirm(true)}><Archive /> Archive {terms().matter}…</ContextMenuItem>}
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
      {can && !archived && <ArchiveMatterDialog matter={matter as MatterRecord} open={confirm} onOpenChange={setConfirm} />}
    </>
  );
}

/** A row that belongs to a matter (approval, work product, deadline): its own link, plus the matter. */
export function MatterItemMenu({ href, label, matterId, matterName, children, ...trigger }: TriggerProps & {
  href: string; label?: string; matterId?: string; matterName?: string;
}) {
  return (
    <LinkMenu href={href} label={label} {...trigger} extra={matterId ? <MatterItems matterId={matterId} matterName={matterName} /> : undefined}>
      {children}
    </LinkMenu>
  );
}

// Rendered only while the menu is open, so rows outside the app router (tests) still render.
function MatterItems({ matterId, matterName }: { matterId: string; matterName?: string }) {
  const router = useRouter();
  const { open } = useLisaCommand();
  return (
    <>
      <ContextMenuItem onSelect={() => router.push(`/matters/${matterId}`)}><Briefcase /> <span className="min-w-0 truncate">Go to {matterName || terms().matter}</span></ContextMenuItem>
      <ContextMenuItem onSelect={() => open({ matter: matterId })}><LisaMark className="size-4" /> Ask Nyaya Setu about this {terms().matter}</ContextMenuItem>
    </>
  );
}

/** A document in the matter record. */
export function DocumentMenu({ title, onOpen, onDelete, children, ...trigger }: TriggerProps & {
  title: string; onOpen: () => void; onDelete?: () => void;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild {...trigger}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <ContextMenuLabel>{title}</ContextMenuLabel>
        <ContextMenuItem onSelect={onOpen}><ArrowUpRight /> Open</ContextMenuItem>
        <ContextMenuItem onSelect={() => copyText(title, 'Name copied')}><Copy /> Copy name</ContextMenuItem>
        {onDelete && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive" onSelect={onDelete}><Trash2 /> Delete document…</ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** An issue in the register: open it, jump to its document, copy a link or its reference. */
export function IssueMenu({ title, refLabel, href, onOpen, onOpenSource, children, ...trigger }: TriggerProps & {
  title: string; refLabel?: string; href: string; onOpen: () => void; onOpenSource?: () => void;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild {...trigger}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-60">
        <ContextMenuLabel>{refLabel ? `${refLabel} · ` : ''}{title}</ContextMenuLabel>
        <ContextMenuItem onSelect={onOpen}><ArrowUpRight /> Open issue</ContextMenuItem>
        {onOpenSource && <ContextMenuItem onSelect={onOpenSource}><FileText /> Open document</ContextMenuItem>}
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => copyText(absolute(href), 'Link copied')}><Link2 /> Copy link</ContextMenuItem>
        <ContextMenuItem onSelect={() => copyText(refLabel ? `${refLabel} ${title}` : title, 'Issue copied')}><Copy /> Copy reference and title</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
