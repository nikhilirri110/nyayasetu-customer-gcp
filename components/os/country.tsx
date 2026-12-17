'use client';
// Hands the deployment's country (COUNTRY_CODE, read on the server) to the
// browser. Sets the module value before any child renders, so plain helpers
// (country() in lib/os/country.ts) and hooks agree.
import * as React from 'react';
import { COUNTRIES, setCountry, type CountryCode, type CountryProfile } from '@/lib/os/country';

const Ctx = React.createContext<CountryProfile>(COUNTRIES.US);

export function CountryProvider({ code, children }: { code: CountryCode; children: React.ReactNode }) {
  setCountry(code);
  return <Ctx.Provider value={COUNTRIES[code]}>{children}</Ctx.Provider>;
}

export const useCountry = () => React.useContext(Ctx);
