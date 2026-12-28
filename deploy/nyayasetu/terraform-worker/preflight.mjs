import { TYPE3_PROJECT_ID } from './config.mjs';
import { applicationDefaultToken, impersonatingTokenProvider } from './gcp-auth.mjs';
import { validateDestroyState } from './lifecycle.mjs';

export function customerSource(projectId) {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) || projectId === TYPE3_PROJECT_ID)
    throw new Error('invalid_customer_project_id');
  return 'projects/' + TYPE3_PROJECT_ID + '/secrets/ns-customer-' + projectId + '-base-env/versions/latest';
}

export async function checkSource(manager, projectId) {
  const source = customerSource(projectId);
  try {
    const data = await manager.readSource(source);
    try {
      if (!Buffer.isBuffer(data) || !data.length) throw new Error('secret_source_invalid_size');
    } finally { data?.fill?.(0); }
  } catch (error) {
    switch (error.message) {
      case 'secret_source_http_404': throw new Error('customer_source_missing');
      case 'secret_source_http_403':
      case 'secret_source_http_401': throw new Error('customer_source_denied');
      case 'secret_source_http_400':
      case 'secret_source_invalid_size': throw new Error('customer_source_invalid');
      default: throw new Error('customer_source_unavailable');
    }
  }
}

// A client-managed target may already contain its own configuration. Check
// version metadata with the customer deployer, not the environment payload.
export async function checkCustomerEnvironment(manager, target) {
  if (target.runtimeServiceAccountEmail) {
    if (!/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(target.firmSlug || '') ||
        target.serviceAccountEmail !== 'ns-deployer@' + target.projectId + '.iam.gserviceaccount.com')
      throw new Error('invalid_customer_target');
    try {
      const customer = manager.withTokenProvider(impersonatingTokenProvider(target.serviceAccountEmail));
      if (await customer.hasEnabledVersion(target.projectId, target.firmSlug + '-base-env')) return 'target';
    } catch { throw new Error('customer_target_secret_unavailable'); }
  }
  await checkSource(manager, target.projectId);
  return 'source';
}

export async function verifyCustomerSource(report, manager, target) {
  if (!report.ok) return report;
  try {
    const source = await checkCustomerEnvironment(manager, target);
    report.checks.push({ id: 'source', label: 'Customer configuration', ok: true, detail: source === 'target'
      ? 'The customer VM secret has an enabled version. It will be used unchanged; the uploaded source is not copied.'
      : 'Worker can read the customer source configuration. It will be copied if the VM secret has no enabled version.' });
  } catch (error) {
    report.ok = false;
    report.checks.push({ id: 'source', label: 'Customer configuration', ok: false,
      detail: error.message === 'customer_target_secret_unavailable'
        ? 'Cannot check the VM secret version. Confirm the customer deployer has Secret Manager version get permission.'
        : error.message + ': check ' + customerSource(target.projectId) + ' and the central worker access grant.' });
  }
  return report;
}

// Only classify fixed patterns. Never serialize process output, provider arguments or stack traces.
export const codes = new Set(['customer_source_missing','customer_source_denied','customer_source_invalid',
  'customer_source_unavailable','customer_target_secret_unavailable','network_policy_denied','instance_labels_denied','terraform_permission_denied',
  'firewall_reconciliation_required','vm_reconciliation_required','vm_owned_elsewhere',
  'resource_lookup_failed','resource_conflict','state_identity_mismatch','terraform_operation_failed']);

export function diagnostic(error) {
  const classify = value => {
    if (typeof value !== 'string') return undefined;
    if (/compute\.instances\.setLabels/i.test(value)) return 'instance_labels_denied';
    if (/compute\.networks\.updatePolicy/i.test(value)) return 'network_policy_denied';
    if (/alreadyExists|already exists|error 409/i.test(value))
      return /firewall/i.test(value) ? 'firewall_reconciliation_required' : 'resource_conflict';
    if (/error 403|permission denied|forbidden/i.test(value)) return 'terraform_permission_denied';
  };
  const stdout = classify(error.stdout), stderr = classify(error.stderr);
  const signals = [stderr, stdout].filter(Boolean);
  return { stdout, stderr, reason: signals.find(v => !['terraform_permission_denied','resource_conflict'].includes(v))
    || signals[0] || (codes.has(error.message) ? error.message : 'terraform_operation_failed') };
}

export async function checkResources(raw, target, firm, signal, {
  fetchImpl = fetch, tokenProvider = target.ownership === 'customer'
    ? impersonatingTokenProvider(target.serviceAccountEmail) : applicationDefaultToken,
} = {}) {
  validateDestroyState(raw, target, firm.sub);
  const resources = raw?.trim() ? JSON.parse(raw).resources : [];
  const root = 'https://compute.googleapis.com/compute/v1/projects/' + target.projectId;
  const slug = firm.sub;
  const token = await tokenProvider();
  for (const [type, name, path] of [
    ['google_compute_instance','firm','/zones/' + target.zone + '/instances/ns-' + slug],
    ['google_compute_firewall','firm_web','/global/firewalls/' + slug + '-web'],
    ['google_compute_firewall','firm_ssh_iap','/global/firewalls/' + slug + '-ssh-iap'],
  ]) {
    const timeout = AbortSignal.timeout(10000);
    const response = await fetchImpl(root + path + '?fields=id,name' + (name === 'firm' ? ',labels' : ''), {
      headers: { authorization: 'Bearer ' + token }, redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error('resource_lookup_failed');
    const live = await response.json();
    const tracked = resources.find(r => r.mode === 'managed' && !r.module && r.type === type && r.name === name)
      ?.instances.find(i => !i.deposed && i.attributes.name === live.name)?.attributes;
    if (name === 'firm' && live.labels?.ns_firm_id && live.labels.ns_firm_id !== firm.id)
      throw new Error('vm_owned_elsewhere');
    const numeric = name === 'firm' ? tracked?.instance_id : tracked?.firewall_id;
    if (!tracked || (numeric && String(numeric) !== String(live.id))) {
      throw new Error(name === 'firm' ? 'vm_reconciliation_required' : 'firewall_reconciliation_required');
    }
  }
}
