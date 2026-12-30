import { describe, expect, it, vi } from 'vitest';
import { AwsClient } from 'google-auth-library';
import { managedIdentity } from '../deploy/nyayasetu/terraform-worker/managed-ai.mjs';
import { checkAwsState } from '../deploy/nyayasetu/terraform-worker/aws-executor.mjs';
import { isRetryable, safeErrorCode } from '../deploy/nyayasetu/terraform-worker/worker-core.mjs';
import { deploymentSpecs, EC2_TYPES } from '../lib/os/ec2';
import { validAwsTarget } from '../deploy/nyayasetu/terraform-worker/config.mjs';

const id = 'a12345678901234';
const account = '123456789012';

describe('AWS onboarding regressions', () => {
  it('displays EC2 even on legacy records with stale GCP defaults', () => {
    const legacy = { gcp_machine_type: 'e2-standard-4', gcp_zone: 'asia-south1-a', boot_disk_gb: 50 };
    expect(deploymentSpecs(legacy).machine).toBe('e2-standard-4');
    for (const machineType of EC2_TYPES) {
      const spec = deploymentSpecs({ ...legacy, cloud_provider: 'aws', aws_machine_type: machineType, aws_region: 'us-east-2' });
      expect(spec.location).toBe('us-east-2');
      expect(spec.machine).toContain(machineType + ' · ');
      expect(spec.disk).toBe('50 GiB gp3 EBS');
      expect(validAwsTarget({ accountId: account, roleArn: 'arn:aws:iam::123456789012:role/Deploy',
        externalId: '0123456789abcdef', region: 'us-east-2', machineType,
        vpcId: 'vpc-12345678', subnetId: 'subnet-12345678' })).toBe(true);
    }
  });

  it('accepts empty state but fails closed on malformed or foreign state', async () => {
    const read = stdout => checkAwsState(async () => ({ stdout }), id, account);
    expect(await read('')).toBe(false);
    expect(await read('{"version":4,"resources":[]}')).toBe(true);
    await expect(read('{')).rejects.toThrow('aws_state_invalid');
    await expect(read('{"version":4,"resources":[{"type":"google_compute_instance"}]}')).rejects.toThrow('state_identity_mismatch');
  });

  it.each([
    ['does not match any of the checksums recorded in the dependency lock file', 'aws_provider_checksum'],
    ['403 backend denied', 'aws_state_read_failed'],
  ])('classifies %s without logging provider output', async (stderr, code) => {
    const tf = async () => { throw { stderr: stderr + ' sensitive details' }; };
    await expect(checkAwsState(tf, id, account)).rejects.toThrow(new RegExp('^' + code + '$'));
    expect(safeErrorCode(new Error(code))).toBe(code);
  });

  it.each(['aws_provider_checksum', 'aws_ai_failed', 'aws_startup_failed'])('does not repeat apply on %s', code => {
    expect(safeErrorCode(new Error(code))).toBe(code);
    expect(isRetryable(code)).toBe(false);
  });

  it('includes refreshed EC2 session tokens using the actual Google auth library with mocked IMDSv2', async () => {
    const { credentials } = managedIdentity({ managedPool: 'projects/1234567/locations/global/workloadIdentityPools/ns-runtime',
      managedAccount: 'runtime@example-project.iam.gserviceaccount.com' }, account, id);
    const client = new AwsClient(credentials);
    let counter = 0;
    const mock = vi.spyOn(client.transporter, 'request').mockImplementation(async ({ url }) => {
      const path = new URL(url).pathname;
      if (path.endsWith('/api/token')) return { data: 'metadata' };
      if (path.endsWith('/availability-zone')) return { data: 'us-east-2a' };
      if (path.endsWith('/security-credentials')) return { data: 'test-role' };
      if (path.endsWith('/test-role')) return { data: { AccessKeyId: 'example', SecretAccessKey: 'fixture', Token: 'temporary-' + ++counter } };
      throw new Error('Unexpected endpoint');
    });
    try {
      for (const key of ['AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN','AWS_REGION','AWS_DEFAULT_REGION'])
        vi.stubEnv(key, undefined);
      for (const expected of ['temporary-1', 'temporary-2']) {
        const request = JSON.parse(decodeURIComponent(await client.retrieveSubjectToken()));
        expect(request.headers.find(h => h.key.toLowerCase() === 'x-amz-security-token')?.value).toBe(expected);
      }
    } finally { mock.mockRestore(); vi.unstubAllEnvs(); }
  });
});
