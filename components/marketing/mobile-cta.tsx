'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

/**
 * Persistent "Book demo" bar on small screens once the visitor has passed the
 * hero (brief §23). Watches #hero-end; hides again near the footer CTA.
 */
export function MobileCta() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const sentinel = document.getElementById('hero-end');
    const finale = document.getElementById('final-cta');
    let past = false;
    let atEnd = false;
    const update = () => setShow(past && !atEnd);
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.target === sentinel) past = !e.isIntersecting && e.boundingClientRect.top < 0;
        if (e.target === finale) atEnd = e.isIntersecting;
      }
      update();
    });
    if (sentinel) io.observe(sentinel);
    if (finale) io.observe(finale);
    return () => io.disconnect();
  }, []);

  return (
    <AnimatePresence>
      {show ? (
        <motion.div
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 80, opacity: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-foreground/[0.08] bg-background/90 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md sm:hidden"
        >
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-[13px] leading-tight text-muted-foreground">
              Watch Nyaya Setu run a real matter
            </p>
            <Link
              href="/demo"
              className="inline-flex h-11 shrink-0 items-center rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Book demo
            </Link>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
