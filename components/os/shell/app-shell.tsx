'use client';
// App shell for Nyaya Setu: client-side auth gate (the PocketBase token lives
// in the browser), shared live data, the Nyaya Setu command palette, the evidence
// drawer and the sidebar (collapsible on desktop, a sheet on mobile).
import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Menu } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { EvidenceProvider } from '@/components/os/evidence-drawer';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { TooltipProvider } from '@/components/ui/tooltip';
import { LisaMark } from '@/components/os/ui';
import { cn } from '@/lib/utils';
import { ShellDataProvider } from './shell-data';
import { LisaCommandProvider, useLisaCommand } from './command';
import { SidebarBody, Wordmark } from './sidebar';
import { VoiceBridgeProvider } from '@/components/os/voice/voice-bridge';
import { LisaPet } from '@/components/os/voice/lisa-pet';
import { ListeningProvider } from '@/components/os/listening/listening-provider';
import { IdentityPrompt } from '@/components/os/identity/identity-prompt';
import { terms } from '@/lib/os/country';
import { LicenseBanner } from './license-banner';

type AuthState = 'checking' | 'ok';

function useAuthGate(): AuthState {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = React.useState<AuthState>('checking');
  React.useEffect(() => {
    const toLogin = () => router.replace(`/login?next=${encodeURIComponent(pathname || '/today')}`);
    if (!pb().authStore.isValid) { toLogin(); return; }
    // The platform owner has no firm and no matters: send them to their own area.
    const rec: any = pb().authStore.record;
    if (rec?.platform_admin && !rec?.firm) { router.replace('/platform'); return; }
    setState('ok');
    let cancelled = false;
    pb().collection('users').authRefresh().catch((e: any) => {
      if (cancelled) return;
      if (e?.status === 401 || e?.status === 403 || e?.status === 404) { pb().authStore.clear(); toLogin(); }
    });
    const off = pb().authStore.onChange(() => { if (!pb().authStore.isValid) toLogin(); });
    return () => { cancelled = true; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return state;
}

const COLLAPSE_KEY = 'cgpt.sidebar.collapsed';
const WIDTH_KEY = 'cgpt.sidebar.width';
const MIN_W = 208, MAX_W = 420, DEFAULT_W = 248;
const clampW = (w: number) => Math.min(MAX_W, Math.max(MIN_W, Math.round(w)));

export function AppShell({ children }: { children: React.ReactNode }) {
  const auth = useAuthGate();
  const ready = auth === 'ok';
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [width, setWidth] = React.useState(DEFAULT_W);
  const [dragging, setDragging] = React.useState(false);
  const pathname = usePathname();
  React.useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
      const w = Number(localStorage.getItem(WIDTH_KEY));
      if (w) setWidth(clampW(w));
    } catch {}
  }, []);
  const saveWidth = (w: number) => { const c = clampW(w); setWidth(c); try { localStorage.setItem(WIDTH_KEY, String(c)); } catch {} };
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = width;
    setDragging(true);
    document.body.style.cursor = 'col-resize';
    const move = (ev: PointerEvent) => setWidth(clampW(w0 + ev.clientX - x0));
    const up = (ev: PointerEvent) => {
      saveWidth(w0 + ev.clientX - x0);
      setDragging(false);
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  // Marks the document as the OS product so global legacy rules (44px mobile buttons) stand down.
  React.useEffect(() => { document.documentElement.dataset.os = '1'; return () => { delete document.documentElement.dataset.os; }; }, []);
  React.useEffect(() => { setMobileOpen(false); }, [pathname]);
  const toggle = () => setCollapsed((c) => { const n = !c; try { localStorage.setItem(COLLAPSE_KEY, n ? '1' : '0'); } catch {} return n; });

  if (!ready) return <ShellSkeleton />;

  return (
    <TooltipProvider delayDuration={200}>
      <ShellDataProvider enabled={ready}>
        <EvidenceProvider>
          <LisaCommandProvider>
            <VoiceBridgeProvider>
            <ListeningProvider>
            <div className="flex min-h-dvh text-foreground">
              <aside
                className={cn('sticky top-0 z-30 hidden h-dvh shrink-0 py-2.5 pl-2.5 text-sidebar-foreground md:block', !dragging && 'transition-[width] duration-(--dur-3) ease-(--ease-glass)', dragging && 'select-none')}
                style={{ width: (collapsed ? 64 : width) + 10 }}
                aria-label="Sidebar"
              >
                {/* A floating glass slab inset from the window, so the canvas shows around it. */}
                <div className="glass-panel h-full overflow-hidden rounded-[18px]">
                  <SidebarBody collapsed={collapsed} onToggle={toggle} />
                </div>
                {!collapsed && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize sidebar"
                    aria-valuemin={MIN_W}
                    aria-valuemax={MAX_W}
                    aria-valuenow={width}
                    tabIndex={0}
                    title="Drag to resize · double-click to reset"
                    onPointerDown={startDrag}
                    onDoubleClick={() => saveWidth(DEFAULT_W)}
                    onKeyDown={(e) => { if (e.key === 'ArrowLeft') saveWidth(width - 16); if (e.key === 'ArrowRight') saveWidth(width + 16); }}
                    className={cn('absolute inset-y-4 -right-1.5 z-10 w-2 cursor-col-resize outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-transparent after:transition-colors hover:after:bg-primary/40 focus-visible:after:bg-primary/60', dragging && 'after:bg-primary/60')}
                  />
                )}
              </aside>
              <div className="flex min-w-0 flex-1 flex-col">
                <MobileBar onMenu={() => setMobileOpen(true)} />
                <main className="min-w-0 flex-1 overflow-x-clip"><LicenseBanner />{children}</main>
              </div>
            </div>
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetContent side="left" className="w-[284px] gap-0 rounded-r-2xl p-0 [&>button]:hidden">
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <SheetDescription className="sr-only">Nyaya Setu navigation and {terms().matters}</SheetDescription>
                <SidebarBody onNavigate={() => setMobileOpen(false)} />
              </SheetContent>
            </Sheet>
            <LisaPet />
            <IdentityPrompt />
            </ListeningProvider>
            </VoiceBridgeProvider>
          </LisaCommandProvider>
        </EvidenceProvider>
      </ShellDataProvider>
    </TooltipProvider>
  );
}

function MobileBar({ onMenu }: { onMenu: () => void }) {
  const { open } = useLisaCommand();
  return (
    <div className="glass sticky top-0 z-30 flex h-14 items-center justify-between border-b border-foreground/[0.07] px-2 md:hidden">
      <button onClick={onMenu} className="grid size-10 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground" aria-label="Open navigation"><Menu className="size-5" /></button>
      <Wordmark />
      <button onClick={() => open()} className="glass-control grid size-10 place-items-center rounded-full" aria-label="Ask Nyaya Setu or give it an objective"><LisaMark className="size-5" /></button>
    </div>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-dvh">
      <div className="glass-panel m-2.5 mr-0 hidden h-[calc(100dvh-20px)] w-[248px] shrink-0 rounded-[18px] p-4 md:block">
        <div className="h-7 w-32 animate-pulse rounded bg-muted" />
        <div className="mt-6 h-9 animate-pulse rounded-lg bg-muted" />
        <div className="mt-6 space-y-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-6 animate-pulse rounded bg-muted/70" />)}</div>
      </div>
      <div className="flex-1 p-8">
        <div className="h-8 w-64 animate-pulse rounded bg-muted" />
        <div className="mt-6 h-40 animate-pulse rounded-xl bg-muted/60" />
      </div>
    </div>
  );
}
