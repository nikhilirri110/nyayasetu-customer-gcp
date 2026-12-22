import { applicationDefaultToken, impersonatingTokenProvider } from './gcp-auth.mjs';
import { type3StatePrefix } from './config.mjs';

const stages = new Set(['docker','checkout','proxy','build','image_app','image_engine','image_voice',
  'image_pocketbase','image_provisioner','provision','admin','voice_check','finished','failed']);

function targetToken(target) {
  return target.ownership === 'customer' ? impersonatingTokenProvider(target.serviceAccountEmail) : applicationDefaultToken;
}

async function request(url, token, signal, method = 'GET') {
  const timeout = AbortSignal.timeout(8000);
  return fetch(url, { method, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { authorization: 'Bearer ' + await token() } });
}

// Guest attributes are untrusted hints. Only independent HTTPS checks decide readiness.
export function stageReader(target, slug, signal, report, token = targetToken(target)) {
  const url = 'https://compute.googleapis.com/compute/v1/projects/' + target.projectId +
    '/zones/' + target.zone + '/instances/ns-' + slug + '/getGuestAttributes?queryPath=nyayasetu/stage';
  let last;
  return async () => {
    try {
      const response = await request(url, token, signal);
      if (!response.ok) return;
      const item = (await response.json()).queryValue?.items?.find(i => i.namespace === 'nyayasetu' && i.key === 'stage');
      if (stages.has(item?.value) && last !== item.value && !signal?.aborted) {
        await report('readiness', item.value);
        last = item.value;
      }
    } catch { /* Optional telemetry must not break provisioning. */ }
  };
}

// Refuse a misfiled state before Terraform can act on resources from another firm.
export function validateDestroyState(raw, target, slug) {
  if (!raw?.trim()) return; // Already purged after a previous attempt. Still verify cloud absence.
  const state = JSON.parse(raw);
  if (state?.version !== 4 || !Array.isArray(state.resources)) throw new Error('state_identity_mismatch');
  const sa = 'ns-' + slug.replaceAll('-', '').slice(0,20) + '-vm';
  const secret = slug + '-base-env';
  const resources = {
    'google_compute_instance.firm': a => a.name === 'ns-' + slug && a.zone === target.zone,
    'google_compute_firewall.firm_web': a => a.name === slug + '-web',
    'google_compute_firewall.firm_ssh_iap': a => a.name === slug + '-ssh-iap',
    'google_service_account.firm_vm': a => a.account_id === sa,
    'google_secret_manager_secret.base_env': a => a.secret_id === secret,
    'google_project_iam_member.firm_vm_aiplatform': a => a.role === 'roles/aiplatform.user' &&
      a.member === 'serviceAccount:' + sa + '@' + target.projectId + '.iam.gserviceaccount.com',
    'google_project_service.secretmanager': a => a.service === 'secretmanager.googleapis.com' && a.disable_on_destroy === false,
    'google_project_service.aiplatform': a => a.service === 'aiplatform.googleapis.com' && a.disable_on_destroy === false,
  };
  for (const name of ['base_env_access','worker_base_env_adder','worker_base_env_viewer']) {
    resources['google_secret_manager_secret_iam_member.' + name] = a =>
      a.secret_id === secret || a.secret_id === 'projects/' + target.projectId + '/secrets/' + secret;
  }
  for (const resource of state.resources) {
    if (resource.mode === 'data') continue;
    if (target.runtimeServiceAccountEmail && ![
      'google_compute_instance.firm', 'google_compute_firewall.firm_web', 'google_compute_firewall.firm_ssh_iap',
    ].includes(resource.type + '.' + resource.name)) throw new Error('state_identity_mismatch');
    const matches = resources[resource.type + '.' + resource.name];
    for (const instance of resource.instances) {
      const a = instance.attributes;
      if (!matches || a?.project !== target.projectId || !matches(a)) throw new Error('state_identity_mismatch');
    }
  }
}

// Do not delete by name. A lost state file makes terraform destroy a no-op.
export async function verifyAbsent(target, slug, signal, token = targetToken(target)) {
  const project = target.projectId;
  const compute = 'https://compute.googleapis.com/compute/v1/projects/' + project;
  const zone = compute + '/zones/' + target.zone;
  const sa = 'ns-' + slug.replaceAll('-', '').slice(0,20) + '-vm@' + project + '.iam.gserviceaccount.com';
  const urls = [
    zone + '/instances/ns-' + slug, zone + '/disks/ns-' + slug,
    compute + '/global/firewalls/' + slug + '-web', compute + '/global/firewalls/' + slug + '-ssh-iap',
    ...(!target.runtimeServiceAccountEmail ? [
      'https://secretmanager.googleapis.com/v1/projects/' + project + '/secrets/' + slug + '-base-env',
      'https://iam.googleapis.com/v1/projects/' + project + '/serviceAccounts/' + sa,
    ] : []),
  ];
  for (const url of urls) {
    const response = await request(url, token, signal);
    if (response.status !== 404) throw new Error(response.ok ? 'firm_resources_remain' : 'cleanup_verification_failed');
  }
}

// Only delete specific generations in the verified firm's default workspace.
// Keep the live worker lease until the caller releases it.
export async function purgeState(bucket, firmId, signal, token = applicationDefaultToken) {
  const prefix = type3StatePrefix(firmId) + '/';
  const root = 'https://storage.googleapis.com/storage/v1/b/' + encodeURIComponent(bucket) + '/o';
  const allowed = new Set(['default.tfstate','default.tflock','worker.lock.json'].map(name => prefix + name));
  async function list() {
    const result = [];
    let pageToken = '';
    do {
      const query = new URLSearchParams({ prefix, versions: 'true', fields: 'nextPageToken,items(name,generation,timeDeleted)' });
      if (pageToken) query.set('pageToken', pageToken);
      const res = await request(root + '?' + query, token, signal);
      if (!res.ok) throw new Error('state_cleanup_failed');
      const data = await res.json();
      for (const item of data.items || []) {
        if (!allowed.has(item.name) || !/^\d+$/.test(item.generation)) throw new Error('unexpected_state_object');
        if (!item.timeDeleted && item.name === prefix + 'default.tflock') throw new Error('terraform_lock_present');
        if (!item.timeDeleted && item.name === prefix + 'worker.lock.json') continue;
        result.push(item);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
    return result;
  }
  const objects = await list();
  // Remove history first so retention failures preserve the latest state.
  async function erase({ name, generation }) {
    const url = root + '/' + encodeURIComponent(name) + '?generation=' + generation + '&ifGenerationMatch=' + generation;
    const res = await request(url, token, signal, 'DELETE');
    if (!res.ok && res.status !== 404) throw new Error('state_cleanup_failed');
  }
  for (const group of [objects.filter(o => o.timeDeleted), objects.filter(o => !o.timeDeleted)]) {
    for (let offset = 0; offset < group.length; offset += 8) {
      await Promise.all(group.slice(offset, offset + 8).map(erase));
    }
  }
  if ((await list()).some(o => !o.name.endsWith('/worker.lock.json'))) throw new Error('state_cleanup_failed');
}
