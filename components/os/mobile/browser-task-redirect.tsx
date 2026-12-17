'use client';
// /m/browser/:id: a browser task's page lives under its matter, so look the
// matter up as the signed-in lawyer (PocketBase rules decide what they may see)
// and go there. Not signed in, or no access: the Browser page, which says so.
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { pb } from '@/lib/os/pb';

export function BrowserTaskRedirect({ id }: { id: string }) {
  const router = useRouter();
  React.useEffect(() => {
    let live = true;
    pb().collection('browser_tasks').getOne<{ matter?: string }>(id)
      .then((t) => { if (live) router.replace(t.matter ? `/matters/${encodeURIComponent(t.matter)}?tab=browser&task=${encodeURIComponent(id)}` : '/browser'); })
      .catch(() => { if (live) router.replace('/browser'); });
    return () => { live = false; };
  }, [id, router]);
  return null;
}
