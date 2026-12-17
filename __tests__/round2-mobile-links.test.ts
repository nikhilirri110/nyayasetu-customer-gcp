import { describe, expect, it, vi } from 'vitest';

// Round 2 push links (spec 11): every new kind opens a real web page through
// /m/*, with the hearing to update, Today's hearings card, "Is this you?",
// the acknowledgement and the closing tab.
vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw Object.assign(new Error('NEXT_REDIRECT'), { url }); },
}));
vi.mock('@/components/os/mobile/browser-task-redirect', () => ({ BrowserTaskRedirect: () => null }));

import MobileLink from '@/app/m/[...path]/page';
import { mobileTarget } from '@/lib/os/mobile-links';
import { buildPayload } from '../engine/src/workflow/push';

const url = (u: string) => ({ kind: 'url', url: u });
const resolve = (link: string) => {
  const u = new URL(link, 'https://x.test');
  return mobileTarget(u.pathname.split('/').slice(2), u.searchParams.get('tab'), { h: u.searchParams.get('h'), hearings: u.searchParams.get('hearings') });
};

describe('round 2 push links', () => {
  it('each new kind resolves to its page', () => {
    const p = (kind: any, ids: any, o: any = {}) => buildPayload(kind, ids, { showMatter: false, ...o }).data.link;
    expect(resolve(p('hearing_update', { matter: 'm1', record: 'h1' }))).toEqual(url('/matters/m1/hearing-update?h=h1'));
    expect(resolve(p('hearing_update', { record: 'hearings:2026-10-20' }, { count: 2 }))).toEqual(url('/today?hearings=1'));
    expect(resolve(p('hearing_update', { matter: 'm1', record: 'hearings:2026-10-20' }, { count: 3 }))).toEqual(url('/today?hearings=1'));
    expect(resolve(p('causelist_confirm', { record: 'causelist_confirm:2026-10-20' }, { count: 3 }))).toEqual(url('/causelist/confirm'));
    expect(resolve(p('ack_needed', { matter: 'm1', record: 'ack1' }))).toEqual(url('/acks/ack1'));
    expect(resolve(p('closing_followup', { matter: 'm1', record: 'x' }))).toEqual(url('/matters/m1?tab=closing'));
    expect(resolve(p('closing_followup', { record: 'x' }))).toEqual(url('/today'));
  });

  it('the new matter tabs and unsafe values', () => {
    expect(mobileTarget(['matters', 'm1'], 'journey')).toEqual(url('/matters/m1?tab=journey'));
    expect(mobileTarget(['matters', 'm1', 'notes'])).toEqual(url('/matters/m1?tab=notes'));
    expect(mobileTarget(['matters', 'm1', 'hearing-update'], null, { h: '../x' })).toEqual(url('/matters/m1/hearing-update'));
    expect(mobileTarget(['acks', '..%2Fadmin'])).toEqual(url('/today'));
    expect(mobileTarget(['causelist', 'other'])).toEqual(url('/today'));
    expect(mobileTarget(['today'], null, { hearings: 'yes' })).toEqual(url('/today'));
  });

  it('the identity page, the retired cause-list names address, and the phone hearings list', () => {
    expect(mobileTarget(['settings'])).toEqual(url('/settings'));
    expect(mobileTarget(['settings', 'identity'])).toEqual(url('/settings#causelist'));
    expect(mobileTarget(['settings', 'causelist'])).toEqual(url('/settings#causelist'));
    expect(mobileTarget(['settings', 'other'])).toEqual(url('/settings'));
    expect(mobileTarget(['hearings'])).toEqual(url('/today?hearings=1'));
  });

  it('the /m page passes the hearing and the hearings flag on', async () => {
    const run = (path: string[], q: Record<string, string>) => MobileLink({ params: Promise.resolve({ path }), searchParams: Promise.resolve(q) }).then(
      () => { throw new Error('expected a redirect'); },
      (e: any) => e.url as string,
    );
    expect(await run(['matters', 'm1', 'hearing-update'], { h: 'h1' })).toBe('/matters/m1/hearing-update?h=h1');
    expect(await run(['today'], { hearings: '1' })).toBe('/today?hearings=1');
    expect(await run(['matters', 'm1'], { tab: 'closing' })).toBe('/matters/m1?tab=closing');
  });
});
