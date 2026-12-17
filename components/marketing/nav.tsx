'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Menu, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Wordmark } from './wordmark';

const LINKS = [
  { label: 'Product', href: '/#how' },
  { label: 'Practices', href: '/#practices' },
  { label: 'Security', href: '/security' },
  { label: 'Book a demo', href: '/demo', mobileOnly: true },
];

/**
 * One way in for each intent: "Sign in" for people who have an account,
 * "Book a demo" for everyone else. Over the home page's dark hero and film the
 * bar is light-on-dark; everywhere else it is ink on paper.
 */
export function MarketingNav() {
  const home = usePathname() === '/';
  const [scrolled, setScrolled] = useState(false);
  const [overDark, setOverDark] = useState(home);
  const [mobile, setMobile] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
      const film = document.getElementById('top');
      setOverDark(home && (film ? film.getBoundingClientRect().bottom > 64 : window.scrollY < 400));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, [home]);

  useEffect(() => {
    document.body.style.overflow = mobile ? 'hidden' : '';
    if (!mobile) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobile(false); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [mobile]);

  const dark = overDark && !mobile;
  const link = cn(
    'inline-flex h-9 items-center rounded-full px-3 text-[14px] transition-colors focus-visible:outline-none focus-visible:ring-2',
    dark ? 'text-bone/75 hover:text-bone focus-visible:ring-white/60' : 'text-foreground/70 hover:text-foreground focus-visible:ring-ring',
  );

  return (
    <header
      ref={navRef}
      className={cn(
        'sticky top-0 z-40 w-full border-b transition-[background-color,border-color,color] duration-300',
        dark
          ? scrolled ? 'border-white/10 bg-night/70 text-bone backdrop-blur-md' : 'border-transparent bg-transparent text-bone'
          : scrolled || mobile ? 'border-foreground/[0.07] bg-background/85 text-foreground backdrop-blur-md' : 'border-transparent bg-background text-foreground',
      )}
    >
      <nav aria-label="Primary" className="mx-auto flex h-16 w-full max-w-[1320px] items-center justify-between gap-6 px-5 sm:px-8">
        <Link href="/" aria-label="CouncilGPT home" className={cn('rounded-md focus-visible:outline-none focus-visible:ring-2', dark ? 'focus-visible:ring-white/60' : 'focus-visible:ring-ring')}>
          <Wordmark />
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          {LINKS.filter((l) => !l.mobileOnly).map((l) => <Link key={l.label} href={l.href} className={link}>{l.label}</Link>)}
        </div>

        <div className="flex items-center gap-1.5">
          <Link href="/login" className={cn(link, 'hidden sm:inline-flex')}>Sign in</Link>
          <Link
            href="/demo"
            className={cn(
              'hidden h-9 items-center rounded-full px-4 text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 sm:inline-flex',
              dark ? 'bg-bone text-night hover:bg-white focus-visible:ring-white/70 focus-visible:ring-offset-night' : 'bg-foreground text-background hover:bg-foreground/85 focus-visible:ring-ring',
            )}
          >
            Book a demo
          </Link>
          <button
            type="button"
            className={cn('grid size-10 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 md:hidden', dark ? 'focus-visible:ring-white/60' : 'focus-visible:ring-ring')}
            aria-label={mobile ? 'Close menu' : 'Open menu'}
            aria-expanded={mobile}
            aria-controls="mobile-menu"
            onClick={() => setMobile((v) => !v)}
          >
            {mobile ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {mobile ? (
          <motion.div
            id="mobile-menu"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-x-0 bottom-0 top-16 z-40 overflow-y-auto bg-background md:hidden"
          >
            <div className="flex min-h-full flex-col px-5 pb-8 pt-2">
              {[...LINKS.filter((l) => !l.mobileOnly), { label: 'Sign in', href: '/login' }].map((l) => (
                <Link key={l.label} href={l.href} onClick={() => setMobile(false)} className="flex h-14 items-center border-b border-foreground/[0.07] font-serif text-[26px] text-foreground">
                  {l.label}
                </Link>
              ))}
              <Link
                href="/demo"
                onClick={() => setMobile(false)}
                className="mt-auto inline-flex h-12 items-center justify-center rounded-full bg-foreground text-[15px] font-medium text-background"
              >
                Book a demo
              </Link>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </header>
  );
}
