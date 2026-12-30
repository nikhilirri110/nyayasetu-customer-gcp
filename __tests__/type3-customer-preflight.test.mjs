import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createTerraformExecutor } from '../deploy/nyayasetu/terraform-worker/terraform.mjs';
import { checkResources, checkCustomerEnvironment, checkSource, customerSource, diagnostic, verifyCustomerSource } from '../deploy/nyayasetu/terraform-worker/preflight.mjs';
import { isRetryable } from '../deploy/nyayasetu/terraform-worker/worker-core.mjs';

const projectId = 'noted-will-518014-m0';
const target = {projectId, zone:'asia-south1-a', ownership:'customer'};
const firm = {id:'a12345678901234',sub:'demolaw',deployment_ownership:'customer',
  gcp_project_id:projectId,customer_service_account_email:'ns-deployer@'+projectId+'.iam.gserviceaccount.com'};
const file = p => readFileSync(p,'utf8');
const setup = file('deploy/nyayasetu/customer-gcp/setup-customer-project.sh');
const bootstrap = file('scripts/bootstrap-type3.ps1');

describe('customer project provisioning', () => {
  it('keeps both compute roles aligned with the VM and firewall requirements', () => {
    const customer = setup.split('nsCustomerCompute)')[1].split(';;')[0];
    const managed = bootstrap.split('$computeRolePermissions = @(')[1].split(')')[0];
    for(const perm of ['compute.networks.updatePolicy','compute.instances.setLabels','compute.instances.setTags',
      'compute.instances.setServiceAccount','compute.instances.setMetadata','compute.instances.getGuestAttributes',
      'compute.instances.create','compute.instances.delete','compute.firewalls.create','compute.firewalls.delete',
      'compute.disks.create','compute.disks.delete','compute.subnetworks.useExternalIp']) {
      expect(customer).toContain(perm);
      expect(managed).toContain(perm);
    }
    expect(bootstrap).toContain('global/networks/default');
  });
  it('reports drift, only adds permissions in explicit update mode and returns before new bindings', () => {
    expect(setup).toContain('missing permissions: $GAP');
    expect(setup).toContain('--update-roles) UPDATE_ROLES=1');
    expect(setup).toContain('run iam roles update');
    expect(setup).toContain('--add-permissions=');
    expect(setup).not.toContain('--remove-permissions');
    expect(setup.indexOf('Role review complete')).toBeLessThan(setup.indexOf('run projects add-iam-policy-binding'));
    expect(setup).toContain('Preserving existing $role binding');
  });
  it('reads exactly one customer configuration and zeroes the probe', async () => {
    const data = Buffer.from('never-log-this');
    const manager = {readSource:vi.fn(async()=>data)};
    await checkSource(manager,projectId);
    expect(manager.readSource).toHaveBeenCalledExactlyOnceWith('projects/main-i59jif/secrets/ns-customer-noted-will-518014-m0-base-env/versions/latest');
    expect(data.every(b=>b===0)).toBe(true);
    expect(()=>customerSource('main-i59jif')).toThrow();
  });
  it.each([[404,'customer_source_missing'],[403,'customer_source_denied'],[400,'customer_source_invalid']])('stops before infrastructure on %s',async(status,code)=>{
    const runCommand=vi.fn();
    const manager={readSource:vi.fn(async()=>{throw Error('secret_source_http_'+status);})};
    const executor=createTerraformExecutor({secretManager:manager, runCommand, letsencryptEmail:'ops@example.org'});
    await expect(executor.run('apply',firm,firm.id,'nyayasetu/type3/'+firm.id)).rejects.toThrow(code);
    expect(runCommand).not.toHaveBeenCalled();
    expect(manager.readSource).toHaveBeenCalledTimes(1);
    const report=await verifyCustomerSource({ok:true,checks:[]},manager,{projectId});
    expect(report.ok).toBe(false);
    expect(report.checks[0].detail).toContain(code);
    expect(isRetryable(code)).toBe(false);
  });
  it('uses a customer-owned enabled VM secret unchanged, even without a central source', async () => {
    const target = { projectId, firmSlug: 'demolaw', serviceAccountEmail: 'ns-deployer@' + projectId + '.iam.gserviceaccount.com',
      runtimeServiceAccountEmail: 'ns-runtime@' + projectId + '.iam.gserviceaccount.com' };
    const hasEnabledVersion = vi.fn(async () => true);
    const manager = { withTokenProvider: vi.fn(() => ({ hasEnabledVersion })), readSource: vi.fn() };
    expect(await checkCustomerEnvironment(manager, target)).toBe('target');
    const report = await verifyCustomerSource({ ok: true, checks: [] }, manager, target);
    expect(report.ok).toBe(true);
    expect(report.checks[0].detail).toContain('used unchanged');
    expect(hasEnabledVersion).toHaveBeenCalledWith(projectId, 'demolaw-base-env');
    expect(manager.readSource).not.toHaveBeenCalled();
    hasEnabledVersion.mockResolvedValue(false);
    manager.readSource.mockResolvedValue(Buffer.from('API_KEY=sample'));
    expect(await checkCustomerEnvironment(manager, target)).toBe('source');
    expect(manager.readSource).toHaveBeenCalledWith(customerSource(projectId));
    hasEnabledVersion.mockRejectedValue(new Error('secret_version_http_403'));
    manager.readSource.mockClear();
    await expect(checkCustomerEnvironment(manager, target)).rejects.toThrow('customer_target_secret_unavailable');
    expect(manager.readSource).not.toHaveBeenCalled();
  });
  it('uses only fixed codes for Terraform stdout and stderr',()=>{
    const info=diagnostic({stdout:'Password=never-log compute.instances.setLabels',stderr:'Error 403 secret=abcdef'});
    expect(info.reason).toBe('instance_labels_denied');
    expect(info.stderr).toBe('terraform_permission_denied');
    expect(JSON.stringify(info)).not.toMatch(/never-log|abcdef/);
    expect(diagnostic({stderr:'Required compute.networks.updatePolicy'}).reason).toBe('network_policy_denied');
    expect(diagnostic({stderr:'Firewall Error 409 alreadyExists'}).reason).toBe('firewall_reconciliation_required');
    expect(isRetryable(info.reason)).toBe(false);
  });
});
const snapshot = JSON.stringify({version:4,resources:[{mode:'managed',type:'google_compute_firewall',name:'firm_web',
  instances:[{attributes:{name:'demolaw-web',project:projectId,firewall_id:'456'}}]}]});
const probe = (state,resources) => checkResources(state,target,firm,undefined,{
  tokenProvider:async()=>'test',
  fetchImpl:async(url,options)=>{
    expect(options.method || 'GET').toBe('GET');
    const item=resources[new URL(url).pathname.split('/').at(-1)];
    return item ? Response.json(item) : new Response(null,{status:404});
  },
});
it('accepts the matching rule from an interrupted apply',async()=>{
  await probe(snapshot,{'demolaw-web':{name:'demolaw-web',id:'456'}});
});
it.each(['','different'])('blocks an unmanaged or replaced firewall (%s)',async raw=>{
  await expect(probe(raw?snapshot:'',{'demolaw-web':{name:'demolaw-web',id:'777'}})).rejects.toThrow('firewall_reconciliation_required');
});
it('distinguishes a competing firm ID from an untracked VM', async()=>{
  await expect(probe('',{'ns-demolaw':{name:'ns-demolaw',labels:{ns_firm_id:'other'}}})).rejects.toThrow('vm_owned_elsewhere');
  await expect(probe('',{'ns-demolaw':{name:'ns-demolaw'}})).rejects.toThrow('vm_reconciliation_required');
});
