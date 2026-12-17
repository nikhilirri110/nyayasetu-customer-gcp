'use client';
// The Nyaya Setu sidebar: wordmark, the Nyaya Setu command, primary navigation,
// the lawyer's live matter list and the user menu. Renders expanded (240px),
// collapsed (icon rail) or inside the mobile sheet.
import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Sun, Briefcase, Stamp, Settings2, Inbox, CalendarDays, PanelLeftClose, PanelLeftOpen, LogOut, Users, Check, ChevronsUpDown, Plus, LibraryBig, UserCog, Mic, SunMoon, Sun as SunIcon, Moon, Monitor, Globe, AudioLines } from 'lucide-react';
import { cn } from '@/lib/utils';
import { pb } from '@/lib/os/pb';
import { signInOrContinue } from '@/lib/os/sign-in';
import { cleanRefs } from '@/lib/os/format';
import { useLiveList, useLiveRecord, useUser } from '@/lib/os/hooks';
import type { FirmRecord } from '@/lib/os/types';
import { Dot, Avatar, LisaMark } from '@/components/os/ui';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
  DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent, DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import { useShellData, lisaTone, DEMO_USERS, DEMO_PASSWORD } from './shell-data';
import { useLisaCommand, Kbd } from './command';
import { useVoiceBridge } from '@/components/os/voice/voice-bridge';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { NyayaSetuMark } from '@/components/brand';
import { useCountry } from '@/components/os/country';
import { useBrowserOn, useWorkflow } from '@/components/os/features';
import { LinkMenu, MatterMenu } from '@/components/os/context-menus';
import { terms } from '@/lib/os/country';

const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === '1';

const ROLE_LABEL: Record<string, string> = { partner: 'Partner', associate: 'Associate', paralegal: 'Paralegal', knowledge: 'Knowledge', admin: 'Admin' };

/** The collapsed mark: the site's flag colours sweep across it now and then, like the name. */
function SiteMark() {
  const country = useCountry();
  return (
    <span data-country={country.code} className="shrink-0">
      <NyayaSetuMark weight="light" shimmer className="size-[20px] text-ink" />
    </span>
  );
}

const BRAND_MS = 8000; // how long "Nyaya Setu" shows
const FIRM_MS = 5000; // how long the firm's name shows

/** Every few seconds the name swaps between "Nyaya Setu" and the firm's name; each sweeps once in the flag colours as it arrives. */
function useBrandSwap(firmName: string | undefined) {
  const [showFirm, setShowFirm] = React.useState(false);
  React.useEffect(() => {
    if (!firmName || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShowFirm(false); return; }
    const t = window.setTimeout(() => setShowFirm((f) => !f), showFirm ? FIRM_MS : BRAND_MS);
    return () => window.clearTimeout(t);
  }, [firmName, showFirm]);
  return showFirm;
}

/** Expanded: the brand and product name, like "Google Drive", taking turns with the firm's name. Collapsed: the mark alone. */
export function Wordmark({ collapsed, className }: { collapsed?: boolean; className?: string }) {
  const country = useCountry();
  const me = useUser();
  const { record: firm } = useLiveRecord<FirmRecord>('firms', me?.firm);
  const firmName = firm?.name?.trim() || undefined;
  const showFirm = useBrandSwap(collapsed ? undefined : firmName);
  const face = (on: boolean) => cn('col-start-1 row-start-1 flex items-baseline gap-[0.3em] transition-[opacity,translate,filter] duration-500 ease-out',
    on ? 'translate-y-0 opacity-100 blur-0' : 'pointer-events-none opacity-0 blur-[2px]');
  return (
    <Link href="/today" aria-label={firmName ? `Nyaya Setu, ${firmName}` : 'Nyaya Setu'} className={cn('flex min-w-0 items-center gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/40', className)}>
      {collapsed ? <SiteMark /> : (
        <span data-country={country.code} aria-hidden className="grid min-w-0 translate-y-px whitespace-nowrap text-[18px] leading-none">
          <span className={cn(face(!showFirm), showFirm && '-translate-y-2')}>
            <span className={cn('font-serif tracking-[-0.01em] text-ink', !showFirm && 'brand-shimmer brand-shimmer-once')}>Nyaya Setu</span>
          </span>
          {firmName && (
            <span className={cn(face(showFirm), !showFirm && 'translate-y-2', 'min-w-0')}>
              <span className={cn('truncate pb-[0.15em] font-serif tracking-[-0.01em] text-ink', showFirm && 'brand-shimmer brand-shimmer-once')}>{firmName}</span>
            </span>
          )}
        </span>
      )}
    </Link>
  );
}

/** Light, dark or the system setting. next-themes keeps the choice in this browser (localStorage "theme"). */
function AppearanceMenu() {
  const { theme, setTheme } = useTheme();
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger><SunMoon className="mr-2 size-4" />Appearance</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-44">
        <DropdownMenuRadioGroup value={theme || 'light'} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light"><SunIcon className="mr-2 size-4" />Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon className="mr-2 size-4" />Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><Monitor className="mr-2 size-4" />Match system</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

export async function switchUser(email: string) {
  try {
    pb().authStore.clear();
    if (await signInOrContinue(email, DEMO_PASSWORD, '/today')) window.location.href = '/today';
  } catch (e: any) {
    toast.error(e?.message || 'Could not switch user');
    window.location.href = '/login';
  }
}

export function signOut() {
  pb().authStore.clear();
  window.location.href = '/login';
}

export function SidebarBody({ collapsed = false, onToggle, onNavigate }: { collapsed?: boolean; onToggle?: () => void; onNavigate?: () => void }) {
  const pathname = usePathname();
  const user = useUser();
  const country = useCountry();
  const { matters, mattersLoading, pending } = useShellData();
  const { open, isMac } = useLisaCommand();
  const { voice } = useVoiceBridge();
  const browserOn = useBrowserOn();
  const browserWaiting = useLiveList<{ id: string }>('browser_tasks', { filter: 'status = "waiting"', enabled: browserOn, limit: 5 }).items.length;
  const working = matters.filter((m) => m.lisa_state === 'running' || m.lisa_state === 'planning').length;
  const wf = useWorkflow();
  // Inbox badge: new leads and urgent mail waiting in the lawyer's own triage.
  const inboxWaiting = useLiveList<{ id: string }>('inbox_items', { filter: user ? `user = "${user.id}" && status = "new" && (queue = "leads" || urgency >= 2)` : '', enabled: wf.email_triage && !!user, limit: 50 }).items.length;
  const proposals = useLiveList<{ id: string }>('proposals', { filter: 'status = "pending"', enabled: !!user, limit: 50 }).items.length;

  const nav = [
    { href: '/today', label: 'Today', icon: Sun },
    ...(wf.email_triage ? [{ href: '/inbox', label: 'Inbox', icon: Inbox, badge: inboxWaiting }] : []),
    ...(wf.calendar ? [{ href: '/calendar', label: 'Calendar', icon: CalendarDays }] : []),
    { href: '/matters', label: terms().Matters, icon: Briefcase },
    { href: '/approvals', label: 'Approvals', icon: Stamp, badge: pending.length + proposals },
    ...(browserOn ? [{ href: '/browser', label: 'Browser', icon: Globe, badge: browserWaiting }] : []),
    { href: '/library', label: 'Library', icon: LibraryBig },
    { href: '/admin', label: 'Admin', icon: Settings2 },
  ];
  const isActive = (href: string) => (href === '/matters' ? pathname === '/matters' || pathname === '/matters/new' : pathname === href || pathname.startsWith(href + '/'));

  const tip = (label: React.ReactNode, node: React.ReactElement) =>
    collapsed ? (
      <Tooltip>
        <TooltipTrigger asChild>{node}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    ) : node;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn('flex h-14 shrink-0 items-center', collapsed ? 'justify-center px-2' : 'justify-between px-4')}>
        {collapsed && onToggle ? (
          // Collapsed, the mark is the expand control, where the collapse control was: hover shows the panel icon.
          <button onClick={onToggle} title="Expand sidebar" aria-label="Expand sidebar" className="group grid size-9 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40">
            <span className="col-start-1 row-start-1 transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0"><SiteMark /></span>
            <PanelLeftOpen className="col-start-1 row-start-1 size-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
          </button>
        ) : <Wordmark collapsed={collapsed} />}
        {onToggle && !collapsed && (
          <button onClick={onToggle} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Collapse sidebar">
            <PanelLeftClose className="size-4" />
          </button>
        )}
      </div>

      {/* The one Nyaya Setu command: ask, give an objective or jump (⌘K). Voice sits beside it. */}
      <div className={cn('flex shrink-0 items-center gap-1.5 pb-4', collapsed ? 'flex-col px-2' : 'px-3')}>
        {tip(<span>Ask Nyaya Setu <span className="text-muted-foreground">{isMac ? '⌘K' : 'Ctrl K'}</span></span>,
          <button
            onClick={() => { onNavigate?.(); open(); }}
            className={cn('glass-control group flex min-w-0 flex-1 items-center gap-2.5 rounded-full text-left text-[13.5px]',
              collapsed ? 'size-10 flex-none justify-center p-0' : 'h-10 px-3')}
            aria-label="Ask Nyaya Setu or give it an objective"
          >
            <LisaMark className="size-5" state={working ? 'running' : undefined} />
            {!collapsed && (
              <>
                <span className="min-w-0 flex-1 truncate text-muted-foreground group-hover:text-foreground">Ask Nyaya Setu</span>
                <Kbd>{isMac ? '⌘' : 'Ctrl'} K</Kbd>
              </>
            )}
          </button>,
        )}
        {voice.available && tip(<span>Talk to Nyaya Setu <span className="text-muted-foreground">Alt L</span></span>,
          <button
            onClick={() => { onNavigate?.(); voice.start(); }}
            className="glass-control grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground"
            aria-label="Talk to Nyaya Setu (Alt+L)"
          >
            <Mic className="size-4" />
          </button>,
        )}
      </div>

      <nav className={cn('shrink-0 space-y-0.5', collapsed ? 'px-2' : 'px-3')} aria-label="Primary">
        {nav.map((n) => {
          const active = isActive(n.href);
          return (
            <React.Fragment key={n.href}>
              {tip(n.label,
                <LinkMenu href={n.href} label={n.label}>
                <Link href={n.href} onClick={onNavigate}
                  className={cn('relative flex items-center gap-2.5 rounded-md text-[13.5px] transition-colors duration-(--dur-1)',
                    collapsed ? 'justify-center p-2' : 'px-2.5 py-1.5',
                    active ? 'bg-card font-medium text-foreground elev-1' : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground')}
                  aria-current={active ? 'page' : undefined}
                >
                  <n.icon className={cn('size-4 shrink-0', active && 'text-primary')} />
                  {!collapsed && <span className="flex-1">{n.label}</span>}
                  {!!n.badge && (collapsed
                    ? <span className="absolute top-1 right-1 size-1.5 rounded-full bg-judgment" />
                    : <span className="rounded-full bg-judgment-soft px-1.5 py-px font-mono text-[10.5px] font-semibold text-judgment tabular-nums">{n.badge}</span>)}
                </Link>
                </LinkMenu>,
              )}
            </React.Fragment>
          );
        })}
      </nav>

      <div className={cn('min-h-0 flex-1 overflow-y-auto pb-3', collapsed ? 'mt-5 px-2' : 'mt-8 px-3')}>
        {!collapsed && (
          <div className="flex items-center justify-between px-2.5 pb-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Your {terms().matters}</span>
            <Link href="/matters/new" onClick={onNavigate} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`New ${terms().matter}`}>
              <Plus className="size-3.5" />
            </Link>
          </div>
        )}
        {mattersLoading && !collapsed && (
          <div className="space-y-2 px-2.5 py-1">{[0, 1, 2].map((i) => <div key={i} className="h-4 animate-pulse rounded bg-muted" />)}</div>
        )}
        {!mattersLoading && !matters.length && !collapsed && (
          <p className="px-2.5 py-1 text-[12.5px] leading-5 text-muted-foreground">
            No open {terms().matters}. <Link href="/matters/new" onClick={onNavigate} className="font-medium text-primary hover:underline">Open one</Link>
          </p>
        )}
        <div className="space-y-0.5">
          {matters.slice(0, 12).map((m) => {
            const t = lisaTone(m.lisa_state);
            const active = pathname.startsWith(`/matters/${m.id}`);
            const note = cleanRefs(m.lisa_note || '');
            return (
              <React.Fragment key={m.id}>
                {tip(<span>{m.name} · <span className="text-muted-foreground">{t.label}</span></span>,
                  <MatterMenu matter={m}>
                  <Link href={`/matters/${m.id}`} onClick={onNavigate}
                    className={cn('flex items-center gap-2.5 rounded-md text-[13px] transition-colors',
                      collapsed ? 'justify-center p-2' : 'px-2.5 py-1.5',
                      active ? 'bg-card text-foreground elev-1' : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground')}
                    title={collapsed ? undefined : `${m.name} · ${t.label}${note ? `: ${note}` : ''}`}
                  >
                    <Dot tone={t.tone} pulse={t.pulse} />
                    {!collapsed && (
                      <>
                        <span className="min-w-0 flex-1 truncate">{m.name}</span>
                        {!!m.health?.approvals_pending && <span className="font-mono text-[10px] text-judgment tabular-nums">{m.health.approvals_pending}</span>}
                      </>
                    )}
                  </Link>
                  </MatterMenu>,
                )}
              </React.Fragment>
            );
          })}
          {!collapsed && matters.length > 12 && (
            <Link href="/matters" onClick={onNavigate} className="block rounded-md px-2.5 py-1.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground">
              View all {matters.length} {terms().matters}
            </Link>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-foreground/[0.07] p-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className={cn('flex w-full items-center gap-2.5 rounded-lg text-left outline-none hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring/40', collapsed ? 'justify-center p-1.5' : 'px-2 py-1.5')}>
              <span data-country={country.code} className="country-ring shrink-0 rounded-full p-[3.5px]"><Avatar name={user?.name} initials={user?.initials} className="size-7 text-[11px] ring-[1.5px] ring-background" /></span>
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium leading-tight">{user?.name || user?.email || 'Signed in'}</span>
                    <span className="block truncate text-[11px] leading-tight text-muted-foreground">{user?.title || ROLE_LABEL[user?.role || ''] || ''}</span>
                  </span>
                  <ChevronsUpDown className="size-3.5 text-muted-foreground" />
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-64">
            <DropdownMenuLabel className="font-normal">
              <div className="text-sm font-medium">{user?.name}</div>
              <div className="text-xs text-muted-foreground">{user?.email}</div>
              <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">{ROLE_LABEL[user?.role || ''] || user?.role}</span>
                {user?.office && <span>{user.office}</span>}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link href="/conversations" onClick={onNavigate}><AudioLines className="mr-2 size-4" />Recordings</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/settings" onClick={onNavigate}><UserCog className="mr-2 size-4" />Settings</Link></DropdownMenuItem>
            <AppearanceMenu />
            {/* Only demo accounts can switch: a real firm on a demo-mode server never sees the demo users. */}
            {DEMO_MODE && DEMO_USERS.some((d) => d.email === user?.email) && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger><Users className="mr-2 size-4" />Switch demo user</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-72">
                  {DEMO_USERS.map((d) => (
                    <DropdownMenuItem key={d.email} onSelect={() => d.email !== user?.email && switchUser(d.email)} className="items-start gap-2.5 py-2">
                      <Avatar initials={d.initials} className="mt-0.5 ring-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm">{d.name} <span className="text-muted-foreground">· {d.label}</span></span>
                        <span className="block text-xs text-muted-foreground">{d.note}</span>
                      </span>
                      {d.email === user?.email && <Check className="mt-1 size-4 text-primary" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={signOut}><LogOut className="mr-2 size-4" />Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
