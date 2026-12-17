'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

/**
 * A product capture set on the page like a window: hairline edge, soft long
 * shadow, no fake browser chrome. Every image and video in here is a real
 * screen from CouncilGPT running on the synthetic demo firm.
 */
export function ProductFrame({ className, children, tone = 'light' }: { className?: string; children: React.ReactNode; tone?: 'light' | 'dark' }) {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-[14px] bg-[#fbfaf7]',
        tone === 'dark'
          ? 'ring-1 ring-white/12 shadow-[0_40px_120px_-40px_rgba(0,0,0,0.8),0_12px_32px_-12px_rgba(0,0,0,0.5)]'
          : 'ring-1 ring-black/[0.07] shadow-[0_40px_100px_-48px_rgba(24,32,28,0.45),0_10px_28px_-14px_rgba(24,32,28,0.18)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Shot({ src, alt, className, sizes = '(min-width: 1280px) 1200px, 100vw', eager }: { src: string; alt: string; className?: string; sizes?: string; eager?: boolean }) {
  return (
    <Image
      src={src}
      alt={alt}
      width={2880}
      height={1800}
      sizes={sizes}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : undefined}
      className={cn('block h-auto w-full', className)}
    />
  );
}

/**
 * Muted looping clip that only plays while on screen, and never under
 * prefers-reduced-motion (the poster stands in).
 */
export function LoopVideo({ src, poster, label, className, restart }: { src: string; poster: string; label: string; className?: string; restart?: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduce = useReducedMotion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (visible && !reduce) el.play().catch(() => {});
    else el.pause();
  }, [visible, reduce]);

  // A tab switch replays the clip from the start.
  useEffect(() => {
    const el = ref.current;
    if (el && restart !== undefined) { el.currentTime = 0; if (visible && !reduce) el.play().catch(() => {}); }
  }, [restart, visible, reduce]);

  return (
    <video
      ref={ref}
      className={cn('block h-auto w-full', className)}
      src={src}
      poster={poster}
      muted
      loop
      playsInline
      preload="metadata"
      aria-label={label}
    />
  );
}
