import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { activeInvite, connectionFor, launchUrl, matchesDeployment, configuredAwsMode, approvalMode, awsInvitationIssues } from '../lib/os/aws-approval';
// @ts-ignore Worker runs directly as Node ESM.
import { directAudience, applicationEnvironment, networkOptions, googleWifConfig } from '../deploy/nyayasetu/terraform-worker/aws-access.mjs';
// @ts-ignore Worker runs directly as Node ESM.
import { managedIdentity, reconcileIdentity } from '../deploy/nyayasetu/terraform-worker/managed-ai.mjs';

const approval = 'a'.repeat(24);
const data = { accountId:'123456789012', sub:'firm', name:'Example', region:'us-east-2', machineType:'m7i-flex.large' as const,
  email:'admin@example.com', disk:50 };
const connection = connectionFor(data,approval);
const subject = '1'.repeat(21);
const template = 'https://example.s3.us-east-2.amazonaws.com/setup.yaml';
const config = { managedPool:'projects/1234567/locations/global/workloadIdentityPools/ns-runtime',
  managedAccount:'runtime@example-project.iam.gserviceaccount.com' };

describe('direct AWS approval', () => {
  it('builds the same audience as the direct template and binds each deployment to its own role', () => {
    const url = launchUrl(data,approval,subject,template);
    const query = new URLSearchParams(url.split('?').pop());
    expect(query.get('param_GoogleSubject')).toBe(subject);
    expect(query.get('param_FirmId')).toBe(approval.slice(0,15));
    expect(query.get('param_CustomerAccount')).toBe(data.accountId);
    const source = readFileSync('public/nyayasetu-aws-direct.yaml','utf8');
    expect(source.replaceAll('${CustomerAccount}',data.accountId).replaceAll('${DeploymentRegion}',data.region)
      .replaceAll('${ApprovalId}',approval)).toContain(directAudience(connection));
    expect(source).not.toContain('BrokerRoleArn');
    expect(() => directAudience({...connection,externalId:'b'.repeat(24)})).toThrow();
    expect(directAudience({...connection,roleArn:'arn:aws:iam::123456789012:role/Legacy'})).toBeNull();
  });
  it('refuses expired invitations and unexpected template hosts', () => {
    expect(activeInvite(new Date(100).toISOString(),100)).toBe(false);
    expect(activeInvite('invalid')).toBe(false);
    expect(activeInvite(new Date(101).toISOString(),100)).toBe(true);
    expect(() => launchUrl(data,approval,subject,'https://evil.invalid/t.yaml')).toThrow();
  });
  it('requires approval for the exact deployment requested', () => {
    const record = { approval, details:data, connected:true };
    expect(matchesDeployment(record,connection,data.sub,data.name,50)).toBe(true);
    for (const change of [{accountId:'123456789011'}, {region:'us-east-1'}, {machineType:'m6i.xlarge' as const}])
      expect(matchesDeployment(record,{...connection,...change},data.sub,data.name,50)).toBe(false);
    expect(matchesDeployment(record,connection,data.sub,data.name,100)).toBe(false);
    expect(matchesDeployment({...record,connected:false},connection,data.sub,data.name,50)).toBe(false);
  });
  it('prefers explicit routes, skips empty subnets and unsupported zones', () => {
    const subnets = ['private','full','unsupported','public'].map(SubnetId=>({SubnetId,VpcId:'vpc',
      State:'available',AvailabilityZone:SubnetId==='unsupported'?'b':'a',AvailableIpAddressCount:SubnetId==='full'?0:5}));
    const tables = [{VpcId:'vpc',Associations:[{Main:true}],Routes:[{State:'active',GatewayId:'igw-1',DestinationCidrBlock:'0.0.0.0/0'}]},
      {VpcId:'vpc',Associations:[{SubnetId:'private'}],Routes:[]}];
    expect(networkOptions(subnets,tables,[{Location:'a'}])).toEqual([{vpcId:'vpc',subnetId:'public',zone:'a'}]);
  });
  it('limits Google federation to the individual EC2 role and refuses mismatches on removal',async () => {
    const id = managedIdentity(config,data.accountId,approval.slice(0,15));
    expect(id.provider.attributeCondition).toContain('assumed-role/ns-' + approval.slice(0,15) + '-vm/');
    expect(googleWifConfig(Buffer.from(JSON.stringify(id.credentials)).toString('base64'))).toEqual(id.credentials);
    const read = vi.fn().mockResolvedValue({...id.provider,state:'ACTIVE'});
    await reconcileIdentity(id,false,undefined,read);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockResolvedValue({...id.provider,aws:{accountId:'wrong'}});
    await expect(reconcileIdentity(id,true,undefined,read)).rejects.toThrow('managed_identity_mismatch');
  });
  it('keeps secrets out of managed customer data by default',async () => {
    const source = 'LLM_PROVIDER=gemini\nGEMINI_PROJECT=example\nMODEL_CHAT=gemini-X\nGEMINI_LOCATION=global\nSMTP_PASSWORD=private\n';
    const secrets = { readSource: async()=>Buffer.from(source) };
    expect((await applicationEnvironment(config,data.accountId,secrets)).toString()).not.toContain('private');
    expect((await applicationEnvironment({...config,fullEnvAccount:data.accountId},data.accountId,secrets)).toString()).toBe(source);
  });
});

it('pins managed Google as a separate approval mode and requires the federation inputs', () => {
  const env={TYPE3_AWS_AI_MODE:'managed_google',TYPE3_AWS_AI_POOL:config.managedPool,TYPE3_AWS_AI_EMAIL:config.managedAccount,APP_URL:'https://console.example.com'};
  expect(configuredAwsMode(env)).toBe('managed_google');
  expect(approvalMode('managed_google')).toBe('managed_google');
  expect(approvalMode('')).toBe('managed');
  expect(awsInvitationIssues(env)).toEqual([]);
  expect(awsInvitationIssues({...env,TYPE3_AWS_AI_POOL:''})).toContain('TYPE3_AWS_AI_POOL');
  expect(awsInvitationIssues({...env,TYPE3_AWS_AI_MODE:'bad'})).toContain('TYPE3_AWS_AI_MODE');
});
