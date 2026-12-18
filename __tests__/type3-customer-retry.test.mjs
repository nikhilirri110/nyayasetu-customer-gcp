import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { it, expect, vi } from 'vitest';
import { createTerraformExecutor } from '../deploy/nyayasetu/terraform-worker/terraform.mjs';
import { checkResources } from '../deploy/nyayasetu/terraform-worker/preflight.mjs';
const project = 'noted-will-518014-m0';
const firm = {id:'a12345678901234', sub:'demolaw',name:'Demo',deployment_ownership:'customer',
  gcp_project_id:project,customer_service_account_email:'ns-deployer@'+project+'.iam.gserviceaccount.com',
  gcp_zone:'asia-south1-a',gcp_region:'asia-south1',gcp_machine_type:'e2-standard-4',boot_disk_gb:50};
const state = JSON.stringify({version:4,resources:[{name:'firm_web',type:'google_compute_firewall',mode:'managed',
  instances:[{attributes:{project,name:'demolaw-web',firewall_id:'11'}}]}]});
it.each(['labels','conflict','healthy'])('executes the customer retry path (%s)',async outcome=>{
  const root=await mkdtemp(path.join(tmpdir(),'ns-customer-test-'));
  const logs=vi.spyOn(console,'error').mockImplementation(()=>{});
  const steps=[];
  const readSource=vi.fn(async()=>Buffer.from('synthetic-secret'));
  const manager={readSource,withTokenProvider:()=>({hasEnabledVersion:async()=>true})};
  const executor=createTerraformExecutor({
    terraformRoot:path.resolve('deploy/nyayasetu/terraform'),workRoot:root,stateBucket:'mock-state',
    letsencryptEmail:'ops@example.test',secretManager:manager,verifyAccess:async()=>true,
    resourceCheck:(...args)=>checkResources(...args,{
      tokenProvider:async()=>'mock',fetchImpl:async url=>url.includes('demolaw-web')
        ?Response.json({name:'demolaw-web',id:outcome==='conflict'?'99':'11'}):new Response(null,{status:404}),
    }),
    runCommand:async(_cmd,args)=>{
      steps.push(args[0]);
      if(args[0]==='state')return {stdout:state};
      if(args.includes('-var=create_firm_vm=true') && outcome==='labels'){
        const err=Error('unsafe');
        err.stdout='synthetic-secret compute.instances.setLabels';
        err.stderr='Authorization: Bearer token-private Error 403';
        throw err;
      }
      if(args[0]==='output')return {stdout:JSON.stringify({instance_name:{value:'ns-demolaw'},
        external_ip:{value:'203.0.113.1'},firm_url:{value:'https://demolaw.203-0-113-1.sslip.io'}})};
      return {stdout:''};
    },checkHealth:async()=>{steps.push('health');},
  });
  try {
    const run=executor.run('apply',firm,firm.id,'nyayasetu/type3/'+firm.id,undefined,async()=>{},'0123456789abcde');
    if(outcome==='healthy'){
      await expect(run).resolves.toMatchObject({outputs:{instance_name:'ns-demolaw'}});
      expect(steps.at(-1)).toBe('health');
    }else{
      await expect(run).rejects.toThrow(outcome==='labels'?'instance_labels_denied':'firewall_reconciliation_required');
      if(outcome==='conflict') expect(steps).not.toContain('apply');
      const entry=JSON.parse(logs.mock.calls.at(-1)[0]);
      expect(entry).toMatchObject({ownership:'customer',job_id:'0123456789abcde',operation:'apply',
        phase:outcome==='labels'?'vm_starting':'resource_check'});
      expect(JSON.stringify(entry)).not.toMatch(/synthetic-secret|token-private|unsafe/);
    }
    expect(readSource).toHaveBeenCalledTimes(1);
  } finally {logs.mockRestore();await rm(root,{recursive:true,force:true});}
});
