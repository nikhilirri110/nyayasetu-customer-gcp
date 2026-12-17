// CouncilGPT brand marks — the single source for every logo in the product.
// CouncilGPT: the C/G monogram from the brand pack (public/brand/*).
// Nyaya Setu: the agent mark (the broken "L" of law with the agent diamond in the gap).
// Both draw in currentColor so they follow text colour, theme and states.
import * as React from 'react';
import { cn } from '@/lib/utils';

const MARK_PATHS = [
  'm468 137c0 0-245.4 0.9-273 2-27.6 1.1-47.5 34-48 50-0.5 16 1.5 118.3 2 136 0.7 26.9 30.7 45.9 44 48 13.3 2.1 73 3 73 3l2 125c0 0-46.3 0.3-111-1-64.7-1.3-128.9-73.5-133-131-4.1-57.5-1.8-131.6 0-221 0.4-68.3 72.8-132.3 131-134 58.2-1.7 184-1 184-1h1z',
  'm491 195l-220 2c0 0-82.3 2.9-64 84 11.7 51.8 76.8 41.6 86.9 33.9 10.1-7.7 28.2-25.7 29.5-40.8 2.2-23.8 12.7-17.4 35.9-18.1 4.2-0.1 6.6 13.7 6.5 32-0.2 27.4-0.7 44-13.7 65.6-9.1 15-36.1 20.1-36.1 20.8-1 62 0.8 126.6 0.8 126.6 0 0 64.4-1 107.4-32 33.7-24.4 62.3-64 63.8-103 1.4-36.3 3-171 3-171z',
];

/**
 * The C/G monogram. `weight="light"` shaves every edge inward (a mask with a
 * stroke along the outline), for a thinner, quieter mark in the app chrome.
 * `shimmer` sweeps a band in --flag-1/2/3 across it now and then (the
 * .brand-shimmer-mark styles in globals.css set the colours and timing).
 */
export function CouncilGPTMark({ className, title = 'CouncilGPT', weight = 'regular', shimmer = false }: { className?: string; title?: string; weight?: 'regular' | 'light'; shimmer?: boolean }) {
  const id = React.useId().replace(/:/g, '');
  const light = weight === 'light';
  const masked = light || shimmer;
  return (
    <svg viewBox="0 0 512 512" role="img" aria-label={title} className={cn('size-5 shrink-0', shimmer && 'brand-shimmer-mark', className)}>
      <title>{title}</title>
      {masked && (
        <defs>
          <mask id={`cgm-${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">
            <g transform="translate(20.994882 20.307062) scale(0.917093)">
              {MARK_PATHS.map((d) => <path key={d} d={d} fill="white" stroke="black" strokeWidth={light ? 26 : 0} strokeLinejoin="round" />)}
            </g>
          </mask>
          {shimmer && (
            <linearGradient id={`cgs-${id}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="512" y2="0" gradientTransform="rotate(10 256 256)">
              <stop offset="0.3" style={{ stopColor: 'var(--flag-1)', stopOpacity: 0 }} />
              <stop offset="0.4" style={{ stopColor: 'var(--flag-1)' }} />
              <stop offset="0.5" style={{ stopColor: 'var(--flag-2)' }} />
              <stop offset="0.6" style={{ stopColor: 'var(--flag-3)' }} />
              <stop offset="0.7" style={{ stopColor: 'var(--flag-3)', stopOpacity: 0 }} />
            </linearGradient>
          )}
        </defs>
      )}
      <g mask={masked ? `url(#cgm-${id})` : undefined}>
        <g fill="currentColor" transform="translate(20.994882 20.307062) scale(0.917093)">
          {MARK_PATHS.map((d) => <path key={d} d={d} />)}
        </g>
        {shimmer && <rect className="brand-shimmer-sweep" x="0" y="0" width="512" height="512" fill={`url(#cgs-${id})`} />}
      </g>
    </svg>
  );
}

/** CouncilGPT mark + wordmark. `size` controls the mark; text follows font size. */
export function CouncilGPTLogo({ className, markClassName, serif = false }: { className?: string; markClassName?: string; serif?: boolean; tone?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold tracking-[-0.01em] text-foreground', className)}>
      <CouncilGPTMark className={cn('size-[1.35em]', markClassName)} />
      <span className={serif ? 'font-serif font-normal' : ''}>CouncilGPT</span>
    </span>
  );
}

/**
 * Nyaya Setu's mark ("the bridge of justice"): two spans reaching for each
 * other, the keystone between them. The arch takes the text colour; the
 * keystone is the agent (diamondClassName: the brass accent, which breathes
 * while Nyaya Setu works). One geometry everywhere: app, icons, emails.
 */
export const KEYSTONE = {
  arches: ['M14 84 A36 36 0 0 1 37.69 50.17', 'M62.31 50.17 A36 36 0 0 1 86 84'],
  stroke: 11,
  keystone: 'M50 38.5 L58.5 47 L50 55.5 L41.5 47 Z',
};

export function LisaGlyph({ className, diamondClassName, title = 'Nyaya Setu' }: { className?: string; diamondClassName?: string; title?: string }) {
  return (
    <svg viewBox="8 35 84 53" role="img" aria-label={title} className={cn('size-4 shrink-0', className)}>
      <title>{title}</title>
      <g fill="none" stroke="currentColor" strokeWidth={KEYSTONE.stroke}>
        {KEYSTONE.arches.map((d) => <path key={d} d={d} />)}
      </g>
      <path d={KEYSTONE.keystone} fill="currentColor" className={diamondClassName} />
    </svg>
  );
}

/** Nyaya Setu's mark on its own (see LisaGlyph): arch and keystone in one colour unless `keystoneClassName` is set. */
export function NyayaSetuMark({ className, title = 'Nyaya Setu', keystoneClassName }: { className?: string; title?: string; keystoneClassName?: string; weight?: 'regular' | 'light'; shimmer?: boolean }) {
  return <LisaGlyph className={cn('size-5', className)} title={title} diamondClassName={keystoneClassName} />;
}

/** Nyaya Setu mark + wordmark, with "by CouncilGPT" in small print when `by` is set. */
export function NyayaSetuLogo({ className, markClassName, by = false }: { className?: string; markClassName?: string; by?: boolean; tone?: string; serif?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold tracking-[-0.01em] text-foreground', className)}>
      <NyayaSetuMark className={cn('size-[1.35em]', markClassName)} keystoneClassName="text-lisa-accent" />
      <span className="inline-flex flex-col leading-none">
        <span>Nyaya Setu</span>
        {by && <span className="mt-1 text-[0.45em] font-normal tracking-normal text-muted-foreground">by CouncilGPT</span>}
      </span>
    </span>
  );
}
