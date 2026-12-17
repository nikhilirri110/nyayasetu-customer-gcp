'use client';
// /m/drive-picker#t=<PocketBase token>&matter=<matter id>
// Hosted inside the phone app's web view: Google's picker needs a web page, so
// the app opens this one with the signed-in token in the URL fragment (never
// sent to a server). The token is held in this page's memory and sent only with
// this import's own requests: it never goes near the site's shared PocketBase
// session or localStorage, so a crafted link cannot swap a browser's web
// session. The page then hands control back to the app with
// councilgptos://drive-done?count=N, or ?error=<message> when nothing could be added.
import * as React from 'react';
import { HardDrive, Loader2 } from 'lucide-react';
import { runDrivePicker } from '@/components/os/matter/drive-picker';
import { Button } from '@/components/ui/button';
import { doneUrl, handoff, parseDriveFragment } from '@/lib/os/drive-handoff';
import { terms } from '@/lib/os/country';

/** How long to wait for the app to take over before telling the lawyer to close the page. */
const HANDOFF_WAIT_MS = 2000;

type View =
  | { s: 'starting' }
  | { s: 'ready' }
  | { s: 'working' }
  | { s: 'handed-off' }
  | { s: 'stopped'; message: string };

export default function DrivePickerPage() {
  const [view, setView] = React.useState<View>({ s: 'starting' });
  const matter = React.useRef('');

  // The phone's token: in memory only, dropped once the page is done with it.
  const token = React.useRef('');
  const release = React.useCallback(() => { token.current = ''; }, []);

  // Read the fragment once: React may run the effect twice in development, and the first run clears it.
  const given = React.useRef<{ token: string; matter: string } | null | undefined>(undefined);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    if (given.current === undefined) {
      given.current = parseDriveFragment(window.location.hash);
      // Keep the token out of history and the address bar.
      window.history.replaceState(null, '', window.location.pathname);
    }
    const link = given.current;
    if (!link) { setView({ s: 'stopped', message: 'This link is incomplete. Go back to the app and try again.' }); return; }
    matter.current = link.matter;
    token.current = link.token;
    setView({ s: 'ready' });
    return () => { release(); if (timer.current) clearTimeout(timer.current); };
  }, [release]);

  const finish = (r: { count: number } | { error: string }) => {
    release();
    handoff.to(doneUrl(r));
    // Opened in an ordinary browser nothing takes over: say so instead of spinning.
    timer.current = setTimeout(() => setView({ s: 'handed-off' }), HANDOFF_WAIT_MS);
  };

  const choose = async () => {
    setView({ s: 'working' });
    const r = await runDrivePicker(matter.current, { token: token.current });
    if (r.kind === 'added') return finish({ count: r.created.length });
    if (r.kind === 'error') return finish({ error: r.message });
    if (r.kind === 'unavailable') { release(); setView({ s: 'stopped', message: r.reason }); return; }
    setView({ s: 'ready' });
  };

  const back = () => finish({ error: view.s === 'stopped' ? view.message : 'Nothing was added' });

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 bg-background px-6 py-10 text-foreground">
      <h1 className="text-xl font-medium">Add from Google Drive</h1>
      {view.s === 'handed-off' ? (
        <p className="text-[15px] leading-relaxed text-muted-foreground">You can close this page and return to the Nyaya Setu app.</p>
      ) : view.s === 'stopped' ? (
        <>
          <p className="text-[15px] leading-relaxed text-muted-foreground">{view.message}</p>
          <Button className="h-12" onClick={back}>Back to Nyaya Setu</Button>
        </>
      ) : (
        <>
          <p className="text-[15px] leading-relaxed text-muted-foreground">Choose files from your own Google Drive. Nyaya Setu only sees the files you pick, and Nyaya Setu reads them once they are added to the {terms().matter}.</p>
          <Button className="h-12" disabled={view.s !== 'ready'} onClick={choose}>
            {view.s === 'ready' ? <HardDrive /> : <Loader2 className="animate-spin" />} Choose files
          </Button>
        </>
      )}
    </main>
  );
}
