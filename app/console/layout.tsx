// Nyaya Setu console (NS_ROLE=console): the super admin's firms, licenses,
// upgrades and backups. Same sign-in and authenticator gate as /platform.
import * as React from 'react';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import { CountryProvider } from '@/components/os/country';
import { PlatformShell } from '@/components/os/platform/shell';
import { nsRole } from '@/lib/os/ns-role';

export const metadata: Metadata = { title: 'Nyaya Setu Console', robots: { index: false, follow: false } };

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await connection();
  if (nsRole() !== 'console') notFound();
  return (
    <CountryProvider code="IN">
      <PlatformShell variant="console">{children}</PlatformShell>
    </CountryProvider>
  );
}
