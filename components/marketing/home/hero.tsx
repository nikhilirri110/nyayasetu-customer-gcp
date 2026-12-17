'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { LoopVideo, ProductFrame } from './media';

/**
 * Lower Manhattan under a rolling storm (Pexels, 4K time-lapse, slowed). A short
 * line of type sits low over the skyline, and the product rises into view
 * beneath it as the visitor scrolls: the page's one authored motion.
 */
export function Hero() {
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (reduce) v.pause(); else v.play().catch(() => {});
  }, [reduce]);

  const { scrollYProgress } = useScroll({ target: stage, offset: ['start end', 'start 0.18'] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [18, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.9, 1]);
  const y = useTransform(scrollYProgress, [0, 1], [24, 0]);

  return (
    <section id="top" aria-labelledby="hero-title" style={{ marginTop: -64 }} className="relative isolate overflow-hidden bg-night text-bone">
      {/* The film: fills the first screen and a little more, then dissolves into night. */}
      <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-[calc(100svh+180px)] max-h-[1180px] min-h-[760px]">
        <video
          ref={video}
          className="absolute inset-0 size-full object-cover object-[50%_60%]"
          poster="/marketing/hero-storm-poster.jpg"
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
        >
          <source src="/marketing/hero-storm.webm" type="video/webm" />
          <source src="/marketing/hero-storm.mp4" type="video/mp4" />
        </video>
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(8,12,11,0.5)_0%,rgba(8,12,11,0.05)_24%,rgba(8,12,11,0.2)_48%,rgba(8,12,11,0.72)_74%,var(--color-night)_100%)]" />
        {/* A soft pool of shade behind the words so every line reads over the lights. */}
        <div className="absolute inset-0 bg-[radial-gradient(55%_30%_at_50%_66%,rgba(8,12,11,0.5),transparent_75%)]" />
      </div>

      <div className="mx-auto flex min-h-[calc(100svh-110px)] w-full max-w-[1320px] flex-col items-center justify-end px-5 pb-[12svh] pt-28 text-center sm:px-8">
        <motion.h1
          id="hero-title"
          initial={reduce ? false : { opacity: 0, y: 14, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
          className="text-balance font-serif text-[40px] font-normal leading-[1.02] tracking-[-0.02em] [text-shadow:0_2px_24px_rgba(0,0,0,0.45)] sm:text-[56px] lg:text-[64px]"
        >
          Nyaya Setu does the work. You make the call.
        </motion.h1>
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col items-center"
        >
          <p className="mt-4 text-[16px] text-bone/85 [text-shadow:0_1px_14px_rgba(0,0,0,0.6)] sm:text-[18px]">
            The AI legal agent for law firms.
          </p>
          <div className="mt-7 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link
              href="/demo"
              className="group inline-flex h-11 items-center justify-center gap-2 rounded-full bg-bone px-5 text-[14.5px] font-medium text-night transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-night"
            >
              Book a demo
              <ArrowRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="#product"
              className="inline-flex h-11 items-center justify-center rounded-full border border-white/30 bg-white/[0.04] px-5 text-[14.5px] font-medium text-bone backdrop-blur-md transition-colors hover:border-white/50 hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              See it work
            </Link>
          </div>
        </motion.div>
      </div>

      {/* The product, standing on the water line of the film. */}
      <div id="product" className="mx-auto w-full max-w-[1320px] scroll-mt-20 px-5 pb-20 pt-0 sm:px-8 sm:pb-28" style={{ perspective: 1800 }}>
        <motion.div ref={stage} style={reduce ? undefined : { rotateX, scale, y, transformOrigin: '50% 0%' }}>
          <ProductFrame tone="dark" className="shadow-[0_60px_140px_-40px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.08)]">
            <LoopVideo
              src="/marketing/product/issue-review.mp4"
              poster="/marketing/product/issue-review-poster.jpg"
              label="A lawyer filters the issue register to the items needing judgment and opens one: Nyaya Setu's analysis, the client playbook position against the contract text, and the verified quote."
            />
          </ProductFrame>
        </motion.div>
      </div>
      <div id="hero-end" aria-hidden className="absolute bottom-0 h-px w-full" />
    </section>
  );
}
