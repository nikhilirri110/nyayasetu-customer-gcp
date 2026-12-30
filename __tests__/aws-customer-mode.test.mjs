import { expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { awsApplyDiagnostic, awsExecutionMode } from '../deploy/nyayasetu/terraform-worker/aws-executor.mjs';
import { uploadDirectAwsEnv } from '../deploy/nyayasetu/terraform-worker/aws-customer-env.mjs';
import { verifyAwsAccess } from '../deploy/nyayasetu/terraform-worker/aws-access.mjs';
import { waitForApplicationHealth } from '../deploy/nyayasetu/terraform-worker/terraform.mjs';

const accountId = '123456789012', externalId = 'a'.repeat(24), firmId = externalId.slice(0,15);
const target = {accountId,externalId,roleArn:'arn:aws:iam::'+accountId+':role/NyayaSetuDirect-'+externalId,
  region:'us-east-2',machineType:'m7i-flex.large',vpcId:'vpc-12345678',subnetId:'subnet-12345678'};
const name = 'ns-'+firmId+'-base-env';
const ARN = 'arn:aws:secretsmanager:us-east-2:'+accountId+':secret:'+name+'-ABC123';
const metadata = {ARN,Name:name,Description:'Nyaya Setu direct environment upload: '+externalId,
  Tags:[{Key:'Application',Value:'nyayasetu'},{Key:'FirmId',Value:firmId},{Key:'Ownership',Value:'customer'}],
  VersionIdsToStages:{current:['AWSCURRENT']}};
const creds = async () => ({});
it('keeps customer env exactly unchanged, without operator source or relay',async()=>{
  const bytes = Buffer.from('LLM_PROVIDER=anthropic\nMODEL_CHAT=customer-model\nSMTP_PASSWORD=customer-only\n');
  const readSource = vi.fn(()=>{throw Error('operator data must not be read')});
  const relay = vi.fn(()=>{throw Error('operator mail must not be merged')});
  const command = vi.fn(async args=>{
    expect(args[1]).toBe('create-secret');
    expect(await readFile(args.at(-1).slice(7))).toEqual(bytes);
    return {stdout:JSON.stringify({ARN,VersionId:'current'})};
  });
  expect(await uploadDirectAwsEnv({cloud:'aws',id:accountId,approval:externalId,target,aiMode:'customer'},bytes,{}, {readSource}, {credentials:creds,command,mail:relay,env:{NS_MAIL_ROOT:'configured'}})).toEqual({ok:true});
  expect(readSource).not.toHaveBeenCalled(); expect(relay).not.toHaveBeenCalled();
});
it('verifies AWS access before upload, and independently identifies a verified customer secret',async()=>{
  const readSource = vi.fn(()=>{throw Error('operator data must not be read')});
  let current = null;
  const command = async args=>{
    if (args[1]==='describe-subnets') return {stdout:JSON.stringify({Subnets:[{VpcId:target.vpcId,State:'available'}]})};
    if (args[1]==='describe-route-tables') return {stdout:JSON.stringify({RouteTables:[{Routes:[{State:'active',GatewayId:'igw-test',DestinationCidrBlock:'0.0.0.0/0'}]}]})};
    if (args[1]==='describe-secret') {
      if (!current) throw Error('aws_not_found');
      return {stdout:JSON.stringify(current)};
    }
    throw Error('unexpected');
  };
  const verify = ()=>verifyAwsAccess(target,{}, {readSource},'customer',{credentials:creds,command});
  expect(await verify()).toMatchObject({ok:true,sourceReady:false,aiMode:'customer'});
  current=metadata;
  expect(await verify()).toMatchObject({ok:true,sourceReady:true,aiMode:'customer'});
  current={...metadata,Tags:[]};
  expect(await verify()).toMatchObject({ok:false,sourceReady:false});
  expect(readSource).not.toHaveBeenCalled();
});
it('requires startup completion but does not require Google voice when it is explicitly disabled',async()=>{
  const f=vi.fn(async url=>{
    expect(url).toContain('/api/version');
    return new Response(JSON.stringify({awsStage:'finished'}));
  });
  await waitForApplicationHealth('https://example.com',undefined,{requireVoice:false,awsStage:async stage=>stage==='finished',fetchImpl:f});
  expect(f).toHaveBeenCalledTimes(1);
});

it('preserves the uploaded secret description without expanding the role', async () => {
  const tf = await readFile(new URL('../deploy/nyayasetu/terraform-aws/main.tf', import.meta.url), 'utf8');
  const secret = tf.split('resource "aws_secretsmanager_secret" "firm" {')[1].split('resource "aws_iam_role"')[0];
  expect(secret).toMatch(/ignore_changes\s*=\s*\[description\]/);
  const policy = await readFile(new URL('../public/nyayasetu-aws-direct.yaml', import.meta.url),'utf8');
  expect(policy).not.toContain('secretsmanager:UpdateSecret');
});
it.each([
  ['UpdateSecret: AccessDeniedException', 'aws_secret_update_denied'],
  ['UnauthorizedOperation', 'aws_permission_denied'],
  ['InsufficientInstanceCapacity', 'aws_capacity_unavailable'],
  ['VcpuLimitExceeded', 'aws_quota_exceeded'],
  ['Unknown error', 'aws_terraform_operation_failed'],
])('classifies Terraform diagnostic %s with fixed codes only',(stderr, expected)=>{
  expect(awsApplyDiagnostic({stderr: stderr + ' PRIVATE_TEST_VALUE'})).toBe(expected);
});

it('uses managed identity with the customer environment rather than managed text models', () => {
  expect(awsExecutionMode(true, 'managed_google')).toEqual({customerMode:true,managedGoogle:true,managedModels:false});
  expect(awsExecutionMode(true, 'customer')).toEqual({customerMode:true,managedGoogle:false,managedModels:false});
  expect(awsExecutionMode(true, '')).toEqual({customerMode:false,managedGoogle:false,managedModels:true});
  expect(awsExecutionMode(false, 'managed_google')).toEqual({customerMode:false,managedGoogle:false,managedModels:false});
});
it('stores the exact customer bytes for managed Google without reading managed models or relay values', async () => {
  const bytes=Buffer.from('LLM_PROVIDER=anthropic\nMODEL_CHAT=customer-text\nSMTP_PASSWORD=customer-only\n');
  const readSource=vi.fn(()=>{throw Error('must not read operator data')});
  const mail=vi.fn(()=>{throw Error('must not use operator mail')});
  const command=vi.fn(async args=>{
    expect(await readFile(args.at(-1).slice(7))).toEqual(bytes);
    return {stdout:JSON.stringify({ARN,VersionId:'current'})};
  });
  const payload={cloud:'aws',id:accountId,approval:externalId,target,aiMode:'managed_google'};
  await expect(uploadDirectAwsEnv(payload,bytes,{}, {readSource}, {credentials:creds,command,mail})).rejects.toThrow('invalid_customer_target');
  expect(await uploadDirectAwsEnv(payload,bytes,{managedPool:'pool'}, {readSource}, {credentials:creds,command,mail,env:{NS_MAIL_ROOT:'configured'}})).toEqual({ok:true});
  expect(readSource).not.toHaveBeenCalled(); expect(mail).not.toHaveBeenCalled();
});
it('verifies the managed pool and requires a customer upload without managed Gemini source',async()=>{
  const readSource=vi.fn(()=>{throw Error('must not read operator data')});
  const poolCheck=vi.fn(async()=>{});
  let current;
  const command=async args=>{
    if (args[1]==='describe-subnets') return {stdout:JSON.stringify({Subnets:[{VpcId:target.vpcId,State:'available'}]})};
    if (args[1]==='describe-route-tables') return {stdout:JSON.stringify({RouteTables:[{Routes:[{State:'active',GatewayId:'igw-test',DestinationCidrBlock:'0.0.0.0/0'}]}]})};
    if (args[1]==='describe-secret') { if (!current) throw Error('aws_not_found'); return {stdout:JSON.stringify(current)}; }
    throw Error('unexpected');
  };
  const verify=()=>verifyAwsAccess(target,{}, {readSource},'managed_google',{credentials:creds,command,poolCheck});
  expect(await verify()).toMatchObject({ok:true,sourceReady:false,aiMode:'managed_google'});
  current=metadata;
  expect(await verify()).toMatchObject({ok:true,sourceReady:true,aiMode:'managed_google'});
  poolCheck.mockRejectedValueOnce(Error('not available'));
  expect(await verify()).toMatchObject({ok:false,sourceReady:true,aiMode:'managed_google'});
  expect(readSource).not.toHaveBeenCalled();
});
it('sets the managed voice project without overriding the customer text configuration', async ()=>{
  const startup=await readFile(new URL('../deploy/nyayasetu/terraform-aws/scripts/startup.sh.tftpl',import.meta.url),'utf8');
  expect(startup).toContain("if [ -n '${managed_google_project}' ]; then");
  expect(startup).toContain('NS_MANAGED_GOOGLE_PROJECT=%s');
  const overlay=await readFile(new URL('../deploy/nyayasetu/firm.aws-managed-google.compose.yml',import.meta.url),'utf8');
  expect(overlay).toContain('VOICE_GCP_PROJECT:');
  for (const key of ['LLM_PROVIDER:', 'GEMINI_PROJECT:', 'MODEL_CHAT:', 'ANTHROPIC_API_KEY:']) expect(overlay).not.toContain(key);
});
