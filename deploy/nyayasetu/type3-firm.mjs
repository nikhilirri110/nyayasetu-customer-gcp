#!/usr/bin/env node
// Create a Type 3 firm and its provisioning job in the console PocketBase.
//
// The worker polls ns_jobs, so it picks the job up on its own within
// TYPE3_POLL_MS seconds. This script only creates records for a firm that does
// not exist yet; it never deletes, never updates another firm, and never
// touches Type 1 or Type 2 deployments.
//
// Run it where the console database is reachable, for example on the console
// server:
//
//   TYPE3_PB_URL=http://127.0.0.1:8090 \
//   TYPE3_PB_ADMIN_EMAIL=... TYPE3_PB_ADMIN_PASSWORD=... \
//   node deploy/nyayasetu/type3-firm.mjs \
//     --sub type3-test --name "Nyaya Setu Type 3 Test" \
//     --admin-name "Test Admin" --admin-email admin@example.com
//
// Options: --machine-type (default e2-standard-4), --disk-gb (default 50,
// minimum 50), --seats (default 5), --budget (monthly AI budget in INR, 0).
//
// Destroy a firm's VM with the same script and its firm id:
//   node deploy/nyayasetu/type3-firm.mjs --destroy <firm id>
// That queues a type3_destroy job and changes nothing else.
//
// Check a firm and its latest jobs:
//   node deploy/nyayasetu/type3-firm.mjs --status <firm id>

const SUB = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const MACHINE = /^e2-(?:standard|highmem|highcpu)-([2-9]|[1-9][0-9])$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROJECT = 'main-i59jif';
const REGION = 'asia-south1';
const ZONE = 'asia-south1-a';

function fail(message) {
  console.error(`type3-firm: ${message}`);
  process.exit(1);
}

function arg(flag, fallback = '') {
  const index = process.argv.indexOf(`--${flag}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (typeof value !== 'string' || value.startsWith('--')) fail(`--${flag} needs a value`);
  return value.trim();
}

const sub = arg('sub').toLowerCase();
const name = arg('name');
const adminName = arg('admin-name');
const adminEmail = arg('admin-email').toLowerCase();
const machineType = arg('machine-type', 'e2-standard-4');
const diskGb = Number(arg('disk-gb', '50'));
const seats = Number(arg('seats', '5'));
const budgetInr = Number(arg('budget', '0'));
const destroyId = arg('destroy').toLowerCase();
const statusId = arg('status').toLowerCase();

if (destroyId && statusId) fail('use either --destroy or --status, not both');

if (destroyId) {
  if (!/^[a-z0-9]{15}$/.test(destroyId)) fail('--destroy needs the 15 character firm id');
} else if (statusId) {
  if (!/^[a-z0-9]{15}$/.test(statusId)) fail('--status needs the 15 character firm id');
} else {
  if (!SUB.test(sub) || sub.includes('--')) fail('--sub must be 3 to 32 lowercase letters, digits or single dashes');
  if (name.length < 2 || name.length > 200) fail('--name must be 2 to 200 characters');
  if (!adminName || adminName.length > 300) fail('--admin-name is required');
  if (!EMAIL.test(adminEmail)) fail('--admin-email must be a valid email address');
  if (!MACHINE.test(machineType)) fail('--machine-type must be a supported e2 machine type, e.g. e2-standard-4');
  if (!Number.isInteger(diskGb) || diskGb < 50 || diskGb > 2000) fail('--disk-gb must be a whole number from 50 to 2000');
  if (!Number.isInteger(seats) || seats < 1 || seats > 500) fail('--seats must be a whole number from 1 to 500');
  if (!Number.isInteger(budgetInr) || budgetInr < 0) fail('--budget must be 0 or more');
}

const base = (process.env.TYPE3_PB_URL || '').replace(/\/+$/, '');
const adminEmailEnv = process.env.TYPE3_PB_ADMIN_EMAIL || '';
const adminPassword = process.env.TYPE3_PB_ADMIN_PASSWORD || '';
if (!base || !adminEmailEnv || !adminPassword) {
  fail('set TYPE3_PB_URL, TYPE3_PB_ADMIN_EMAIL and TYPE3_PB_ADMIN_PASSWORD');
}

async function call(path, { method = 'GET', token = '', body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: token } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    const detail = data?.message || data?.data?.sub?.message || data?.raw || `HTTP ${response.status}`;
    fail(`${method} ${path} failed: ${detail}`);
  }
  return data;
}

const auth = await call('/api/collections/_superusers/auth-with-password', {
  method: 'POST',
  body: { identity: adminEmailEnv, password: adminPassword },
});
const token = auth?.token;
if (typeof token !== 'string' || !token) fail('PocketBase did not return an admin token');

if (statusId) {
  const firm = await call(`/api/collections/ns_firms/records/${statusId}`, { token });
  const filter = encodeURIComponent(`firm = "${statusId}"`);
  const jobs = await call(`/api/collections/ns_jobs/records?perPage=5&sort=-created&filter=${filter}`, { token });
  console.log(`Firm  ${firm.id}  ${firm.sub}`);
  console.log(`Type  ${firm.deployment_type || 'type2'}  deployment status ${firm.deployment_status || firm.status || '(unset)'}`);
  if (!jobs.items?.length) {
    console.log('No jobs recorded for this firm yet.');
    process.exit(0);
  }
  for (const job of jobs.items) {
    const error = job.last_error ? `  error=${job.last_error}` : '';
    console.log(`${job.id}  ${job.kind}  ${job.status}/${job.phase}  attempt=${job.attempt ?? 0}${error}  updated=${job.updated}`);
  }
  process.exit(0);
}

if (destroyId) {
  const target = await call(`/api/collections/ns_firms/records/${destroyId}`, { token });
  if (target?.deployment_type !== 'type3') {
    fail(`firm ${destroyId} is not a Type 3 firm; nothing was changed`);
  }
  const job = await call('/api/collections/ns_jobs/records', {
    method: 'POST',
    token,
    body: {
      firm: destroyId,
      deployment_ownership: target.deployment_ownership || 'nyayasetu',
      kind: 'type3_destroy',
      status: 'queued',
      phase: 'queued',
      firm_id: destroyId,
      firm_slug: target.sub,
      terraform_state_prefix: `nyayasetu/type3/${destroyId}`,
      attempt: 0,
      max_attempts: 3,
      by: adminEmailEnv,
    },
  });
  if (!/^[a-z0-9]{15}$/.test(String(job?.id || ''))) {
    fail(`the destroy job for ${destroyId} did not return an id`);
  }
  console.log(`Destroy queued for ${target.sub} (${destroyId}), job ${job.id}.`);
  console.log('The worker removes the VM, firewall rules, VM service account, and the firm secret.');
  process.exit(0);
}

const filter = encodeURIComponent(`sub = "${sub}"`);
const existing = await call(`/api/collections/ns_firms/records?perPage=1&filter=${filter}`, { token });
if (Number(existing?.totalItems || 0) > 0) {
  fail(`a firm with the address "${sub}" already exists (id ${existing.items[0].id}); nothing was changed`);
}

const firm = await call('/api/collections/ns_firms/records', {
  method: 'POST',
  token,
  body: {
    sub,
    name,
    status: 'provisioning',
    auto_upgrade: false,
    deployment_type: 'type3',
    cloud_provider: 'gcp',
    gcp_project_id: PROJECT,
    gcp_region: REGION,
    gcp_zone: ZONE,
    gcp_machine_type: machineType,
    boot_disk_gb: diskGb,
    admin_name: adminName,
    admin_email: adminEmail,
    deployment_status: 'pending',
    license: {
      seats,
      expires_on: '',
      budget_inr: budgetInr,
      inr_per_usd: 84,
      features: { voice: true, causelists: true },
    },
  },
});

if (!/^[a-z0-9]{15}$/.test(String(firm?.id || ''))) {
  fail(`PocketBase returned an unexpected firm id "${firm?.id}"; the firm record now needs review`);
}

const statePrefix = `nyayasetu/type3/${firm.id}`;
await call(`/api/collections/ns_firms/records/${firm.id}`, {
  method: 'PATCH',
  token,
  body: { terraform_state_prefix: statePrefix },
});

const job = await call('/api/collections/ns_jobs/records', {
  method: 'POST',
  token,
  body: {
    firm: firm.id,
    kind: 'type3_apply',
    status: 'queued',
    phase: 'queued',
    firm_id: firm.id,
    firm_slug: sub,
    terraform_state_prefix: statePrefix,
    attempt: 0,
    max_attempts: 3,
    by: adminEmailEnv,
  },
});

if (!/^[a-z0-9]{15}$/.test(String(job?.id || ''))) {
  fail(`the firm was created (id ${firm.id}) but the job record failed to return an id`);
}

console.log(`Firm:  ${firm.id}  ${sub}`);
console.log(`State: gs://${process.env.TYPE3_TF_STATE_BUCKET || '<state bucket>'}/${statePrefix}`);
console.log(`Job:   ${job.id} (queued)`);
console.log('The worker polls for queued jobs and starts on its own. Watch it with:');
console.log('  docker logs -f ns-console-terraform-worker');
