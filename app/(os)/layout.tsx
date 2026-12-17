// Nyaya Setu — authenticated product shell. Every page under (os) is a client
// component reading live data; the shell gates on the browser auth store and
// mounts the shared providers (live shell data, evidence drawer, Nyaya Setu ⌘K).
// This layout stays on the server only to read COUNTRY_CODE at request time,
// so one build serves the US site or the India site.
import * as React from 'react';
import { connection } from 'next/server';
import { AppShell } from '@/components/os/shell/app-shell';
import { CountryProvider } from '@/components/os/country';
import { serverCountry } from '@/lib/os/country';
import { FeaturesProvider } from '@/components/os/features';
import { browserEnabled } from '@/lib/os/browser-server';

export default async function OSLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return (
    <CountryProvider code={serverCountry().code}>
      <FeaturesProvider value={{ browser: browserEnabled() }}>
        <AppShell>
          <React.Suspense fallback={null}>{children}</React.Suspense>
        </AppShell>
      </FeaturesProvider>
    </CountryProvider>
  );
}
