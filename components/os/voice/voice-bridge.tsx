'use client';
// VoiceBridge: how pages expose actions to the Nyaya Setu pet. A page registers the
// handlers it can serve (the new-matter wizard registers the form handlers)
// and can push notes into a live voice session ("I read the SPA: ...").
import * as React from 'react';

export interface FormHandlers {
  /** Apply spoken values; returns what was filled, suggested or not understood. */
  fill: (fields: { field: string; value: string }[]) => string;
  step: (action: 'next' | 'back' | 'review' | 'status') => string;
  submit: () => Promise<string>;
  /** Files the lawyer picked in the pet; read by intake and attached to the matter. */
  addFiles: (files: File[]) => string;
  /** One compact line of what the form shows right now (sent to Nyaya Setu as silent context). */
  snapshot: () => string;
}

interface Bridge {
  form: React.RefObject<FormHandlers | null>;
  registerForm: (h: FormHandlers) => () => void;
  /** Set by the pet while a voice session is live. */
  noteSink: React.RefObject<((text: string) => void) | null>;
  /** The matter the new-matter form opened last ("open it" after creating means this one). */
  lastOpened: React.RefObject<{ id: string; name: string } | null>;
  notify: (text: string) => void;
  /** Set by the pet when voice is on for this firm: lets the Nyaya Setu command start a spoken session. */
  voice: { available: boolean; start: () => void };
  registerVoice: (start: (() => void) | null) => void;
}

const Ctx = React.createContext<Bridge | null>(null);

export function VoiceBridgeProvider({ children }: { children: React.ReactNode }) {
  const form = React.useRef<FormHandlers | null>(null);
  const noteSink = React.useRef<((text: string) => void) | null>(null);
  const lastOpened = React.useRef<{ id: string; name: string } | null>(null);
  const startRef = React.useRef<(() => void) | null>(null);
  const [available, setAvailable] = React.useState(false);
  const value = React.useMemo<Bridge>(() => ({
    form,
    noteSink,
    lastOpened,
    registerForm: (h) => { form.current = h; return () => { if (form.current === h) form.current = null; }; },
    notify: (text) => noteSink.current?.(text),
    voice: { available, start: () => startRef.current?.() },
    registerVoice: (start) => { startRef.current = start; setAvailable(!!start); },
  }), [available]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useVoiceBridge(): Bridge {
  const b = React.useContext(Ctx);
  if (!b) throw new Error('useVoiceBridge outside VoiceBridgeProvider');
  return b;
}

/** Optional form: pages outside the shell (none today) get a no-op bridge. */
export function useOptionalVoiceBridge(): Bridge | null {
  return React.useContext(Ctx);
}

/** Wait until a page registers form handlers (after navigating to it). */
export async function waitForForm(b: Bridge, ms = 4000): Promise<FormHandlers | null> {
  const until = Date.now() + ms;
  while (!b.form.current && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  return b.form.current;
}
