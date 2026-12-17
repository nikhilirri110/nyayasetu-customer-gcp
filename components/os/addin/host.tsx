'use client';
// Task-pane host: loads Office.js, decides Office vs Preview, pairs the
// lawyer, then renders the Word or Outlook pane. In Preview (a normal browser
// tab) a stand-in document/message sits beside the pane on wide screens.
import * as React from 'react';
import Script from 'next/script';
import { detectOffice, forcedPreview, OFFICE_JS, type HostKind, type Mode } from './office';
import { SessionProvider, useSession } from './session';
import { Pairing } from './pairing';
import { Monogram } from './kit';
import { PaneFrame } from './frame';
import { WordPane } from './word/word-pane';
import { OutlookPane } from './outlook/outlook-pane';

export function AddinHost({ host }: { host: HostKind }) {
  const [mode, setMode] = React.useState<Mode>('loading');
  const [loadScript, setLoadScript] = React.useState(false);
  const started = React.useRef(false);

  React.useEffect(() => {
    if (forcedPreview()) { setMode('preview'); return; }
    setLoadScript(true);
    // Network trouble loading office.js must not strand the pane.
    const t = setTimeout(() => setMode((m) => (m === 'loading' ? 'preview' : m)), 6000);
    return () => clearTimeout(t);
  }, []);

  const onReady = React.useCallback(() => {
    if (started.current) return;
    started.current = true;
    detectOffice(1500).then(setMode);
  }, []);

  return (
    <>
      {loadScript && <Script src={OFFICE_JS} strategy="afterInteractive" onReady={onReady} onError={() => setMode('preview')} />}
      <SessionProvider>
        {mode === 'loading' ? <Splash /> : <Body host={host} preview={mode === 'preview'} />}
      </SessionProvider>
    </>
  );
}

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center" role="status" aria-label="Loading">
      <Monogram className="size-8 motion-safe:animate-pulse" />
    </div>
  );
}

function Body({ host, preview }: { host: HostKind; preview: boolean }) {
  const { status } = useSession();
  if (status === 'loading') return <Splash />;
  if (status === 'signed-out') {
    return (
      <PaneFrame preview={preview}>
        {preview && <PreviewRibbon host={host} />}
        <Pairing host={host} />
      </PaneFrame>
    );
  }
  return host === 'word' ? <WordPane preview={preview} /> : <OutlookPane preview={preview} />;
}

function PreviewRibbon({ host }: { host: HostKind }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b bg-judgment-soft px-3 py-1.5 text-[11px] text-judgment">
      <span>Preview. Open in {host === 'word' ? 'Word' : 'Outlook'} for live editing</span>
    </div>
  );
}
