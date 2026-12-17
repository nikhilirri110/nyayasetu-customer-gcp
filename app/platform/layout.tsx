// Super admin area (/platform). Server layout only to read COUNTRY_CODE at
// request time, like the (os) layout; everything else is client side.
import * as React from 'react';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { notFound, redirect } from 'next/navigation';
import { nsRole } from '@/lib/os/ns-role';
import { CountryProvider } from '@/components/os/country';
import { PlatformShell } from '@/components/os/platform/shell';
import { serverCountry } from '@/lib/os/country';

export const metadata: Metadata = { title: 'Nyaya Setu Console', robots: { index: false, follow: false } };

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  await connection();
  // A firm's instance has no super admin area; the console is the super admin.
  if (nsRole() === 'instance') notFound();
  // The console's own pages live under /console.
  if (nsRole() === 'console') redirect('/console');
  return (
    <CountryProvider code={serverCountry().code}>
      <PlatformShell>{children}</PlatformShell>
    </CountryProvider>
  );
}
