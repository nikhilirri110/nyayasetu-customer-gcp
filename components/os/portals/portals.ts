// Court portals as the matter page lists them (spec section 10), read from
// the server's registry (lib/os/portals.ts, pure data): the same ids, courts
// and order POST /api/os/matters/:id/portal accepts, never a copy.
import { PORTALS as REGISTRY, portalsFor as registryFor, portalSupports, type Portal, type PortalAction, type PortalNeed, type ProfileCourt } from '@/lib/os/portals';

export type { PortalAction, PortalNeed };

export interface PortalInfo {
  id: string;
  name: string;
  courts: Portal['courts'];
  /** What Nyaya Setu can run there: a case status lookup, a filing. */
  actions: PortalAction[];
  needs: PortalNeed[];
  /** The page "Open the site" opens. */
  site: string;
  note: string;
}

const info = (p: Portal): PortalInfo => ({
  id: p.id,
  name: p.name,
  courts: p.courts,
  actions: (['status', 'file'] as const).filter((a) => portalSupports(p, a)),
  needs: p.needs,
  site: p.urls.status || p.urls.efiling || p.urls.causelist || p.urls.payment || '',
  note: p.for,
});

export const PORTALS: PortalInfo[] = REGISTRY.map(info);

export const NEED_LABEL: Record<PortalNeed, string> = { otp: 'Login code', esign: 'Aadhaar eSign', dsc: 'Signature token', captcha: 'CAPTCHA', payment: 'Payment', oath_video: 'Oath video' };

/** The portals for a matter's court, the advocate's primary court first (the server's order). */
export function portalsFor(courtCode: string | null | undefined, myCourts: ProfileCourt[] = []): PortalInfo[] {
  return registryFor({ court_code: courtCode || '' }, myCourts).map(info);
}
