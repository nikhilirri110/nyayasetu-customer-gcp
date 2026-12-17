import type { Metadata } from 'next';
import { connection } from 'next/server';
import { CountryProvider } from '@/components/os/country';
import { serverCountry } from '@/lib/os/country';

export const metadata: Metadata = {
  title: 'Nyaya Setu',
  robots: { index: false, follow: false },
};

// Task panes render bare: no app shell, no sidebar. The layout stays on the
// server only to read COUNTRY_CODE at request time (the India site says "case").
export default async function AddinLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return <CountryProvider code={serverCountry().code}>{children}</CountryProvider>;
}
