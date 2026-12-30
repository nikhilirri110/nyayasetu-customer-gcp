import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createProjectAccessVerifier, REQUIRED_APIS, RECOMMENDED_APIS } from '../deploy/nyayasetu/terraform-worker/gcp-verify.mjs';
import { validCustomerTarget, validRuntimeIdentity } from '../deploy/nyayasetu/terraform-worker/config.mjs';
import { deploymentTarget } from '../deploy/nyayasetu/terraform-worker/terraform.mjs';
import { validateDestroyState } from '../deploy/nyayasetu/terraform-worker/lifecycle.mjs';

const projectId = 'customer-project';
const runtimeServiceAccountEmail = `ns-runtime@${projectId}.iam.gserviceaccount.com`;
const target = {
  projectId, serviceAccountEmail: `ns-deployer@${projectId}.iam.gserviceaccount.com`,
  runtimeServiceAccountEmail, firmSlug: 'acmefirm', region: 'asia-south1', zone: 'asia-south1-a',
};

function mockVerifier({ denied = '', vertexEnabled = true } = {}) {
  const requests = [];
  const verifier = createProjectAccessVerifier({
    defaultTokenProvider: async () => 'base', impersonate: async () => 'deployer-token',
    fetchImpl: async (url, init) => {
      const address = String(url);
      requests.push({ address, init });
      const json = data => new Response(JSON.stringify(data));
      if (address.includes(':testIamPermissions')) {
        const { permissions } = JSON.parse(init.body);
        return json({ permissions: permissions.filter(p => p !== denied) });
      }
      if (address.includes('serviceusage.googleapis.com')) {
        const apis = vertexEnabled ? [...REQUIRED_APIS, ...RECOMMENDED_APIS] : REQUIRED_APIS;
        return json({ services: apis.map(name => ({ state: 'ENABLED', config: { name } })) });
      }
      if (address.includes('iam.googleapis.com')) return json({
        description: 'Nyaya Setu deployment identity (authorised region asia-south1, zone asia-south1-a)',
      });
      return json({ lifecycleState: 'ACTIVE' });
    },
  });
  return { verifier, requests };
}

describe('client-managed GCP runtime identity', () => {
  it('requires a distinct runtime identity in the customer project', () => {
    expect(validCustomerTarget(target)).toBe(true);
    expect(validRuntimeIdentity(target.serviceAccountEmail, projectId)).toBe(false);
    expect(validCustomerTarget({ ...target, firmSlug: '../other' })).toBe(false);
    expect(validCustomerTarget({ ...target, runtimeServiceAccountEmail: 'ns-runtime@other-project.iam.gserviceaccount.com' })).toBe(false);
    expect(deploymentTarget({ deployment_ownership: 'customer', gcp_project_id: projectId,
      customer_service_account_email: target.serviceAccountEmail, customer_runtime_service_account_email: runtimeServiceAccountEmail,
      gcp_region: target.region, gcp_zone: target.zone }).runtimeServiceAccountEmail).toBe(runtimeServiceAccountEmail);
  });

  it('tests resource-scoped permissions without requesting IAM writes', async () => {
    const { verifier, requests } = mockVerifier();
    const report = await verifier.verify(target);
    expect(report.ok).toBe(true);
    expect(report.mode).toBe('customer_managed');
    const tests = requests.filter(r => r.address.includes(':testIamPermissions'));
    expect(tests.some(r => r.address.includes('ns-runtime') && r.init.body.includes('iam.serviceAccounts.actAs'))).toBe(true);
    expect(tests.some(r => r.address.includes('/secrets/acmefirm-base-env') && r.init.body.includes('secretmanager.versions.add'))).toBe(true);
    expect(tests.some(r => r.init.body.includes('setIamPolicy'))).toBe(false);
  });

  it('blocks missing attachment permission and disabled Vertex AI', async () => {
    const { verifier } = mockVerifier({ denied: 'iam.serviceAccounts.actAs', vertexEnabled: false });
    const report = await verifier.verify(target);
    expect(report.ok).toBe(false);
    expect(report.missing_permissions).toContain('iam.serviceAccounts.actAs');
    expect(report.disabled_apis).toContain('aiplatform.googleapis.com');
  });

  it('keeps client-owned resources out of Terraform and rejects legacy state in this mode', () => {
    const template = readFileSync(new URL('../deploy/nyayasetu/terraform/customer-managed.tf.tmpl', import.meta.url), 'utf8');
    expect(template).not.toMatch(/resource\s+"google_(?:service_account|project_iam|secret_manager_secret_iam|secret_manager_secret|project_service)"/);
    expect(template).toContain('var.runtime_service_account_email');
    const state = JSON.stringify({ version: 4, resources: [{
      mode: 'managed', type: 'google_service_account', name: 'firm_vm',
      instances: [{ attributes: { project: projectId, account_id: 'ns-acmefirm-vm' } }],
    }] });
    expect(() => validateDestroyState(state, target, 'acmefirm')).toThrow('state_identity_mismatch');
  });
});
