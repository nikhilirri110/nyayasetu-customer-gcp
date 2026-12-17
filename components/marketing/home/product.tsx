'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, useInView, useScroll, useTransform, type MotionValue } from 'motion/react';
import { cn } from '@/lib/utils';
import { LoopVideo, ProductFrame, Shot } from './media';

const THESIS = 'Most legal AI waits in a chat box. Nyaya Setu works inside the matter, on the documents, the issues, the drafts and the deadlines, and stops wherever a lawyer should decide.';

/** The thesis, set large; it reads itself in as the visitor scrolls through it. */
export function Statement() {
  const ref = useRef<HTMLParagraphElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.85', 'end 0.45'] });
  const words = THESIS.split(' ');
  return (
    <section aria-label="What CouncilGPT is" className="bg-background py-24 sm:py-36">
      <div className="mx-auto w-full max-w-[1320px] px-5 sm:px-8">
        <p ref={ref} className="max-w-[26ch] text-balance font-serif text-[32px] leading-[1.14] tracking-[-0.015em] text-foreground sm:text-[48px] lg:text-[60px]">
          {reduce
            ? THESIS
            : words.map((w, i) => <Word key={i} progress={scrollYProgress} range={[i / words.length, (i + 1) / words.length]}>{w}</Word>)}
        </p>
      </div>
    </section>
  );
}

function Word({ children, progress, range }: { children: string; progress: MotionValue<number>; range: [number, number] }) {
  const opacity = useTransform(progress, range, [0.18, 1]);
  return <motion.span style={{ opacity }}>{children} </motion.span>;
}

type Chapter = {
  key: string;
  title: string;
  body: string;
  media: { kind: 'video'; src: string; poster: string; seconds: number; label: string } | { kind: 'image'; src: string; label: string };
};

const CHAPTERS: Chapter[] = [
  {
    key: 'intake',
    title: 'Start from the client call',
    body: 'Record the call or drop in the recording. Nyaya Setu transcribes it, fills the new-matter form and shows the words each answer came from. Conflicts, deadlines and open questions surface before the matter is opened.',
    media: { kind: 'video', src: '/marketing/product/intake.mp4', poster: '/marketing/product/intake-poster.jpg', seconds: 23, label: 'A recorded client call is dropped into intake. Nyaya Setu transcribes it and fills the client, matter name, practice, jurisdiction and deadlines into the new-matter form.' },
  },
  {
    key: 'review',
    title: 'Every document read. Every answer sourced.',
    body: 'Put the same questions to a whole data room. Each answer links to the clause it came from, and quotations are checked word for word before they are shown to you.',
    media: { kind: 'image', src: '/marketing/product/review.webp', label: 'A review grid of 20 documents by 5 questions, with 50 of 51 answers verified against source.' },
  },
  {
    key: 'issues',
    title: 'Measured against your playbook',
    body: "Nyaya Setu sets each contract beside the client's position, names the deviation and recommends the next step. The risk is explained in the terms a partner would use.",
    media: { kind: 'image', src: '/marketing/product/issue-playbook.webp', label: "An issue showing the client playbook position beside the contract's Transfer definition, the deviation, and a recommendation." },
  },
  {
    key: 'judgment',
    title: 'The decisions stay yours',
    body: 'When a clause has two plausible readings, Nyaya Setu sets out both and does not pick. A second, independent review flags where it disagrees. Nothing leaves the firm without a named lawyer’s approval.',
    media: { kind: 'image', src: '/marketing/product/today.webp', label: 'The Today view listing issues that need a lawyer’s judgment, each with two plausible readings.' },
  },
  {
    key: 'work',
    title: 'Work product ready to send',
    body: 'Tables, memos and briefings export to Word, PDF, PowerPoint and Excel with citations as footnotes and a privilege legend. Every export is recorded in the matter.',
    media: { kind: 'image', src: '/marketing/product/work-doc.webp', label: 'A change-of-control review table with verified citations and export options for Word, PDF, PowerPoint and Excel.' },
  },
];

const STILL_MS = 7000;

export function Tour() {
  const [active, setActive] = useState(0);
  const [run, setRun] = useState(0);
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.35 });
  const ch = CHAPTERS[active];
  const ms = ch.media.kind === 'video' ? ch.media.seconds * 1000 : STILL_MS;
  const auto = inView && !reduce;

  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => setActive((i) => (i + 1) % CHAPTERS.length), ms);
    return () => clearTimeout(t);
  }, [auto, active, ms, run]);

  const pick = (i: number) => { setActive(i); setRun((r) => r + 1); };

  return (
    <section id="how" aria-labelledby="tour-title" className="scroll-mt-16 bg-background pb-24 sm:pb-36">
      <div className="mx-auto w-full max-w-[1320px] px-5 sm:px-8">
        <h2 id="tour-title" className="max-w-[18ch] text-balance font-serif text-[36px] leading-[1.05] tracking-[-0.02em] sm:text-[52px]">
          One matter, from the first call to signed-off work.
        </h2>

        {/* Desktop: chapters on the left drive the stage on the right. */}
        <div ref={ref} className="mt-14 hidden gap-12 lg:grid lg:grid-cols-12">
          <ol className="lg:col-span-4" aria-label="Chapters">
            {CHAPTERS.map((c, i) => {
              const on = i === active;
              return (
                <li key={c.key} className="border-t border-foreground/10 last:border-b">
                  <button
                    type="button"
                    onClick={() => pick(i)}
                    aria-current={on ? 'step' : undefined}
                    aria-controls="tour-stage"
                    className="group relative block w-full py-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
                  >
                    <Progress on={on} ms={on && auto ? ms : 0} key={on ? `${active}-${run}-${auto}` : 'off'} />
                    <span className={cn('block text-[19px] font-medium tracking-[-0.01em] transition-colors', on ? 'text-foreground' : 'text-foreground/45 group-hover:text-foreground/75')}>{c.title}</span>
                    <motion.span
                      initial={false}
                      animate={{ height: on ? 'auto' : 0, opacity: on ? 1 : 0 }}
                      transition={{ duration: reduce ? 0 : 0.45, ease: [0.22, 1, 0.36, 1] }}
                      className="block overflow-hidden"
                    >
                      <span className="block pt-3 text-[15.5px] leading-[1.6] text-muted-foreground">{c.body}</span>
                    </motion.span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div id="tour-stage" className="lg:col-span-8">
            <Stage chapter={ch} run={run} />
          </div>
        </div>

        {/* Mobile and tablet: the same story, read top to bottom. */}
        <ol className="mt-12 space-y-16 lg:hidden">
          {CHAPTERS.map((c) => (
            <li key={c.key}>
              <h3 className="text-[21px] font-medium tracking-[-0.01em]">{c.title}</h3>
              <p className="mt-3 max-w-[60ch] text-[15.5px] leading-[1.6] text-muted-foreground">{c.body}</p>
              <div className="mt-6"><Stage chapter={c} /></div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** A hairline that fills across the active chapter while it plays. */
function Progress({ on, ms }: { on: boolean; ms: number }) {
  const [go, setGo] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => setGo(true)); return () => cancelAnimationFrame(r); }, []);
  const full = on && (ms === 0 || go);
  return (
    <span
      aria-hidden
      className="absolute -top-px left-0 h-px w-full origin-left bg-foreground"
      style={{ transform: `scaleX(${full ? 1 : 0})`, transition: on && ms ? `transform ${ms}ms linear` : 'none' }}
    />
  );
}

/** The product sits on a band of stone and raking light, not on a blank card. */
function Stage({ chapter, run }: { chapter: Chapter; run?: number }) {
  const m = chapter.media;
  return (
    <div className="relative overflow-hidden rounded-[20px] bg-night">
      <Image src="/marketing/columns.jpg" alt="" fill sizes="(min-width: 1024px) 860px, 100vw" className="object-cover opacity-70" />
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(160deg,rgba(10,14,12,0.1),rgba(10,14,12,0.55))]" />
      <div className="relative p-4 sm:p-8 lg:p-10">
        <motion.div key={chapter.key} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
          <ProductFrame tone="dark">
            {m.kind === 'video'
              ? <LoopVideo src={m.src} poster={m.poster} label={m.label} restart={run} />
              : <Shot src={m.src} alt={m.label} sizes="(min-width: 1024px) 780px, 100vw" />}
          </ProductFrame>
        </motion.div>
      </div>
    </div>
  );
}
