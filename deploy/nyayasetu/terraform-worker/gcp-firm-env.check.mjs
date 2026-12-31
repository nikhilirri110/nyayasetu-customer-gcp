import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadFirmEnv } from './gcp-firm-env.mjs';
import { checkCustomerEnvironment, centralDefaults, verifyCustomerSource } from './preflight.mjs';
import { GcpSecretManager } from './secret-manager.mjs';
const id = 'example-project';
const customer = { projectId:id, region:'asia-south1', zone:'asia-south1-a', firmSlug:'firmone',
  serviceAccountEmail:'ns-deployer@'+id+'.iam.gserviceaccount.com',
  runtimeServiceAccountEmail:'ns-runtime@'+id+'.iam.gserviceaccount.com' };
const payload = {cloud:'gcp', id, customer, data:Buffer.from('MODEL_CHAT=test').toString('base64')};
const access = {verify:async()=>({ok:true,mode:'customer_managed'})};
function setup(number) {
  const writes = [];
  const scoped = {
    latestVersion:async()=>number ? {number,enabled:true} : undefined,
    hasEnabledVersion:async()=>!!number,
    addVersion:async(p,s,b)=>writes.push([p,s,b.toString()]),
  };
  const manager = {withTokenProvider:()=>scoped,readSource:async()=>{throw Error('unexpected source read');}};
  return {manager,scoped,writes};
}
test('existing firm wins without central secret access',async()=>{
  assert.equal(await checkCustomerEnvironment(setup('1').manager, customer, 'central'),'target');
});
test('empty firm uses safe Gemini defaults bound to the customer project',async()=>{
  const {manager}=setup();
  manager.readSource=async()=>Buffer.from('LLM_PROVIDER=gemini\nMODEL_CHAT=gemini-test\nGCP_PROJECT=operator\nSMTP_PASSWORD=hidden\nANTHROPIC_API_KEY=hidden\nPLATFORM_SECRET=hidden');
  assert.equal(await checkCustomerEnvironment(manager,customer,'central'),'central');
  const result=await centralDefaults(manager,'central',id);
  assert.equal(result.toString(), 'LLM_PROVIDER=gemini\nMODEL_CHAT=gemini-test\nGCP_PROJECT=example-project\nGEMINI_PROJECT=example-project\n');
});
test('unusable defaults block verification',async()=>{
  const {manager}=setup();
  manager.readSource=async()=>Buffer.from('SMTP_PASSWORD=hidden');
  const report=await verifyCustomerSource({ok:true,checks:[]},manager,customer,'central');
  assert.equal(report.ok,false);
  assert.doesNotMatch(JSON.stringify(report),/hidden/);
});
test('access denied never falls back',async()=>{
  const {manager,scoped}=setup();
  scoped.hasEnabledVersion=async()=>{throw Error('denied');};
  await assert.rejects(checkCustomerEnvironment(manager,customer,'central'),/target_secret_unavailable/);
});
test('first upload goes only to the named firm',async()=>{
  const {manager,writes}=setup();
  await uploadFirmEnv(payload,manager,access);
  assert.deepEqual(writes,[[id,'firmone-base-env','MODEL_CHAT=test']]);
});
test('replacement needs confirmation matching the current version',async()=>{
  const {manager,writes}=setup('5');
  assert.equal((await uploadFirmEnv(payload,manager,access)).confirmVersion,'5');
  await assert.rejects(uploadFirmEnv({...payload,replaceVersion:'4'},manager,access),/exists/);
  assert.equal(writes.length,0);
  await uploadFirmEnv({...payload,replaceVersion:'5'},manager,access);
  assert.equal(writes.length,1);
});
test('wrong project or unverified access cannot upload',async()=>{
  const {manager,writes}=setup();
  await assert.rejects(uploadFirmEnv({...payload,id:'another-project'},manager,access));
  await assert.rejects(uploadFirmEnv(payload,manager,{verify:async()=>({ok:false})}));
  assert.equal(writes.length,0);
});
test('disabled versions are not empty secrets',async()=>{
  const m=new GcpSecretManager({tokenProvider:async()=>'mock',fetchImpl:async()=>Response.json({state:'DISABLED',name:'versions/9'})});
  await assert.rejects(m.hasEnabledVersion(id,'firmone-base-env',true),/secret_version_missing/);
});
