import { it, expect, vi, afterEach } from 'vitest';
import { stageReader, verifyAbsent, purgeState, validateDestroyState } from '../deploy/nyayasetu/terraform-worker/lifecycle.mjs';

const target = { projectId: 'main-i59jif', zone: 'asia-south1-a' };
const token = async () => 'test';
const id = 'abcde12345fghij';
const prefix = 'nyayasetu/type3/' + id + '/';
afterEach(() => vi.unstubAllGlobals());

it('accepts known stage codes once, never guest log text', async () => {
  const report = vi.fn();
  const reader = stageReader(target, 'demo', undefined, report, token);
  for (const value of ['raw private log', 'image_app', 'image_app', 'image_voice']) {
    vi.stubGlobal('fetch', async () => Response.json({queryValue:{items:[{namespace:'nyayasetu', key:'stage', value}]}}));
    await reader();
  }
  expect(report.mock.calls).toEqual([['readiness','image_app'], ['readiness','image_voice']]);
});
it.each([200,403,500])('refuses to infer absence from HTTP %i', async status => {
  vi.stubGlobal('fetch', async () => new Response(null, { status }));
  await expect(verifyAbsent(target,'demo',undefined,token)).rejects.toThrow();
});
it('requires all six GCP lookups to confirm absence', async () => {
  const mock = vi.fn(async () => new Response(null,{status:404}));
  vi.stubGlobal('fetch',mock);
  await verifyAbsent(target,'demo',undefined,token);
  expect(mock).toHaveBeenCalledTimes(6);
  expect(mock.mock.calls.every(([,o]) => o.method === 'GET')).toBe(true);
});
it.each(['other/default.tfstate',prefix+'default.tflock',prefix+'unexpected'])('stops on foreign objects or live Terraform locks: %s', async name => {
  const mock = vi.fn(async () => Response.json({items:[{name,generation:'123'}]}));
  vi.stubGlobal('fetch',mock);
  await expect(purgeState('bucket',id,undefined,token)).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(1);
});
it('deletes only named generations after scanning pages, keeping the active lease', async () => {
  const deletes = [];
  let pages = 0;
  vi.stubGlobal('fetch',async (url,o) => {
    if(o.method === 'DELETE') {
      deletes.push(url);
      return new Response(null,{status:204});
    }
    if (++pages === 1) return Response.json({items:[{name:prefix+'default.tfstate',generation:'12'}],nextPageToken:'second'});
    if (pages === 2) return Response.json({items:[{name:prefix+'default.tfstate',generation:'10',timeDeleted:'earlier'},
      {name:prefix+'worker.lock.json',generation:'13'}]});
    return Response.json({});
  });
  await purgeState('bucket',id,undefined,token);
  expect(deletes.map(u=>new URL(u).searchParams.get('ifGenerationMatch'))).toEqual(['10','12']);
  expect(pages).toBe(3);
});
it('refuses a state belonging to another firm or project before destruction', () => {
  const snapshot = (project, name) => JSON.stringify({version:4,resources:[{
    type:'google_compute_firewall',name:'firm_web',instances:[{attributes:{ project, name }}],
  }]});
  expect(() => validateDestroyState(snapshot(target.projectId,'demo-web'),target,'demo')).not.toThrow();
  expect(() => validateDestroyState(snapshot(target.projectId,'other-web'),target,'demo')).toThrow('state_identity_mismatch');
  expect(() => validateDestroyState(snapshot('other-project','demo-web'),target,'demo')).toThrow('state_identity_mismatch');
});
