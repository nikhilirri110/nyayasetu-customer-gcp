import { describe, expect, it } from 'vitest';
import { awsTarget, type3StatePrefix, validAwsTarget, verifyFirmAndJob } from '../deploy/nyayasetu/terraform-worker/config.mjs';
import { awsSourceName, googleWifConfig } from '../deploy/nyayasetu/terraform-worker/aws-access.mjs';
import { validateAwsState } from '../deploy/nyayasetu/terraform-worker/aws-executor.mjs';

const target = { accountId: '123456789012', roleArn: 'arn:aws:iam::123456789012:role/CustomerDeploy',
  externalId: '12345678-1234-1234-1234-123456789012', region: 'ap-south-1',
  vpcId: 'vpc-12345678', subnetId: 'subnet-12345678', machineType: 'm7i-flex.large' };
const id = 'a12345678901234';
const firm = { id, sub: 'demolaw', name: 'Demo Law', admin_name: 'Admin', admin_email: 'admin@example.com',
  deployment_type: 'type3', cloud_provider: 'aws', deployment_ownership: 'customer',
  aws_account_id: target.accountId, aws_role_arn: target.roleArn, aws_external_id: target.externalId,
  aws_region: target.region, aws_vpc_id: target.vpcId, aws_subnet_id: target.subnetId,
  aws_machine_type: target.machineType, boot_disk_gb: 50, terraform_state_prefix: type3StatePrefix(id) };
const job = { id: 'b12345678901234', firm: id, firm_id: id, firm_slug: firm.sub,
  kind: 'type3_apply', deployment_ownership: 'customer', terraform_state_prefix: type3StatePrefix(id) };

describe('customer AWS deployment', () => {
  it('requires the role to belong to the selected account', () => {
    expect(validAwsTarget(target)).toBe(true);
    expect(validAwsTarget({ ...target, accountId: '999999999999' })).toBe(false);
    expect(validAwsTarget({ ...target, roleArn: 'arn:aws:iam::123456789012:user/admin' })).toBe(false);
  });
  it('validates the job and refuses managed AWS or mismatched state', () => {
    expect(awsTarget(firm)).toEqual(target);
    expect(verifyFirmAndJob(job, firm).operation).toBe('apply');
    expect(() => verifyFirmAndJob(job, { ...firm, deployment_ownership: 'nyayasetu' })).toThrow();
    expect(() => verifyFirmAndJob({ ...job, terraform_state_prefix: 'other' }, firm)).toThrow();
  });
  it('isolates source names by account and rejects invalid federation configuration', () => {
    expect(awsSourceName('example-project', target.accountId, 'base-env')).toBe('projects/example-project/secrets/ns-aws-123456789012-base-env/versions/latest');
    expect(() => awsSourceName('bad', target.accountId, 'wif')).toThrow();
    expect(() => googleWifConfig('')).toThrow();
  });
  it('rejects state for a different firm or account', () => {
    const state = { version: 4, resources: [{ mode: 'managed', type: 'aws_iam_role', name: 'vm',
      instances: [{ attributes: { name: 'ns-' + id + '-vm', arn: 'arn:aws:iam::123456789012:role/ns-' + id + '-vm', tags: { FirmId: id } } }] }] };
    expect(() => validateAwsState(JSON.stringify(state), id, target.accountId)).not.toThrow();
    expect(() => validateAwsState(JSON.stringify(state), id, '999999999999')).toThrow();
    expect(() => validateAwsState(JSON.stringify(state), 'b12345678901234', target.accountId)).toThrow();
  });
});
