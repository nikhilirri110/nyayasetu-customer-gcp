'use client';
// The firm Library: playbooks, clauses, templates & precedents, firm memory, and one search.
import * as React from 'react';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/os/ui';
import { TABS, useLibParams } from './params';
import { Playbooks } from './playbooks';
import { Clauses } from './clauses';
import { Documents } from './documents';
import { LibrarySearch } from './search';
import { FirmMemory } from './firm-memory';

export function Library() {
  const { tab, set } = useLibParams();
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const sentinel = React.useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = React.useState(false);

  // The tab bar lifts off the canvas once it is stuck to the top.
  React.useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    // Phones: the shell's 56px top bar sits above the sticky tab bar.
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)),
      { threshold: 0, rootMargin: window.innerWidth < 768 ? '-57px 0px 0px 0px' : '0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(i - 1 + TABS.length) % TABS.length] : null;
    if (!next) return;
    e.preventDefault();
    set({ tab: next.id, pb: null, clause: null, doc: null });
    tabRefs.current[next.id]?.focus();
  };

  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <PageHeader title="Library" meta="The firm’s approved positions, language and standards." className="pb-0" />

      <div ref={sentinel} className="mt-6 h-px" aria-hidden />
      <div className={cn('glass-bleed sticky top-14 z-20 -mx-5 px-5 md:top-0 md:-mx-10 md:px-10', stuck && 'glass-bleed-lifted')}>
        <div role="tablist" aria-label="Library" onKeyDown={onKey} className="no-scrollbar -mx-2.5 flex gap-0.5 overflow-x-auto overflow-y-hidden pt-1">
          {TABS.map((t) => {
            const active = t.id === tab;
            return (
              <button key={t.id} ref={(el) => { tabRefs.current[t.id] = el; }} role="tab" aria-selected={active} tabIndex={active ? 0 : -1}
                onClick={() => set({ tab: t.id, pb: null, clause: null, doc: null }, { push: true })}
                className={cn('relative inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-md px-2.5 pt-2 pb-2.5 text-[13.5px] outline-none transition-colors duration-(--dur-1) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  'after:absolute after:inset-x-2.5 after:bottom-0 after:h-[2px] after:rounded-full after:transition-[background-color,transform] after:duration-(--dur-2) after:ease-(--ease-out)',
                  active ? 'font-medium text-foreground after:scale-x-100 after:bg-primary' : 'text-muted-foreground after:scale-x-50 after:bg-transparent hover:text-foreground')}>
                {t.short ? <><span className="sm:hidden">{t.short}</span><span className="hidden sm:inline">{t.label}</span></> : t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" className="pt-8">
        {tab === 'playbooks' && <Playbooks />}
        {tab === 'clauses' && <Clauses />}
        {tab === 'templates' && <Documents />}
        {tab === 'memory' && <FirmMemory />}
        {tab === 'search' && <LibrarySearch />}
      </div>
    </div>
  );
}
