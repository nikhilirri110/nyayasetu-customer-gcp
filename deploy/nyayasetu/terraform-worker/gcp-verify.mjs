// (worker) Proof that a customer-owned GCP project can host a Type 3 firm.
//
// Everything here runs with a short-lived impersonated token for the customer's
// deployment service account. Nothing is created, nothing is written, and no
// token or credential appears in the result: only named checks and identifiers.
import { applicationDefaultToken, impersonatedToken, isServiceAccountEmail } from './gcp-auth.mjs';
import { PERMISSION_GROUPS } from './gcp-permissions.mjs';

const CRM = 'https://cloudresourcemanager.googleapis.com/v1';
const IAM = 'https://iam.googleapis.com/v1';
const SERVICE_USAGE = 'https://serviceusage.googleapis.com/v1';

/** APIs the Terraform module and the VM need before a deployment can start. */
export const REQUIRED_APIS = [
  'compute.googleapis.com',
  'secretmanager.googleapis.com',
  'iam.googleapis.com',
  'iamcredentials.googleapis.com',
  'serviceusage.googleapis.com',
  'cloudresourcemanager.googleapis.com',
];

/**
 * Enabled by the deployment itself, so it is worth having but not a reason to
 * refuse: `google_project_service.aiplatform` turns Vertex AI on during apply,
 * and the module grants the firm VM roles/aiplatform.user.
 */
export const RECOMMENDED_APIS = ['aiplatform.googleapis.com'];

/** Project-level baseline used by the customer setup script. */
export const REQUIRED_PERMISSIONS = PERMISSION_GROUPS.flatMap(group => group.permissions);

const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const REGION = /^[a-z]{2,}(?:-[a-z]+)+[0-9]$/;
const ZONE = /^[a-z]{2,}(?:-[a-z]+)+[0-9]-[a-z]$/;
const PLACEMENT = /authorised region ([a-z0-9-]+), zone ([a-z0-9-]+)/i;

const check = (id, label, ok, detail) => ({ id, label, ok, detail: String(detail).slice(0, 900) });

export function createProjectAccessVerifier({
  defaultTokenProvider = applicationDefaultToken,
  impersonate = impersonatedToken,
  fetchImpl = fetch,
  timeoutMs = 15_000,
} = {}) {
  async function get(token, url, init = {}) {
    return fetchImpl(url, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  return {
    async verify({ projectId, serviceAccountEmail, region, zone, runtimeServiceAccountEmail, firmSlug }) {
      if (!PROJECT_ID.test(String(projectId || ''))) throw new Error('invalid_customer_project_id');
      if (!isServiceAccountEmail(serviceAccountEmail)) throw new Error('invalid_service_account_email');
      if (!REGION.test(String(region || ''))) throw new Error('invalid_customer_region');
      if (!ZONE.test(String(zone || '')) || !String(zone).startsWith(`${region}-`)) throw new Error('invalid_customer_zone');

      const checks = [];
      const missingPermissions = [];
      const disabledApis = [];
      const apiStates = new Map();
      const permissionStates = new Map();
      const customerManaged = !!runtimeServiceAccountEmail;
      const groups = customerManaged ? PERMISSION_GROUPS.filter(g => g.id !== 'iam').map(g => ({
        ...g,
        permissions: g.id === 'services' ? g.permissions.filter(p => p !== 'serviceusage.services.enable')
          : g.id === 'secrets' ? ['secretmanager.secrets.get', 'secretmanager.versions.get', 'secretmanager.versions.add']
          : g.id === 'accounts' ? ['iam.serviceAccounts.get', 'iam.serviceAccounts.actAs'] : g.permissions,
      })) : PERMISSION_GROUPS;
      const requiredApis = customerManaged ? [...REQUIRED_APIS, ...RECOMMENDED_APIS] : REQUIRED_APIS;

      let token;
      try {
        const base = await defaultTokenProvider();
        token = await impersonate(serviceAccountEmail, { tokenProvider: async () => base, fetchImpl });
        checks.push(check('impersonation', 'Service account impersonation', true,
          `The worker can act as ${serviceAccountEmail}.`));
      } catch (error) {
        const code = typeof error?.message === 'string' ? error.message : '';
        const detail = code === 'impersonation_denied'
          ? `Grant the Nyaya Setu worker the Service Account Token Creator role on ${serviceAccountEmail}.`
          : code === 'application_default_credentials_unavailable'
            ? 'The worker has no Google credentials of its own. Attach its service account to the host.'
            : 'Google did not hand out a token for this service account. Check the grant and try again.';
        checks.push(check('impersonation', 'Service account impersonation', false, detail));
        return finish(checks, missingPermissions, disabledApis, apiStates, permissionStates, groups, customerManaged);
      }

      // The project exists, is ACTIVE, and this identity can see it.
      let projectState = '';
      try {
        const response = await get(token, `${CRM}/projects/${encodeURIComponent(projectId)}`);
        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          projectState = String(data.lifecycleState || '');
          checks.push(check('project', 'Customer project', projectState === 'ACTIVE',
            projectState === 'ACTIVE' ? `Project ${projectId} is active.` : `Project ${projectId} is ${projectState || 'not active'}.`));
        } else {
          checks.push(check('project', 'Customer project', false, response.status === 404
            ? `Project ${projectId} was not found, or the service account cannot see it.`
            : `Google answered ${response.status} when asked about ${projectId}.`));
        }
      } catch {
        checks.push(check('project', 'Customer project', false, 'Google did not answer when asked about the project.'));
      }

      // The designated account exists in that project and is not disabled.
      let placementChecked = false;
      try {
        const response = await get(token, `${IAM}/projects/${encodeURIComponent(projectId)}/serviceAccounts/${encodeURIComponent(serviceAccountEmail)}`);
        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          const disabled = data.disabled === true;
          checks.push(check('service_account', 'Deployment service account', !disabled,
            disabled ? 'The service account is disabled. Enable it in the customer project.' : 'The service account exists and is enabled.'));
          placementChecked = true;
          // The customer authorised one region and zone, and their IAM only
          // covers that zone. A deployment elsewhere would fail halfway through,
          // so it is caught here instead.
          const authorised = PLACEMENT.exec(String(data.description || ''));
          if (!authorised) {
            checks.push(check('placement', 'Deployment region and zone', false,
              'The service account does not record an authorised region and zone. Re-run the customer setup script for this project.'));
          } else if (authorised[1] !== region || authorised[2] !== zone) {
            checks.push(check('placement', 'Deployment region and zone', false,
              `The project authorised ${authorised[1]} in ${authorised[2]}. Choose that region and zone, or re-run the setup script to authorise another.`));
          } else {
            checks.push(check('placement', 'Deployment region and zone', true,
              `${zone} in ${region} is the zone the project authorised.`));
          }
        } else {
          checks.push(check('service_account', 'Deployment service account', false, response.status === 404
            ? `No service account ${serviceAccountEmail} in ${projectId}. Create it, then check again.`
            : `Google answered ${response.status} when asked about the service account.`));
        }
      } catch {
        checks.push(check('service_account', 'Deployment service account', false, 'Google did not answer when asked about the service account.'));
      }
      if (!placementChecked) {
        checks.push(check('placement', 'Deployment region and zone', false,
          'The placement could not be checked because the service account could not be read.'));
      }

      if (customerManaged) {
        try {
          const response = await get(token, `${IAM}/projects/${encodeURIComponent(projectId)}/serviceAccounts/${encodeURIComponent(runtimeServiceAccountEmail)}`);
          const account = response.ok ? await response.json() : null;
          const active = !!account && account.disabled !== true;
          checks.push(check('runtime_account', 'Client-managed VM account', active,
            active ? 'The client-managed VM service account is enabled.' : 'The VM account is missing, disabled or inaccessible.'));
        } catch {
          checks.push(check('runtime_account', 'Client-managed VM account', false, 'Google could not verify the VM account.'));
        }
      }

      // In customer-managed mode, test secret and actAs permissions on the actual
      // client-owned resources. No policy writes or runtime impersonation are needed.
      try {
        const scoped = customerManaged ? ['secrets', 'accounts'] : [];
        const projectPermissions = groups.filter(g => !scoped.includes(g.id)).flatMap(g => g.permissions);
        const test = async (url, permissions) => {
          const response = await get(token, url, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ permissions }),
          });
          if (!response.ok) throw new Error(`permissions_${response.status}`);
          const data = await response.json();
          if (data.permissions !== undefined && !Array.isArray(data.permissions)) throw new Error('invalid_permissions_response');
          const held = new Set(data.permissions || []);
          for (const permission of permissions) permissionStates.set(permission, held.has(permission) ? 'granted' : 'not_confirmed');
        };
        await test(`${CRM}/projects/${encodeURIComponent(projectId)}:testIamPermissions`, projectPermissions);
        if (customerManaged) {
          await Promise.all([
            test(`${IAM}/projects/${encodeURIComponent(projectId)}/serviceAccounts/${encodeURIComponent(runtimeServiceAccountEmail)}:testIamPermissions`,
              groups.find(g => g.id === 'accounts').permissions),
            test(`https://secretmanager.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/secrets/${encodeURIComponent(firmSlug + '-base-env')}:testIamPermissions`,
              groups.find(g => g.id === 'secrets').permissions),
          ]);
        }
        const requiredPermissions = groups.flatMap(g => g.permissions);
        missingPermissions.push(...requiredPermissions.filter(p => permissionStates.get(p) !== 'granted'));
        checks.push(check('permissions', 'Deployment permissions', missingPermissions.length === 0,
          missingPermissions.length === 0 ? 'The deployment account passes the permission checks.'
            : `Permissions not confirmed: ${missingPermissions.slice(0, 6).join(', ')}${missingPermissions.length > 6 ? ' and more' : ''}.`));
      } catch {
        checks.push(check('permissions', 'Deployment permissions', false,
          'Google could not complete the permission checks. Confirm access to the project, runtime account and client secret.'));
      }


      // Enabled APIs. Listing needs serviceusage.services.list, which the setup grants.
      try {
        const enabled = new Set();
        let pageToken = '';
        for (let page = 0; page < 5; page += 1) {
          const query = new URLSearchParams({ filter: 'state:ENABLED', pageSize: '200' });
          if (pageToken) query.set('pageToken', pageToken);
          const response = await get(token, `${SERVICE_USAGE}/projects/${encodeURIComponent(projectId)}/services?${query}`);
          if (!response.ok) throw new Error(`services_${response.status}`);
          const data = await response.json().catch(() => ({}));
          for (const service of data.services || []) {
            const name = service?.config?.name || service?.name?.split('/').pop();
            if (service?.state === 'ENABLED' && name) enabled.add(name);
          }
          pageToken = String(data.nextPageToken || '');
          if (!pageToken) break;
        }
        if (pageToken) throw new Error('incomplete_service_list');
        for (const api of [...REQUIRED_APIS, ...RECOMMENDED_APIS]) {
          apiStates.set(api, enabled.has(api) ? 'enabled' : 'disabled');
        }
        disabledApis.push(...requiredApis.filter((api) => !enabled.has(api)));
        const recommendedOff = RECOMMENDED_APIS.filter((api) => !requiredApis.includes(api) && !enabled.has(api));
        checks.push(check('apis', 'Required Google Cloud APIs', disabledApis.length === 0,
          disabledApis.length === 0
            ? `The required APIs are on.${recommendedOff.length ? ` Optional and off: ${recommendedOff.join(', ')}.` : ''}`
            : `Turn on ${disabledApis.join(', ')} in the customer project.`));
      } catch {
        checks.push(check('apis', 'Required Google Cloud APIs', false,
          'The enabled API list could not be read. The service account needs serviceusage.services.list.'));
      }

      return finish(checks, missingPermissions, disabledApis, apiStates, permissionStates, groups, customerManaged);
    },

    /** A cheap liveness test before Terraform runs, used on every customer deployment. */
    async assertUsable({ projectId, serviceAccountEmail }) {
      if (!PROJECT_ID.test(String(projectId || ''))) throw new Error('invalid_customer_project_id');
      if (!isServiceAccountEmail(serviceAccountEmail)) throw new Error('invalid_service_account_email');
      const base = await defaultTokenProvider();
      const token = await impersonate(serviceAccountEmail, { tokenProvider: async () => base, fetchImpl });
      let response;
      try {
        response = await get(token, `${CRM}/projects/${encodeURIComponent(projectId)}`);
      } catch {
        throw new Error('customer_project_inaccessible');
      }
      if (response.status === 401 || response.status === 403) throw new Error('customer_project_inaccessible');
      if (response.status === 404) throw new Error('customer_project_not_found');
      if (!response.ok) throw new Error(`customer_project_http_${response.status}`);
      return true;
    },
  };
}

function finish(checks, missingPermissions, disabledApis, apiStates = new Map(), permissionStates = new Map(), groups = PERMISSION_GROUPS, customerManaged = false) {
  const ok = checks.every((c) => c.ok) && missingPermissions.length === 0 && disabledApis.length === 0;
  return {
    ok,
    mode: customerManaged ? 'customer_managed' : 'terraform_managed',
    checks,
    missing_permissions: missingPermissions.slice(0, 60),
    disabled_apis: disabledApis.slice(0, 30),
    api_status: [...REQUIRED_APIS, ...RECOMMENDED_APIS].map((api) => ({
      api,
      required: REQUIRED_APIS.includes(api) || (customerManaged && RECOMMENDED_APIS.includes(api)),
      status: apiStates.get(api) || 'unknown',
    })),
    permission_status: groups.map(({ id, label, permissions }) => ({
      id, label,
      permissions: permissions.map(permission => ({
        permission, status: permissionStates.get(permission) || 'unknown',
      })),
    })),
  };
}
