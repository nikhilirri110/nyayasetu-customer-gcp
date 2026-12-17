import { describe, expect, it } from 'vitest';
import { mobileTarget } from '@/lib/os/mobile-links';
import { portalsFor } from '@/components/os/portals/portals';

// Round 2 push links (engine/src/workflow/push.ts) and the web pages they open.
describe('round 2 deep links on the web', () => {
  it('opens the hearing update on the hearing the push named', () => {
    expect(mobileTarget(['matters', 'm1', 'hearing-update'], null, { h: 'd9' })).toEqual({ kind: 'url', url: '/matters/m1/hearing-update?h=d9' });
    expect(mobileTarget(['matters', 'm1', 'hearing-update'])).toEqual({ kind: 'url', url: '/matters/m1/hearing-update' });
    expect(mobileTarget(['matters', 'm1', 'hearing-update'], null, { h: '../x' })).toEqual({ kind: 'url', url: '/matters/m1/hearing-update' });
  });

  it('opens Today on the hearings card for several hearings', () => {
    expect(mobileTarget(['today'], null, { hearings: '1' })).toEqual({ kind: 'url', url: '/today?hearings=1' });
    expect(mobileTarget(['today'])).toEqual({ kind: 'url', url: '/today' });
  });

  it('opens cause-list confirmation and acknowledgements', () => {
    expect(mobileTarget(['causelist', 'confirm'])).toEqual({ kind: 'url', url: '/causelist/confirm' });
    expect(mobileTarget(['acks', 'a1'])).toEqual({ kind: 'url', url: '/acks/a1' });
    expect(mobileTarget(['acks'])).toEqual({ kind: 'url', url: '/today' });
  });

  it('keeps the closing section and the new tabs', () => {
    expect(mobileTarget(['matters', 'm1'], 'closing')).toEqual({ kind: 'url', url: '/matters/m1?tab=closing' });
    expect(mobileTarget(['matters', 'm1', 'journey'])).toEqual({ kind: 'url', url: '/matters/m1?tab=journey' });
    expect(mobileTarget(['matters', 'm1'], 'notes')).toEqual({ kind: 'url', url: '/matters/m1?tab=notes' });
    expect(mobileTarget(['matters', 'm1'], 'nope')).toEqual({ kind: 'url', url: '/matters/m1' });
  });
});

describe('court portals for a matter', () => {
  // The server registry's ids and order (lib/os/portals.ts): what POST /portal accepts.
  it('lists the portals of the matter court: status first, then filing, cause list and payment', () => {
    expect(portalsFor('TSHC').map((p) => p.id)).toEqual(['hcservices', 'tshc_csis', 'efiling3', 'tshc_causelist']);
    expect(portalsFor('other').map((p) => p.id)).toEqual(['ecourts_services', 'efiling3', 'ecourts_pay']);
    expect(portalsFor('APHC').find((p) => p.id === 'efiling3')?.actions).toEqual(['file']);
    expect(portalsFor('APHC').find((p) => p.id === 'aphc_status')?.actions).toEqual(['status']);
  });

  it("puts the advocate's primary court first", () => {
    expect(portalsFor('TSHC', [{ code: 'TSHC', primary: true }]).map((p) => p.id)[0]).toBe('hcservices');
    expect(portalsFor('', [{ code: 'district', primary: true }]).map((p) => p.id)).toEqual(['ecourts_services', 'efiling3', 'ecourts_pay']);
  });
});
