// Token refresh errors are classified: only a revoked grant asks the lawyer to
// reconnect (once, by task and email); a bad app secret or encryption key is
// ours to fix and leaves every connection as it is.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';

let pb: any;
const mails: any[] = [];
vi.mock('../src/pb.js', () => ({ db: async () => pb }));
vi.mock('../src/workflow/notify.js', () => ({
  appUrl: () => 'https://app.test',
  htmlFrom: () => '<p></p>',
  sendMail: vi.fn(async (to: any, subject: string) => { mails.push({ to, subject }); return 'sent'; }),
}));

import { accessToken, classifyTokenError, ConnectorConfigError, ReconnectNeeded, secretContext } from '../src/workflow/connector.js';
import { seal } from '../src/workflow/secret-box.js';

process.env.CONNECTOR_ENC_KEY = Buffer.alloc(32, 9).toString('base64');

const expired = () => seal({ access_token: 'old', refresh_token: 'r', expires_at: 0, scope: '' }, secretContext('u1', 'microsoft'));
const conn = (o: Record<string, unknown> = {}): any => ({ id: 'c1', firm: 'f1', user: 'u1', vendor: 'microsoft', account_email: 'a@firm.com', status: 'active', secret: expired(), ...o });
const tokenReply = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  mails.length = 0;
  pb = fakePb({ connectors: [conn()], users: [{ id: 'u1', name: 'Asha', email: 'asha@firm.com' }], tasks: [] });
});
afterEach(() => vi.restoreAllMocks());

describe('token refresh errors', () => {
  it('classifies vendor error codes', () => {
    expect(classifyTokenError(400, 'invalid_grant')).toBe('reconnect');
    expect(classifyTokenError(400, 'interaction_required')).toBe('reconnect');
    expect(classifyTokenError(401, 'invalid_client')).toBe('config');
    expect(classifyTokenError(401, 'unauthorized_client')).toBe('config');
    expect(classifyTokenError(401, '')).toBe('transient');
    expect(classifyTokenError(503, '')).toBe('transient');
  });

  it('an expired app secret does not mark the connection broken', async () => {
    tokenReply(401, { error: 'invalid_client' });
    await expect(accessToken(conn())).rejects.toBeInstanceOf(ConnectorConfigError);
    expect(pb.data.connectors[0].status).toBe('active');
    expect(pb.data.tasks).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('a bare 401 is not a reconnect either', async () => {
    tokenReply(401, {});
    await expect(accessToken(conn())).rejects.not.toBeInstanceOf(ReconnectNeeded);
    expect(pb.data.connectors[0].status).toBe('active');
  });

  it('tokens that cannot be opened are a server problem, not the lawyer\'s', async () => {
    await expect(accessToken(conn({ secret: 'garbage' }))).rejects.toBeInstanceOf(ConnectorConfigError);
    expect(pb.data.connectors[0].status).toBe('active');
  });

  it('a revoked grant marks needs_reconnect and tells the lawyer once', async () => {
    tokenReply(400, { error: 'invalid_grant' });
    await expect(accessToken(conn())).rejects.toBeInstanceOf(ReconnectNeeded);
    expect(pb.data.connectors[0].status).toBe('needs_reconnect');
    expect(pb.data.tasks).toHaveLength(1);
    expect(pb.data.tasks[0]).toMatchObject({ assignee: 'u1', status: 'open', priority: 'high', origin_id: 'c1' });
    expect(mails).toHaveLength(1);
    expect(mails[0].to.address).toBe('asha@firm.com');
    expect(mails[0].subject).toMatch(/Reconnect your Microsoft 365 account/);
    // A second failure while already broken sends nothing more.
    await expect(accessToken(conn({ status: 'needs_reconnect' }))).rejects.toBeInstanceOf(ReconnectNeeded);
    expect(pb.data.tasks).toHaveLength(1);
    expect(mails).toHaveLength(1);
  });
});
