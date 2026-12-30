import { createServer } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signRequest } from '../deploy/nyayasetu/terraform-worker/auth.mjs';
import { createWorkerApi } from '../deploy/nyayasetu/terraform-worker/server.mjs';

const signingKey = 'multicloud-worker-test-key-not-a-secret';
const gcpTarget = {
  projectId: 'customer-test-project',
  serviceAccountEmail: 'ns-deployer@customer-test-project.iam.gserviceaccount.com',
  region: 'asia-south1', zone: 'asia-south1-a',
};
const awsTarget = {
  accountId: '123456789012', roleArn: 'arn:aws:iam::123456789012:role/CustomerDeploy',
  externalId: 'test-external-id-0123456789', region: 'ap-south-1',
  machineType: 'm7i-flex.large', vpcId: 'vpc-12345678', subnetId: 'subnet-12345678',
};
const verifier = {
  verify: vi.fn(async () => ({ ok: true, provider: 'gcp' })),
  verifyAws: vi.fn(async () => ({ ok: true, provider: 'aws' })),
  discoverAws: vi.fn(async () => ({ ok: true, networks: [] })),
  uploadEnv: vi.fn(async () => ({ ok: true })),
};
let server, base;

beforeAll(async () => {
  server = createServer(createWorkerApi({ worker: {}, signingKey, verifier }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});
beforeEach(() => vi.clearAllMocks());

async function verify(payload, signed = true, route = '/verify') {
  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const headers = { 'content-type': 'application/json' };
  if (signed) {
    headers['x-type3-timestamp'] = timestamp;
    headers['x-type3-signature'] = signRequest(signingKey, timestamp, 'POST', route, body);
  }
  const response = await fetch(`${base}${route}`, { method: 'POST', headers, body });
  return { status: response.status, body: await response.json() };
}

describe('combined AWS and GCP verification worker', () => {
  it('routes alternating valid GCP and AWS requests to the correct verifier in one process', async () => {
    expect(await verify(gcpTarget)).toEqual({ status: 200, body: { ok: true, provider: 'gcp' } });
    expect(await verify({ cloud: 'aws', target: awsTarget })).toEqual({ status: 200, body: { ok: true, provider: 'aws' } });
    expect(await verify(gcpTarget)).toEqual({ status: 200, body: { ok: true, provider: 'gcp' } });
    expect(verifier.verify).toHaveBeenCalledTimes(2);
    expect(verifier.verify).toHaveBeenCalledWith(gcpTarget);
    expect(verifier.verifyAws).toHaveBeenCalledExactlyOnceWith(awsTarget);
    expect(verifier.discoverAws).not.toHaveBeenCalled();
  });

  it('allows AWS network discovery before VPC and subnet have been selected', async () => {
    const { vpcId: _vpcId, subnetId: _subnetId, ...connection } = awsTarget;
    expect(await verify({ cloud: 'aws', target: connection, discover: true })).toEqual({ status: 200, body: { ok: true, networks: [] } });
    expect(verifier.discoverAws).toHaveBeenCalledExactlyOnceWith(connection);
    expect(verifier.verifyAws).not.toHaveBeenCalled();
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it('rejects a mismatched AWS role account and a GCP target submitted as AWS', async () => {
    expect((await verify({ cloud: 'aws', target: { ...awsTarget, accountId: '999999999999' } })).status).toBe(400);
    expect((await verify({ cloud: 'aws', target: gcpTarget })).status).toBe(400);
    expect(verifier.verify).not.toHaveBeenCalled();
    expect(verifier.verifyAws).not.toHaveBeenCalled();
    expect(verifier.discoverAws).not.toHaveBeenCalled();
  });

  it('rejects unsigned verification for both providers before cloud access', async () => {
    expect((await verify(gcpTarget, false)).status).toBe(401);
    expect((await verify({ cloud: 'aws', target: awsTarget }, false)).status).toBe(401);
    expect(verifier.verify).not.toHaveBeenCalled();
    expect(verifier.verifyAws).not.toHaveBeenCalled();
  });
});

it('accepts direct uploads only on the dedicated signed worker endpoint', async () => {
  const payload = { cloud:'aws', id:awsTarget.accountId, approval:'a'.repeat(24), target:awsTarget, data:'S0VZPXZhbHVl' };
  expect((await verify(payload, false, '/customer-env/aws-direct')).status).toBe(401);
  expect((await verify(payload, true, '/customer-env')).status).toBe(400);
  expect((await verify({...payload, approval:undefined}, true, '/customer-env/aws-direct')).status).toBe(400);
  expect(verifier.uploadEnv).not.toHaveBeenCalled();
  expect(await verify(payload,true,'/customer-env/aws-direct')).toEqual({status:200, body:{ok:true}});
  expect(verifier.uploadEnv).toHaveBeenCalledExactlyOnceWith(payload);
});

it('passes a signed managed Google mode but rejects unknown modes', async () => {
  expect((await verify({cloud:'aws',target:awsTarget,aiMode:'managed_google'})).status).toBe(200);
  expect(verifier.verifyAws).toHaveBeenCalledExactlyOnceWith(awsTarget,'managed_google');
  expect((await verify({cloud:'aws',target:awsTarget,aiMode:'unexpected'})).status).toBe(400);
});
