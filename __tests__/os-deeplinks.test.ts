import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Phone app deep links: the two .well-known files, the /m/* web fallback and the
// firm switch that lets notifications carry the matter reference.
const state = vi.hoisted(() => ({
  me: { id: 'u1', firm: 'f1', name: 'Ada Admin', role: 'admin' } as any,
  firm: { id: 'f1', settings: {}, push_show_matter: false } as any,
  audits: [] as any[],
}));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  return {
    ...real,
    requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    adminPb: async () => ({
      collection: () => ({
        getOne: async () => ({ ...state.firm }),
        update: async (_id: string, v: any) => { state.firm = { ...state.firm, ...v }; return state.firm; },
      }),
    }),
    audit: async (e: any) => { state.audits.push(e); return {}; },
  };
});

vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw Object.assign(new Error('NEXT_REDIRECT'), { url }); },
}));

import { GET as AASA } from '@/app/.well-known/apple-app-site-association/route';
import { GET as ASSETLINKS } from '@/app/.well-known/assetlinks.json/route';
import { POST as FIRM } from '@/app/api/os/firm/route';
import MobileLink from '@/app/m/[...path]/page';
import MobileRoot from '@/app/m/page';
import { mobileTarget } from '@/lib/os/mobile-links';
import { buildPayload } from '../engine/src/workflow/push';

const env = { IOS_TEAM_ID: process.env.IOS_TEAM_ID, ANDROID_CERT_SHA256: process.env.ANDROID_CERT_SHA256 };
afterEach(() => {
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

describe('universal links', () => {
  it('aasa_lists_team_bundle_and_m_paths', async () => {
    process.env.IOS_TEAM_ID = 'ABCDE12345';
    const res = AASA();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      applinks: { details: [{ appIDs: ['ABCDE12345.com.councilgpt.app'], components: [{ '/': '/m/drive-picker*', exclude: true }, { '/': '/m/*' }] }] },
    });
  });

  it('aasa_excludes_drive_picker_before_the_catch_all', async () => {
    process.env.IOS_TEAM_ID = 'ABCDE12345';
    const { applinks } = await AASA().json();
    const comps: { '/': string; exclude?: boolean }[] = applinks.details[0].components;
    const ex = comps.findIndex((c) => c['/'] === '/m/drive-picker*' && c.exclude === true);
    const all = comps.findIndex((c) => c['/'] === '/m/*');
    expect(ex).toBeGreaterThanOrEqual(0);
    expect(ex).toBeLessThan(all);
  });

  it('aasa_404_without_team_id', () => {
    delete process.env.IOS_TEAM_ID;
    expect(AASA().status).toBe(404);
    process.env.IOS_TEAM_ID = 'not-a-team';
    expect(AASA().status).toBe(404);
  });

  it('assetlinks_lists_fingerprints', async () => {
    process.env.ANDROID_CERT_SHA256 = 'AA:BB:CC, DD:EE:FF ,';
    const res = ASSETLINKS();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: 'com.councilgpt.app', sha256_cert_fingerprints: ['AA:BB:CC', 'DD:EE:FF'] },
    }]);
  });

  it('assetlinks_404_without_fingerprints', () => {
    delete process.env.ANDROID_CERT_SHA256;
    expect(ASSETLINKS().status).toBe(404);
  });
});

describe('/m deep links', () => {
  const to = (path: string[], tab?: string) => mobileTarget(path, tab);
  const url = (u: string) => ({ kind: 'url', url: u });

  it('m_path_maps_matter_tab_to_web_url', () => {
    expect(to(['matters', 'abc123'])).toEqual(url('/matters/abc123'));
    expect(to(['matters', 'abc123', 'plan'])).toEqual(url('/matters/abc123?tab=plan'));
    expect(to(['matters', 'abc123'], 'court')).toEqual(url('/matters/abc123?tab=court'));
    expect(to(['matters', 'abc123', 'plan'], 'court')).toEqual(url('/matters/abc123?tab=plan'));
    expect(to(['matters', 'abc123'], 'nonsense')).toEqual(url('/matters/abc123'));
  });

  it('maps_the_other_routes', () => {
    expect(to(['approvals', 'ap1'])).toEqual(url('/approvals?id=ap1'));
    expect(to(['work', 'wp1'])).toEqual(url('/work/wp1'));
    expect(to(['today'])).toEqual(url('/today'));
    expect(to(['inbox'])).toEqual(url('/inbox'));
    expect(to(['inbox', 'i1'])).toEqual(url('/inbox?id=i1'));
    expect(to(['calendar'])).toEqual(url('/calendar'));
    expect(to(['invite', 'code-9'])).toEqual(url('/invite/code-9'));
    expect(to(['browser', 'bt1'])).toEqual({ kind: 'browser-task', id: 'bt1' });
    expect(to(['conversations', 'cv1'])).toEqual(url('/conversations/cv1'));
    expect(to(['conversations'])).toEqual(url('/today'));
    expect(to(['conversations', '..%2Fadmin'])).toEqual(url('/today'));
  });

  it('unknown_or_unsafe_paths_land_on_today', () => {
    expect(to([])).toEqual(url('/today'));
    expect(to(['nope'])).toEqual(url('/today'));
    expect(to(['matters', '../admin'])).toEqual(url('/today'));
    expect(to(['approvals', 'a%2F..%2Fb'])).toEqual(url('/today'));
    expect(to(['approvals', '%E0%A4%A'])).toEqual(url('/today'));
  });

  it('every_push_link_resolves_to_a_real_page', () => {
    const kinds = ['approval', 'lisa_reply', 'plan_step', 'deadline', 'lead', 'browser', 'conversation_ready', 'causelist', 'client_call'] as const;
    for (const kind of kinds) {
      for (const matter of ['m1', undefined]) {
        const link: string = buildPayload(kind, { matter, record: 'r1' }, { showMatter: false }).data.link;
        expect(link.startsWith('/m/')).toBe(true);
        const u = new URL(link, 'https://x.test');
        const t = mobileTarget(u.pathname.split('/').slice(2), u.searchParams.get('tab'));
        if (kind === 'lisa_reply' && matter) expect(t).toEqual(url('/matters/m1?tab=lisa'));
        if (kind === 'plan_step' && matter) expect(t).toEqual(url('/matters/m1?tab=plan'));
        if (kind === 'deadline' && matter) expect(t).toEqual(url('/matters/m1?tab=court'));
        if (kind === 'approval') expect(t).toEqual(url('/approvals?id=r1'));
        if (kind === 'lead') expect(t).toEqual(url('/inbox'));
        if (kind === 'browser') expect(t).toEqual({ kind: 'browser-task', id: 'r1' });
        if (kind === 'conversation_ready') expect(t).toEqual(url('/conversations/r1'));
        if (kind === 'causelist') expect(t).toEqual(url('/today'));
        if (kind === 'client_call' && matter) expect(t).toEqual(url('/matters/m1'));
        if (!matter && kind !== 'approval' && kind !== 'lead' && kind !== 'browser' && kind !== 'conversation_ready') expect(t).toEqual(url('/today'));
      }
    }
  });

  it('page_redirects_to_the_web_url', async () => {
    const run = (path: string[], tab?: string) =>
      MobileLink({ params: Promise.resolve({ path }), searchParams: Promise.resolve(tab ? { tab } : {}) }).then(
        () => { throw new Error('expected a redirect'); },
        (e: any) => e.url as string,
      );
    expect(await run(['matters', 'm1'], 'plan')).toBe('/matters/m1?tab=plan');
    expect(await run(['approvals', 'ap1'])).toBe('/approvals?id=ap1');
    expect(await run(['whatever'])).toBe('/today');
  });

  it('bare_m_redirects_to_today', () => {
    let url = '';
    try { MobileRoot(); } catch (e: any) { url = e.url; }
    expect(url).toBe('/today');
  });
});

describe('phone notification privacy switch', () => {
  beforeEach(() => {
    state.me = { id: 'u1', firm: 'f1', name: 'Ada Admin', role: 'admin' };
    state.firm = { id: 'f1', settings: {}, push_show_matter: false };
    state.audits = [];
  });
  const post = async (b: unknown) => {
    const res = await FIRM(new Request('http://localhost/api/os/firm', { method: 'POST', body: JSON.stringify(b) }));
    return { status: res.status, json: await res.json() as any };
  };

  it('firm_push_show_matter_admin_only', async () => {
    state.me.role = 'partner';
    const denied = await post({ push_show_matter: true });
    expect(denied.status).toBe(403);
    expect(state.firm.push_show_matter).toBe(false);
    expect(state.audits).toHaveLength(0);

    // Partners can still change the other firm controls.
    expect((await post({ voice_agent: true })).status).toBe(200);

    state.me.role = 'admin';
    const ok = await post({ push_show_matter: true });
    expect(ok.status).toBe(200);
    expect(state.firm.push_show_matter).toBe(true);
    expect(state.audits.at(-1)).toMatchObject({ type: 'policy.updated', summary: 'Phone notifications now show the matter reference' });

    await post({ push_show_matter: false });
    expect(state.firm.push_show_matter).toBe(false);
  });

  it('other_changes_leave_the_switch_alone', async () => {
    state.firm.push_show_matter = true;
    expect((await post({ voice_agent: true })).status).toBe(200);
    expect(state.firm.push_show_matter).toBe(true);
  });
});
