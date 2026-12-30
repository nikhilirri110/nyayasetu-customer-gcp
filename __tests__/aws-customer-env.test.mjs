import { describe, expect, it, vi } from 'vitest';
import { readFile, stat } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { uploadDirectAwsEnv, adoptDirectUpload, validateUploadedSecret } from '../deploy/nyayasetu/terraform-worker/aws-customer-env.mjs';

const account = '123456789012', approval = 'a'.repeat(24), firmId = approval.slice(0,15);
const target = {accountId:account, region:'us-east-2', machineType:'m7i-flex.large', externalId:approval,
  roleArn:'arn:aws:iam::'+account+':role/NyayaSetuDirect-'+approval};
const config = {managedPool:'projects/123456/locations/global/workloadIdentityPools/ns-runtime',
  managedSource:'projects/managed-project/secrets/ai/versions/latest',fullEnvAccount:account};
const payload = {cloud:'aws',id:account,approval,target};
const name = 'ns-'+firmId+'-base-env';
const ARN = 'arn:aws:secretsmanager:us-east-2:'+account+':secret:'+name+'-ABC123';
const metadata = {ARN,Name:name,Description:'Nyaya Setu direct environment upload: '+approval,
  Tags:[{Key:'Application',Value:'nyayasetu'},{Key:'FirmId',Value:firmId},{Key:'Ownership',Value:'customer'}],
  VersionIdsToStages:{version:['AWSCURRENT']}};
const managed = 'LLM_PROVIDER=gemini\nGEMINI_PROJECT=managed-project\nGEMINI_LOCATION=global\nMODEL_CHAT=gemini-x\nSMTP_PASSWORD=operator-only\n';
const customer = 'SMTP_PASSWORD=customer-value\nLLM_PROVIDER=anthropic\nNS_MAIL_KEY=untrusted\n';

describe('direct AWS environment upload', () => {
  it('creates the final firm secret in the approved AWS account and never writes GCP', async () => {
    const secrets = {readSource:vi.fn(async()=>Buffer.from(managed)),createWithVersion:vi.fn()};
    const credentials = vi.fn(async()=>({AWS_REGION:target.region}));
    let file;
    const command = vi.fn(async args => {
      expect(args.slice(0,4)).toEqual(['secretsmanager','create-secret','--name',name]);
      expect(args).toContain('Key=FirmId,Value='+firmId);
      expect(args.join(' ')).not.toContain('customer-value');
      file = args.at(-1).slice('file://'.length);
      const stored = parseEnv(await readFile(file,'utf8'));
      expect(stored.SMTP_PASSWORD).toBe('customer-value');
      expect(stored.LLM_PROVIDER).toBe('gemini');
      expect(stored.GEMINI_PROJECT).toBe('managed-project');
      expect(stored.NS_MAIL_KEY).toBe('firm-only');
      expect((await stat(file)).mode & 0o777).toBe(0o600);
      return {stdout:JSON.stringify({ARN,VersionId:'version'})};
    });
    const relay = vi.fn(()=> 'NS_MAIL_KEY=firm-only\n');
    expect(await uploadDirectAwsEnv(payload,Buffer.from(customer),config,secrets,{credentials,command,mail:relay,env:{NS_MAIL_ROOT:'test'}})).toEqual({ok:true});
    expect(credentials).toHaveBeenCalledWith(target,config,expect.anything());
    expect(secrets.readSource).toHaveBeenCalledExactlyOnceWith(config.managedSource);
    expect(secrets.createWithVersion).not.toHaveBeenCalled();
    expect(relay).toHaveBeenCalledWith(firmId,expect.anything());
    await expect(stat(file)).rejects.toMatchObject({code:'ENOENT'});
  });
  it('rejects mismatched approval, account or non-direct role before AWS calls', async () => {
    const credentials = vi.fn(), command = vi.fn(), secrets = {readSource:vi.fn()};
    for (const invalid of [{...payload,id:'123456789013'}, {...payload,approval:'b'.repeat(24)}, {...payload,target:{...target,roleArn:'arn:aws:iam::'+account+':role/Broker'}}]) {
      await expect(uploadDirectAwsEnv(invalid,Buffer.from(customer),config,secrets,{credentials,command})).rejects.toThrow();
    }
    expect(credentials).not.toHaveBeenCalled(); expect(command).not.toHaveBeenCalled(); expect(secrets.readSource).not.toHaveBeenCalled();
  });
  it('refuses oversized combined content and never overwrites an existing secret', async () => {
    const credentials = vi.fn(async()=>({})), command = vi.fn(async()=>{throw Error('customer_secret_exists')});
    const secrets = {readSource:vi.fn(async()=>Buffer.from(managed))};
    await expect(uploadDirectAwsEnv(payload,Buffer.alloc(65536,65),config,secrets,{credentials,command,env:{}})).rejects.toThrow('invalid_env_file');
    expect(command).not.toHaveBeenCalled();
    await expect(uploadDirectAwsEnv(payload,Buffer.from(customer),config,secrets,{credentials,command,env:{}})).rejects.toThrow('customer_secret_exists');
    expect(command).toHaveBeenCalledTimes(1);
    expect(command.mock.calls[0][0][1]).toBe('create-secret');
  });
});

describe('Terraform adoption of an uploaded AWS secret', () => {
  it('imports only metadata of the exact approval-bound secret', async () => {
    const command=vi.fn(async()=>({stdout:JSON.stringify(metadata)})), tf=vi.fn(async()=>({stdout:''}));
    expect(await adoptDirectUpload(tf,target,firmId,false,{},undefined,command)).toBe(true);
    expect(command.mock.calls[0][0]).toEqual(['secretsmanager','describe-secret','--secret-id',name]);
    expect(tf).toHaveBeenCalledExactlyOnceWith(['import','-input=false','-no-color','-lock-timeout=5m','-var=create_firm_vm=false','aws_secretsmanager_secret.firm',ARN]);
  });
  it('refuses unrelated, deleted, uninitialized or wrongly tagged secrets', () => {
    for (const bad of [{...metadata,Description:'other'},{...metadata,ARN:ARN.replace(account,'123456789013')},{...metadata,DeletedDate:'today'},{...metadata,Tags:[]},{...metadata,VersionIdsToStages:{}}])
      expect(()=>validateUploadedSecret(bad,target,firmId)).toThrow('state_identity_mismatch');
  });
  it('keeps the optional no-upload deployment and refuses to lose a confirmed upload', async () => {
    const tf=vi.fn(async()=>({stdout:''})), command=vi.fn(async()=>{throw Error('aws_not_found')});
    expect(await adoptDirectUpload(tf,target,firmId,false,{},undefined,command,false)).toBe(false);
    await expect(adoptDirectUpload(tf,target,firmId,false,{},undefined,command,true)).rejects.toThrow('state_identity_mismatch');
    expect(tf).not.toHaveBeenCalled();
  });
  it('does not re-import a tracked secret but checks it if upload was confirmed', async () => {
    const tf=vi.fn(async()=>({stdout:'aws_secretsmanager_secret.firm\n'}));
    const command=vi.fn(async()=>({stdout:JSON.stringify({...metadata,Description:''})}));
    expect(await adoptDirectUpload(tf,target,firmId,true,{},undefined,command,false)).toBe(false);
    expect(command).not.toHaveBeenCalled();
    expect(await adoptDirectUpload(tf,target,firmId,true,{},undefined,command,true)).toBe(false);
    expect(command).toHaveBeenCalledTimes(1);
    expect(tf.mock.calls.every(([args])=>args[0]==='state')).toBe(true);
  });
});
