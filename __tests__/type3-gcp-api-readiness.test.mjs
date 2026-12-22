import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createProjectAccessVerifier, REQUIRED_APIS, RECOMMENDED_APIS, REQUIRED_PERMISSIONS } from '../deploy/nyayasetu/terraform-worker/gcp-verify.mjs';

const target = {
  projectId: 'customer-project',
  serviceAccountEmail: 'ns-deployer@customer-project.iam.gserviceaccount.com',
  region: 'asia-south1',
  zone: 'asia-south1-a',
};

function verifier({ enabled = [...REQUIRED_APIS, ...RECOMMENDED_APIS], listFails = false, impersonationFails = false, missing = [], permissionCheckFails = false } = {}) {
  return createProjectAccessVerifier({
    defaultTokenProvider: async () => 'base',
    impersonate: async () => {
      if (impersonationFails) throw new Error('impersonation_denied');
      return 'token';
    },
    fetchImpl: async (url) => {
      const address = String(url);
      const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
      if (address.includes('serviceusage.googleapis.com')) {
        return listFails ? json({}, 403) : json({ services: enabled.map(name => ({ state: 'ENABLED', config: { name } })) });
      }
      if (address.includes(':testIamPermissions')) return permissionCheckFails
        ? json({}, 403) : json({ permissions: REQUIRED_PERMISSIONS.filter(p => !missing.includes(p)) });
      if (address.includes('iam.googleapis.com')) return json({ description: 'authorised region asia-south1, zone asia-south1-a' });
      return json({ lifecycleState: 'ACTIVE' });
    },
  });
}

describe('GCP API readiness', () => {
  it('reports each enabled API and permits deployment', async () => {
    const result = await verifier().verify(target);
    expect(result.ok).toBe(true);
    expect(result.api_status).toHaveLength(REQUIRED_APIS.length + RECOMMENDED_APIS.length);
    expect(result.api_status.every(api => api.status === 'enabled')).toBe(true);
    expect(result.permission_status.flatMap(g => g.permissions).every(p => p.status === 'granted')).toBe(true);
  });

  it('blocks missing required APIs and distinguishes Vertex AI', async () => {
    const result = await verifier({ enabled: REQUIRED_APIS.slice(1) }).verify(target);
    expect(result.ok).toBe(false);
    expect(result.disabled_apis).toEqual([REQUIRED_APIS[0]]);
    expect(result.api_status.find(api => api.api === REQUIRED_APIS[0])).toMatchObject({ required: true, status: 'disabled' });
    expect(result.api_status.find(api => api.api === 'aiplatform.googleapis.com')).toMatchObject({ required: false, status: 'disabled' });
  });

  it('reports unknown when the list cannot be read', async () => {
    const result = await verifier({ listFails: true }).verify(target);
    expect(result.ok).toBe(false);
    expect(result.disabled_apis).toEqual([]);
    expect(result.api_status.every(api => api.status === 'unknown')).toBe(true);
  });

  it('reports unknown when impersonation fails', async () => {
    const result = await verifier({ impersonationFails: true }).verify(target);
    expect(result.ok).toBe(false);
    expect(result.api_status.every(api => api.status === 'unknown')).toBe(true);
    expect(result.permission_status.flatMap(g => g.permissions).every(p => p.status === 'unknown')).toBe(true);
  });

  it('blocks unconfirmed project permissions even when APIs are enabled', async () => {
    const result = await verifier({ missing: ['compute.instances.create'] }).verify(target);
    expect(result.ok).toBe(false);
    expect(result.api_status.every(api => api.status === 'enabled')).toBe(true);
    expect(result.missing_permissions).toContain('compute.instances.create');
    expect(result.permission_status.find(g => g.id === 'compute').permissions)
      .toContainEqual({ permission: 'compute.instances.create', status: 'not_confirmed' });
  });

  it('reports unknown when the permission check fails', async () => {
    const result = await verifier({ permissionCheckFails: true }).verify(target);
    expect(result.ok).toBe(false);
    expect(result.missing_permissions).toEqual([]);
    expect(result.permission_status.flatMap(g => g.permissions).every(p => p.status === 'unknown')).toBe(true);
  });

  it('covers the permissions defined in the customer setup script', () => {
    const script = readFileSync(new URL('../deploy/nyayasetu/customer-gcp/setup-customer-project.sh', import.meta.url), 'utf8');
    const definitions = script.split('role_title()')[0];
    const permissions = [...definitions.matchAll(/nsCustomer\w+\)\s*echo '([^']+)'/g)].flatMap(m => m[1].split(','));
    expect(new Set(REQUIRED_PERMISSIONS)).toEqual(new Set(permissions));
  });
});
