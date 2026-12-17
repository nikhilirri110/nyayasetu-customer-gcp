/// <reference path="../pb_data/types.d.ts" />
// Nyaya Setu Type 3: deployment metadata for ns_firms and persistent jobs
// for the separate GCP Terraform worker.
//
// Existing ns_firms records remain Type 2 records. New ns_jobs records are
// server-only and contain no secret values.
// Idempotent and reversible.
const stamps = [
  { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
  { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
];

function has(app, name) {
  try { app.findCollectionByNameOrId(name); return true; } catch (_) { return false; }
}

function addFields(c, defs) {
  let changed = false;
  for (const d of defs) {
    if (c.fields.getByName(d.name)) continue;
    c.fields.add(new Field(d));
    changed = true;
  }
  return changed;
}

function removeFields(app, collection, names) {
  const c = app.findCollectionByNameOrId(collection);
  let changed = false;
  for (const name of names) {
    if (!c.fields.getByName(name)) continue;
    c.fields.removeByName(name);
    changed = true;
  }
  if (changed) app.save(c);
}

migrate((app) => {
  if (!has(app, 'ns_firms')) return;

  const firms = app.findCollectionByNameOrId('ns_firms');
  if (addFields(firms, [
    { name: 'deployment_type', type: 'select', maxSelect: 1, values: ['type2', 'type3'] },
    { name: 'cloud_provider', type: 'select', maxSelect: 1, values: ['none', 'gcp'] },
    { name: 'gcp_project_id', type: 'text', max: 63 },
    { name: 'gcp_region', type: 'text', max: 32 },
    { name: 'gcp_zone', type: 'text', max: 32 },
    { name: 'gcp_machine_type', type: 'text', max: 63 },
    { name: 'boot_disk_gb', type: 'number', min: 50, max: 2000 },
    { name: 'instance_name', type: 'text', max: 63 },
    { name: 'external_ip', type: 'text', max: 45 },
    { name: 'firm_url', type: 'text', max: 500 },
    { name: 'terraform_state_prefix', type: 'text', max: 300, hidden: true },
    { name: 'deployment_status', type: 'select', maxSelect: 1, values: ['not_applicable', 'pending', 'provisioning', 'secrets_ready', 'active', 'failed', 'destroying', 'destroyed'] },
    { name: 'terraform_job_id', type: 'text', max: 15, hidden: true },
    { name: 'startup_status', type: 'text', max: 1000 },
    { name: 'started_at', type: 'date' },
    { name: 'provisioned_at', type: 'date' },
    { name: 'destroyed_at', type: 'date' },
  ])) app.save(firms);

  // Existing records are Type 2 deployments. Set defaults explicitly for
  // databases that permit NULL/empty values on newly-added select fields.
  app.db().newQuery("UPDATE ns_firms SET deployment_type = 'type2' WHERE deployment_type IS NULL OR deployment_type = ''").execute();
  app.db().newQuery("UPDATE ns_firms SET cloud_provider = 'none' WHERE cloud_provider IS NULL OR cloud_provider = ''").execute();
  app.db().newQuery("UPDATE ns_firms SET deployment_status = 'not_applicable' WHERE deployment_status IS NULL OR deployment_status = ''").execute();

  if (!has(app, 'ns_jobs')) {
    app.save(new Collection({
      type: 'base',
      name: 'ns_jobs',
      ...lockedCollectionRules(),
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: false, cascadeDelete: false },
        { name: 'kind', type: 'select', maxSelect: 1, required: true, values: ['type3_apply', 'type3_destroy', 'type3_status'] },
        { name: 'status', type: 'select', maxSelect: 1, required: true, values: ['queued', 'leased', 'running', 'succeeded', 'failed', 'cancelled'] },
        { name: 'phase', type: 'select', maxSelect: 1, required: true, values: ['queued', 'init', 'plan', 'apply', 'secret_upload', 'vm_starting', 'readiness', 'destroy', 'complete'] },
        { name: 'lease_owner', type: 'text', max: 200, hidden: true },
        { name: 'lease_expires', type: 'date' },
        { name: 'heartbeat', type: 'date' },
        { name: 'attempt', type: 'number', min: 0, max: 1000 },
        { name: 'max_attempts', type: 'number', min: 1, max: 1000 },
        { name: 'firm_id', type: 'text', max: 15, required: true, hidden: true },
        { name: 'firm_slug', type: 'text', max: 32, required: true },
        { name: 'terraform_state_prefix', type: 'text', max: 300, required: true, hidden: true },
        { name: 'last_error', type: 'text', max: 4000, hidden: true },
        { name: 'started_at', type: 'date' },
        { name: 'finished_at', type: 'date' },
        { name: 'by', type: 'text', max: 300 },
        { name: 'detail', type: 'json', maxSize: 40000 },
        ...stamps,
      ],
      indexes: [
        'CREATE INDEX idx_ns_jobs_firm_status ON ns_jobs (firm, status)',
        'CREATE INDEX idx_ns_jobs_status_lease ON ns_jobs (status, lease_expires)',
        'CREATE INDEX idx_ns_jobs_prefix ON ns_jobs (terraform_state_prefix)',
      ],
    }));
  }
}, (app) => {
  let jobCount = 0;
  let type3Count = 0;
  if (has(app, 'ns_jobs')) {
    jobCount = app.findRecordsByFilter('ns_jobs', '', '', 0, 0).length;
  }
  if (has(app, 'ns_firms')) {
    type3Count = app.findRecordsByFilter('ns_firms', "deployment_type = 'type3'", '', 0, 0).length;
  }
  if (jobCount > 0 || type3Count > 0) {
    throw new Error('Refusing Type 3 rollback: deployment metadata or job history exists');
  }
  removeFields(app, 'ns_firms', [
    'deployment_type',
    'cloud_provider',
    'gcp_project_id',
    'gcp_region',
    'gcp_zone',
    'gcp_machine_type',
    'boot_disk_gb',
    'instance_name',
    'external_ip',
    'firm_url',
    'terraform_state_prefix',
    'deployment_status',
    'terraform_job_id',
    'startup_status',
    'started_at',
    'provisioned_at',
    'destroyed_at',
  ]);
  app.delete(app.findCollectionByNameOrId('ns_jobs'));
});

function lockedCollectionRules() {
  return { listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null };
}
