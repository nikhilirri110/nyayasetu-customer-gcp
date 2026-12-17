import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { MarketingNav } from '@/components/marketing/nav';
import { nsRole } from '@/lib/os/ns-role';
import { MarketingFooter } from '@/components/marketing/footer';
import { MobileCta } from '@/components/marketing/mobile-cta';

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  // Nyaya Setu has no marketing site: the console opens on its firm list, an instance on Today.
  await connection();
  const role = nsRole();
  if (role === 'console') redirect('/console');
  if (role === 'instance') redirect('/today');
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-foreground px-4 py-2 text-sm text-background focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <MarketingNav />
      <main id="main" className="flex-1">
        {children}
      </main>
      <MarketingFooter />
      <MobileCta />
    </div>
  );
}
