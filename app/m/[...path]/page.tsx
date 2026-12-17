// /m/*: the web side of the phone app's deep links. Push notices and universal
// links point here; with the app installed the phone opens it, otherwise this
// sends the browser to the real page (lib/os/mobile-links.ts has the table).
import { redirect } from 'next/navigation';
import { mobileTarget } from '@/lib/os/mobile-links';
import { BrowserTaskRedirect } from '@/components/os/mobile/browser-task-redirect';

export default async function MobileLink({ params, searchParams }: {
  params: Promise<{ path: string[] }>;
  searchParams: Promise<{ tab?: string | string[]; h?: string | string[]; hearings?: string | string[] }>;
}) {
  const [{ path }, q] = await Promise.all([params, searchParams]);
  const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);
  const target = mobileTarget(path || [], one(q.tab), { h: one(q.h), hearings: one(q.hearings) });
  if (target.kind === 'browser-task') return <BrowserTaskRedirect id={target.id} />;
  redirect(target.url);
}
