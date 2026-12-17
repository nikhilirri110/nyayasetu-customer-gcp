'use client';
// A soft blue glow around the edge of the window while Nyaya Setu is connected, so
// the lawyer can see at a glance that the agent is working in the app.
// Breathes slowly while listening, brightens while working or speaking.
// Never intercepts the pointer; static for prefers-reduced-motion.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export type GlowState = 'listening' | 'working' | 'speaking';

export function AgentGlow({ active, state }: { active: boolean; state: GlowState }) {
  const reduce = useReducedMotion();
  const strong = state !== 'listening';
  const pulse = reduce ? undefined : { opacity: strong ? [0.75, 1, 0.75] : [0.45, 0.75, 0.45] };
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          key="agent-glow"
          aria-hidden
          className="pointer-events-none fixed inset-0 z-[45]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4 }}
        >
          <motion.div
            className="absolute inset-0"
            style={{
              boxShadow: strong
                ? 'inset 0 0 0 2px rgba(96,165,250,0.85), inset 0 0 28px 4px rgba(59,130,246,0.45), inset 0 0 90px 10px rgba(59,130,246,0.18)'
                : 'inset 0 0 0 1.5px rgba(96,165,250,0.6), inset 0 0 22px 2px rgba(59,130,246,0.3), inset 0 0 70px 6px rgba(59,130,246,0.1)',
            }}
            animate={pulse}
            transition={{ duration: strong ? 1.6 : 3.2, repeat: Infinity, ease: 'easeInOut' }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
