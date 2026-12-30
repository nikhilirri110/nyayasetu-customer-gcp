import { applicationDefaultToken } from './gcp-auth.mjs';
import { setTimeout as delay } from 'node:timers/promises';

export function managedIdentity(config, account, firm) {
  const { managedPool: pool, managedAccount: email } = config;
  if (!/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]{4,32}$/.test(pool)
      || !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(email)
      || !/^\d{12}$/.test(account) || !/^[a-z0-9]{15}$/.test(firm))
    throw new Error('invalid_managed_identity');
  const id = 'ns-' + firm;
  const name = pool + '/providers/' + id;
  const role = 'arn:aws:sts::' + account + ':assumed-role/' + id + '-vm/';
  return {
    id, name,
    provider: {
      aws: { accountId: account },
      attributeMapping: { 'google.subject': 'assertion.arn', 'attribute.runtime': "'nyayasetu'" },
      attributeCondition: "assertion.arn.startsWith('" + role + "')",
    },
    credentials: {
      type: 'external_account',
      audience: '//iam.googleapis.com/' + name,
      subject_token_type: 'urn:ietf:params:aws:token-type:aws4_request',
      token_url: 'https://sts.googleapis.com/v1/token',
      service_account_impersonation_url: 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + email + ':generateAccessToken',
      credential_source: {
        environment_id: 'aws1',
        region_url: 'http://169.254.169.254/latest/meta-data/placement/availability-zone',
        url: 'http://169.254.169.254/latest/meta-data/iam/security-credentials',
        regional_cred_verification_url: 'https://sts.{region}.amazonaws.com?Action=GetCallerIdentity&Version=2011-06-15',
        imdsv2_session_token_url: 'http://169.254.169.254/latest/api/token',
      },
    },
  };
}

async function iam(path, method, signal, body) {
  const token = await applicationDefaultToken();
  const response = await fetch('https://iam.googleapis.com/v1/' + path, {
    method, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)].filter(Boolean)),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (response.status === 404 && method === 'GET') return null;
  if (!response.ok) throw new Error('managed_identity_unavailable');
  return response.json();
}

export async function checkPool(config, signal) {
  managedIdentity(config, '000000000000', '000000000000000');
  const pool = await iam(config.managedPool, 'GET', signal);
  if (pool?.state !== 'ACTIVE' || pool.disabled) throw new Error('managed_pool_unavailable');
}

// Provision only after a signed job has proved control of the target account.
// Never modify or remove a mismatched provider, including on retry.
export async function reconcileIdentity(identity, remove, signal, request = iam) {
  const { name, provider, id } = identity;
  for (let attempt = 0; attempt < 20; attempt++) {
    const current = await request(name, 'GET', signal);
    if (current && (current.aws?.accountId !== provider.aws.accountId ||
        current.attributeCondition !== provider.attributeCondition ||
        Object.entries(provider.attributeMapping).some(([k,v]) => current.attributeMapping?.[k] !== v)))
      throw new Error('managed_identity_mismatch');
    if (remove) {
      if (!current || current.state === 'DELETED') return;
      if (!attempt) await request(name, 'DELETE', signal);
    } else {
      if (current?.state === 'ACTIVE' && !current.disabled) return;
      if (current?.disabled || current?.state === 'DELETED') throw new Error('managed_identity_disabled');
      if (!current && !attempt)
        await request(name.slice(0, -id.length - 1) + '?workloadIdentityPoolProviderId=' + id, 'POST', signal, provider);
    }
    await delay(1500, undefined, { signal });
  }
  throw new Error('managed_identity_timeout');
}

// Only pass model settings to customer-owned hosts. Operator keys must stay in GCP.
export function modelEnvironment(data) {
  const values = new Map();
  for (const line of data.toString('utf8').split(/\r?\n/)) {
    const match = /^(LLM_PROVIDER|GCP_PROJECT|GEMINI_PROJECT|GEMINI_LOCATION|GEMINI_PRICE_IN|GEMINI_PRICE_OUT|VOICE_GCP_LOCATION|VOICE_LIVE_MODEL|TRANSCRIBE_PROVIDER|MODEL_(?:PLANNER|DRAFTING|COUNCIL|COUNCIL_ALT|REVIEW|CHAT|FAST|READER)|ALLOWED_MODELS)=([a-zA-Z0-9_.,:-]+)$/.exec(line.trim());
    if (match) values.set(match[1], match[2]);
  }
  if (values.get('LLM_PROVIDER') !== 'gemini' || !values.get('GEMINI_PROJECT') ||
      !values.get('MODEL_CHAT') || !values.get('GEMINI_LOCATION')) throw new Error('managed_model_config_missing');
  values.set('GCP_PROJECT', values.get('GEMINI_PROJECT'));
  return Buffer.from([...values].map(([key,value]) => key + '=' + value).join('\n') + '\n');
}
