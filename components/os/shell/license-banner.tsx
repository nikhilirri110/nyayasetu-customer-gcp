'use client';
// Nyaya Setu: when the firm's license has ended or its monthly AI budget is
// used, say so once at the top of every page. Reading and export still work.
import * as React from 'react';
import { osApi } from '@/lib/os/pb';

export function LicenseBanner() {
  const [message, setMessage] = React.useState('');
  React.useEffect(() => {
    let live = true;
    const read = () => osApi<{ hold: string; message: string }>('/firm/license').then((r) => { if (live) setMessage(r.hold ? r.message : ''); }).catch(() => {});
    read();
    const t = window.setInterval(read, 10 * 60_000);
    return () => { live = false; window.clearInterval(t); };
  }, []);
  if (!message) return null;
  return (
    <div role="status" className="border-b border-amber-300/60 bg-amber-50 px-4 py-2 text-[13px] text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-100">
      {message} You can still read and export your cases.
    </div>
  );
}
