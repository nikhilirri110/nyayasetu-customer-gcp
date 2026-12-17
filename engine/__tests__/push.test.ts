// Push notices carry no matter text unless the firm allows a short reference;
// the sender skips repeats, honours each phone's choices and drops dead tokens.
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>;
const store: { devices: Row[]; push_log: Row[]; users: Row[]; deleted: string[]; created: Row[]; filters: string[] } = { devices: [], push_log: [], users: [], deleted: [], created: [], filters: [] };

vi.mock('../src/pb.js', () => ({
  db: async () => ({
    collection: (name: 'devices' | 'push_log' | 'users') => ({
      getFullList: async (o: { filter?: string }) => { if (name !== 'users') store.filters.push(o?.filter || ''); return store[name]; },
      create: async (r: Row) => { store.created.push({ name, ...r }); return r; },
      delete: async (id: string) => { store.deleted.push(id); },
    }),
    filter: (expr: string, params: Record<string, unknown>) => expr.replace(/\{:(\w+)\}/g, (_m, k) => JSON.stringify(params[k])),
  }),
}));

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = JSON.stringify({ client_email: 'push@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() });

const device = (o: Row = {}): Row => ({ id: 'd1', user: 'u1', platform: 'ios', token: 'tok1', push_enabled: true, prefs: null, ...o });
const payload = (o: Row = {}) => ({ title: 'An approval needs you', body: 'Open Nyaya Setu to see it', data: { kind: 'approval', record: 'r1', link: '/m/approvals/r1' }, ...o });

let fcmCalls: { url: string; body: any }[] = [];
let tokenCalls: { body: string }[] = [];
let fcmReply: (body: any) => { status: number; json: any } = () => ({ status: 200, json: { name: 'ok' } });

function installFetch() {
  fcmCalls = []; tokenCalls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
      tokenCalls.push({ body: String(init.body) });
      return new Response(JSON.stringify({ access_token: 'ya29.test', expires_in: 3600 }), { status: 200 });
    }
    const body = JSON.parse(init.body);
    fcmCalls.push({ url: String(url), body });
    const r = fcmReply(body);
    return new Response(JSON.stringify(r.json), { status: r.status });
  }));
}

async function load() {
  vi.resetModules();
  return import('../src/workflow/push.js');
}

beforeEach(() => {
  store.devices = []; store.push_log = []; store.users = []; store.deleted = []; store.created = []; store.filters = [];
  fcmReply = () => ({ status: 200, json: { name: 'ok' } });
  process.env.FCM_PROJECT_ID = 'council-os';
  process.env.FCM_SERVICE_ACCOUNT_JSON = SA;
  installFetch();
  // Root vitest does not restore mocks between tests, so earlier tests' warnings would otherwise pile up here.
  vi.spyOn(console, 'warn').mockReset().mockImplementation(() => {});
});

describe('buildPayload', () => {
  it('payload_never_contains_matter_when_flag_off', async () => {
    const { buildPayload } = await load();
    const p = buildPayload('lisa_reply', { matter: 'm9', record: 'r1' }, { matterRef: 'Sharma v. Rao', showMatter: false });
    expect(p.title).toBe('Nyaya Setu has answered');
    expect(p.body).toBe('Open Nyaya Setu to see it');
    expect(JSON.stringify(p)).not.toContain('Sharma');
    expect(p.data).toEqual({ kind: 'lisa_reply', record: 'r1', matter: 'm9', link: '/m/matters/m9?tab=lisa' });
  });

  it('payload_uses_matter_ref_when_flag_on', async () => {
    const { buildPayload } = await load();
    const on = buildPayload('plan_step', { matter: 'm9', record: 'r1' }, { matterRef: 'MAT-0042', showMatter: true });
    expect(on.title).toBe('A step is waiting on your judgment');
    expect(on.body).toBe('MAT-0042');
    expect(on.data.link).toBe('/m/matters/m9?tab=plan');
    // Flag on but no reference known: still generic.
    expect(buildPayload('plan_step', { matter: 'm9', record: 'r1' }, { showMatter: true }).body).toBe('Open Nyaya Setu to see it');
  });

  it('uses the exact titles and links for every kind', async () => {
    const { buildPayload } = await load();
    const t = (k: any, detail?: any) => buildPayload(k, { matter: 'm1', record: 'r1' }, { showMatter: false, detail });
    expect(t('approval').title).toBe('An approval needs you');
    expect(t('approval').data.link).toBe('/m/approvals/r1');
    expect(t('lisa_reply', 'failed').title).toBe('Nyaya Setu could not finish');
    expect(t('deadline', 't1').title).toBe('A hearing or filing is due tomorrow');
    expect(t('deadline', 't3').title).toBe('A hearing or filing is due in 3 days');
    expect(t('deadline', 't1').data.link).toBe('/m/matters/m1?tab=court');
    expect(t('lead').title).toBe('A new lead arrived');
    expect(t('lead').data.link).toBe('/m/inbox');
    expect(t('browser').title).toBe('Nyaya Setu has a question about a web task');
    expect(t('browser').data.link).toBe('/m/browser/r1');
    expect(t('client_call').title).toBe('Nyaya Setu spoke to your client');
    expect(t('client_call', 'unreached').title).toBe('Nyaya Setu could not reach your client');
    expect(t('client_call').data.link).toBe('/m/matters/m1?tab=overview');
    expect(t('conversation_ready').title).toBe('Nyaya Setu has finished listening');
    expect(t('conversation_ready').data.link).toBe('/m/conversations/r1');
    expect(t('causelist', 'changed').title).toBe('The cause list changed');
    expect(t('causelist', 'listed').title).toBe('Your matters are listed tomorrow');
    expect(t('causelist').data.link).toBe('/m/today');
  });

  it('omits matter from data when none is given and never uses an em dash', async () => {
    const { buildPayload } = await load();
    const p = buildPayload('approval', { record: 'r1' }, { showMatter: false });
    expect('matter' in p.data).toBe(false);
    const all = ['approval', 'lisa_reply', 'plan_step', 'deadline', 'lead', 'browser'].map((k) => JSON.stringify(buildPayload(k as any, { matter: 'm', record: 'r' }, { showMatter: true, matterRef: 'X' })));
    expect(all.join('')).not.toContain(String.fromCharCode(0x2014));
  });
});

describe('sendPush', () => {
  it('noop_without_env', async () => {
    const { sendPush } = await load();
    store.devices = [device()];
    delete process.env.FCM_PROJECT_ID;
    expect(await sendPush(['u1'], 'approval', 'r1', payload())).toBe(0);
    process.env.FCM_PROJECT_ID = 'council-os';
    delete process.env.FCM_SERVICE_ACCOUNT_JSON;
    expect(await sendPush(['u1'], 'approval', 'r1', payload())).toBe(0);
    expect(fcmCalls).toHaveLength(0);
    expect(tokenCalls).toHaveLength(0);
  });

  it('sends one message with collapse ids and logs the user after the first success', async () => {
    const { sendPush } = await load();
    store.devices = [device(), device({ id: 'd2', token: 'tok2', platform: 'android' })];
    expect(await sendPush(['u1'], 'approval', 'ref-1', payload())).toBe(1);
    expect(fcmCalls).toHaveLength(2);
    expect(fcmCalls[0].url).toBe('https://fcm.googleapis.com/v1/projects/council-os/messages:send');
    const m = fcmCalls[0].body.message;
    expect(m.token).toBe('tok1');
    expect(m.notification).toEqual({ title: 'An approval needs you', body: 'Open Nyaya Setu to see it' });
    expect(m.data.link).toBe('/m/approvals/r1');
    expect(m.apns.headers['apns-collapse-id']).toBe('ref-1');
    expect(m.android.collapse_key).toBe('ref-1');
    // One log row for the user, not one per device.
    const logs = store.created.filter((c) => c.name === 'push_log');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ user: 'u1', kind: 'approval', ref: 'ref-1' });
    expect(typeof logs[0].sent).toBe('string');
    // The access token is minted once and reused.
    expect(tokenCalls).toHaveLength(1);
  });

  it('cuts apns-collapse-id to 64 UTF-8 bytes without splitting a character', async () => {
    const { sendPush } = await load();
    store.devices = [device()];
    const ref = 'é'.repeat(40);   // 40 characters, 80 bytes
    await sendPush(['u1'], 'approval', ref, payload());
    const id = fcmCalls[0].body.message.apns.headers['apns-collapse-id'];
    expect(Buffer.byteLength(id, 'utf8')).toBe(64);
    expect(id).toBe('é'.repeat(32));

    installFetch();
    const emoji = 'a' + '😀'.repeat(20);   // 1 + 80 bytes: the 64-byte cut lands inside an emoji
    await sendPush(['u1'], 'approval', emoji, payload());
    const id2 = fcmCalls[0].body.message.apns.headers['apns-collapse-id'];
    expect(Buffer.byteLength(id2, 'utf8')).toBeLessThanOrEqual(64);
    expect(id2).toBe('a' + '😀'.repeat(15));
    expect(id2.includes('\ufffd')).toBe(false);
  });

  it('keeps push_log.ref at 100 characters or fewer', async () => {
    const { sendPush } = await load();
    store.devices = [device()];
    const ref = 'x'.repeat(99) + '😀'.repeat(5);
    expect(await sendPush(['u1'], 'approval', ref, payload())).toBe(1);
    const log = store.created.find((c) => c.name === 'push_log')!;
    expect([...log.ref]).toHaveLength(100);
    expect(log.ref).toBe('x'.repeat(99) + '😀');
    // The repeat check asks about the same ref that is written.
    expect(store.filters[0]).toContain(JSON.stringify(log.ref));
    expect(store.filters[0]).not.toContain('😀😀');
  });

  it('skips_already_logged_user', async () => {
    const { sendPush } = await load();
    store.devices = [device(), device({ id: 'd3', user: 'u2', token: 'tok3' })];
    store.push_log = [{ id: 'l1', user: 'u1', kind: 'approval', ref: 'ref-1' }];
    expect(await sendPush(['u1', 'u2'], 'approval', 'ref-1', payload())).toBe(1);
    expect(fcmCalls.map((c) => c.body.message.token)).toEqual(['tok3']);
  });

  it('skips a deactivated account', async () => {
    const { sendPush } = await load();
    store.devices = [device(), device({ id: 'd3', user: 'u2', token: 'tok3' })];
    store.users = [{ id: 'u1', disabled: true }, { id: 'u2', disabled: false }];
    expect(await sendPush(['u1', 'u2'], 'approval', 'ref-1', payload())).toBe(1);
    expect(fcmCalls.map((c) => c.body.message.token)).toEqual(['tok3']);
  });

  it('respects_prefs_and_muted_matters', async () => {
    const { sendPush } = await load();
    store.devices = [
      device({ id: 'a', token: 'off', push_enabled: false }),
      device({ id: 'b', token: 'kind-off', prefs: { approval: false } }),
      device({ id: 'c', token: 'muted', prefs: { muted_matters: ['m9'] } }),
      device({ id: 'd', token: 'other-kind-off', prefs: { lead: false } }),
      device({ id: 'e', token: 'default-on', prefs: {} }),
    ];
    const n = await sendPush(['u1'], 'approval', 'r1', payload({ data: { kind: 'approval', record: 'r1', matter: 'm9', link: '/m/approvals/r1' } }));
    expect(n).toBe(1);
    expect(fcmCalls.map((c) => c.body.message.token).sort()).toEqual(['default-on', 'other-kind-off']);
  });

  it('deletes_unregistered_tokens', async () => {
    const { sendPush } = await load();
    store.devices = [device({ id: 'dead', token: 'dead-tok' }), device({ id: 'bad', token: 'bad-tok' }), device({ id: 'live', token: 'live-tok' })];
    fcmReply = (b) => {
      if (b.message.token === 'dead-tok') return { status: 404, json: { error: { status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] } } };
      if (b.message.token === 'bad-tok') return { status: 400, json: { error: { status: 'INVALID_ARGUMENT', message: 'The registration token is not a valid FCM registration token' } } };
      return { status: 200, json: { name: 'ok' } };
    };
    expect(await sendPush(['u1'], 'approval', 'r1', payload())).toBe(1);
    expect(store.deleted.sort()).toEqual(['bad', 'dead']);
  });

  it('keeps every device on a bare NOT_FOUND (a mistyped FCM_PROJECT_ID)', async () => {
    const { sendPush } = await load();
    store.devices = [device({ id: 'a', token: 'ta' }), device({ id: 'b', token: 'tb' }), device({ id: 'c', user: 'u2', token: 'tc' })];
    fcmReply = () => ({ status: 404, json: { error: { code: 404, status: 'NOT_FOUND', message: 'Requested entity was not found.' } } });
    expect(await sendPush(['u1', 'u2'], 'approval', 'r1', payload())).toBe(0);
    expect(store.deleted).toEqual([]);
  });

  it('keeps the device when NOT_FOUND details carry no UNREGISTERED FcmError', async () => {
    const { sendPush } = await load();
    store.devices = [device()];
    fcmReply = () => ({ status: 404, json: { error: { status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.rpc.ResourceInfo', resourceName: 'projects/typo' }] } } });
    await sendPush(['u1'], 'approval', 'r1', payload());
    // UNREGISTERED only counts from the FCM error type.
    fcmReply = () => ({ status: 404, json: { error: { status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.rpc.Other', errorCode: 'UNREGISTERED' }] } } });
    await sendPush(['u1'], 'approval', 'r2', payload());
    expect(store.deleted).toEqual([]);
  });

  it('deletes on INVALID_ARGUMENT naming the token in a field violation', async () => {
    const { sendPush } = await load();
    store.devices = [device()];
    fcmReply = () => ({ status: 400, json: { error: { status: 'INVALID_ARGUMENT', message: 'Invalid request', details: [{ '@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{ field: 'message.token', description: 'Invalid registration token' }] }] } } });
    await sendPush(['u1'], 'approval', 'r1', payload());
    expect(store.deleted).toEqual(['d1']);
  });

  it('stops the run after more than 5 consecutive sends fail the same way, and says so once', async () => {
    const { sendPush } = await load();
    store.devices = Array.from({ length: 12 }, (_, i) => device({ id: `d${i}`, user: `u${i}`, token: `t${i}` }));
    fcmReply = () => ({ status: 404, json: { error: { status: 'NOT_FOUND', message: 'Requested entity was not found.' } } });
    const warn = vi.mocked(console.warn);
    expect(await sendPush(store.devices.map((d) => d.user), 'approval', 'r1', payload())).toBe(0);
    expect(fcmCalls).toHaveLength(6);
    expect(store.deleted).toEqual([]);
    expect(warn.mock.calls.filter((c) => /stopping/.test(String(c[0])))).toHaveLength(1);
  });

  it('does not trip the breaker on mixed failures or when a send succeeds in between', async () => {
    const { sendPush } = await load();
    store.devices = Array.from({ length: 12 }, (_, i) => device({ id: `d${i}`, user: `u${i}`, token: `t${i}` }));
    let n = 0;
    fcmReply = () => (++n % 2
      ? { status: 404, json: { error: { status: 'NOT_FOUND' } } }
      : { status: 500, json: { error: { status: 'INTERNAL' } } });
    await sendPush(store.devices.map((d) => d.user), 'approval', 'r1', payload());
    expect(fcmCalls).toHaveLength(12);

    installFetch(); n = 0;
    // Five failures, a success, five failures: never more than 5 in a row.
    fcmReply = () => (++n === 6 ? { status: 200, json: { name: 'ok' } } : { status: 503, json: { error: { status: 'UNAVAILABLE' } } });
    store.devices = Array.from({ length: 11 }, (_, i) => device({ id: `d${i}`, user: `u${i}`, token: `t${i}` }));
    expect(await sendPush(store.devices.map((d) => d.user), 'approval', 'r2', payload())).toBe(1);
    expect(fcmCalls).toHaveLength(11);
  });

  it('keeps the device on a payload error that is not about the token', async () => {
    const { sendPush } = await load();
    store.devices = [device()];
    fcmReply = () => ({ status: 400, json: { error: { status: 'INVALID_ARGUMENT', message: 'Invalid value at message.data' } } });
    expect(await sendPush(['u1'], 'approval', 'r1', payload())).toBe(0);
    expect(store.deleted).toEqual([]);
    expect(store.created.filter((c) => c.name === 'push_log')).toHaveLength(0);
  });

  it('never throws, and writes no log when every send fails', async () => {
    const { sendPush } = await load();
    store.devices = [device()];
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    await expect(sendPush(['u1'], 'approval', 'r1', payload())).resolves.toBe(0);
    expect(store.created).toHaveLength(0);
  });

  it('chunks user ids at 50 per filter', async () => {
    const { sendPush } = await load();
    const ids = Array.from({ length: 120 }, (_, i) => `u${i}`);
    await sendPush(ids, 'lead', 'r1', payload());
    const orCount = (s: string) => (s.match(/user = /g) || []).length;
    expect(store.filters.length).toBeGreaterThan(0);
    expect(Math.max(...store.filters.map(orCount))).toBeLessThanOrEqual(50);
  });

  it('a key that cannot sign warns every time and never sticks the mint latch', async () => {
    const { sendPush } = await load();
    store.devices = [device()];
    const warn = vi.mocked(console.warn);
    process.env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'push@proj.iam.gserviceaccount.com', private_key: 'garbage' });
    expect(await sendPush(['u1'], 'approval', 'r1', payload())).toBe(0);
    expect(await sendPush(['u1'], 'approval', 'r2', payload())).toBe(0);
    expect(warn.mock.calls.filter((c) => /^\[push\] token request failed/.test(String(c[0])))).toHaveLength(2);
    expect(fcmCalls).toHaveLength(0);
    // The key is fixed: the next run mints and sends, so nothing is latched.
    process.env.FCM_SERVICE_ACCOUNT_JSON = SA;
    expect(await sendPush(['u1'], 'approval', 'r3', payload())).toBe(1);
    expect(tokenCalls).toHaveLength(1);
  });

  it('a failed token stops the run instead of retrying it for every phone', async () => {
    const { sendPush } = await load();
    store.devices = [device({ id: 'a', token: 'ta' }), device({ id: 'b', user: 'u2', token: 'tb' }), device({ id: 'c', user: 'u3', token: 'tc' })];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).startsWith('https://oauth2.googleapis.com/token')) { tokenCalls.push({ body: '' }); return new Response('{}', { status: 500 }); }
      fcmCalls.push({ url: String(url), body: null });
      return new Response('{}', { status: 200 });
    }));
    expect(await sendPush(['u1', 'u2', 'u3'], 'approval', 'r1', payload())).toBe(0);
    expect(tokenCalls).toHaveLength(1);
    expect(fcmCalls).toHaveLength(0);
  });

  it('jwt_is_rs256_with_fcm_scope', async () => {
    const { sendPush } = await load();
    store.devices = [device()];
    await sendPush(['u1'], 'approval', 'r1', payload());
    const form = new URLSearchParams(tokenCalls[0].body);
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const jwt = form.get('assertion')!;
    const [h, c, s] = jwt.split('.');
    const dec = (x: string) => JSON.parse(Buffer.from(x, 'base64url').toString());
    expect(dec(h)).toMatchObject({ alg: 'RS256', typ: 'JWT' });
    const claims = dec(c);
    expect(claims.scope).toBe('https://www.googleapis.com/auth/firebase.messaging');
    expect(claims.iss).toBe('push@proj.iam.gserviceaccount.com');
    expect(claims.aud).toBe('https://oauth2.googleapis.com/token');
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(3600);
    const v = createVerify('RSA-SHA256');
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true);
  });
});
