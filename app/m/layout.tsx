// /m/*: deep-link landing pages and the phone's Drive picker. Server layout
// only to read COUNTRY_CODE at request time, like the (os) layout, so the
// India site says "case" here too.
import * as React from 'react';
import { connection } from 'next/server';
import { CountryProvider } from '@/components/os/country';
import { serverCountry } from '@/lib/os/country';

export default async function MobileLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return <CountryProvider code={serverCountry().code}>{children}</CountryProvider>;
}
