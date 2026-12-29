// Customer-approved Type 3 application releases and per-firm Ansible jobs.
// Server-only records: bearer tokens are stored as SHA-256 hashes only.
function has(app, name) {
  try { app.findCollectionByNameOrId(name); return true; } catch (_) { return false; }
}

migrate((app) => {
  const firms = app.findCollectionByNameOrId('ns_firms');
  if (!has(app, 'ns_update_rollouts')) {
    app.save(new Collection({
      type: 'base',
      name: 'ns_update_rollouts',
      ...lockedCollectionRules(),
      fields: [
        { name: 'release_sha', type: 'text', required: true, min: 40, max: 40 },
        { name: 'release_notes', type: 'text', required: true, min: 20, max: 1000 },
        { name: 'status', type: 'select', required: true, maxSelect: 1,
          values: ['awaiting_approval', 'running', 'succeeded', 'partial', 'failed', 'cancelled'] },
        { name: 'created_by', type: 'text', required: true, max: 254 },
        { name: 'target_count', type: 'number', min: 0, max: 10000 },
        { name: 'approved_count', type: 'number', min: 0, max: 10000 },
        { name: 'finished_at', type: 'date' },
        { name: 'detail', type: 'json', maxSize: 20000 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_ns_update_rollouts_status ON ns_update_rollouts (status, created)',
      ],
    }));
  }

  const rollouts = app.findCollectionByNameOrId('ns_update_rollouts');
  if (!has(app, 'ns_update_targets')) {
    app.save(new Collection({
      type: 'base',
      name: 'ns_update_targets',
      ...lockedCollectionRules(),
      fields: [
        { name: 'rollout', type: 'relation', collectionId: rollouts.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: false, cascadeDelete: false },
        { name: 'firm_id', type: 'text', required: true, max: 15, hidden: true },
        { name: 'firm_sub', type: 'text', required: true, max: 32 },
        { name: 'firm_name', type: 'text', required: true, max: 200 },
        { name: 'recipient', type: 'email', required: true, max: 254 },
        { name: 'release_sha', type: 'text', required: true, min: 40, max: 40 },
        { name: 'token_hash', type: 'text', required: true, min: 64, max: 64, hidden: true },
        { name: 'status', type: 'select', required: true, maxSelect: 1,
          values: ['pending', 'approved', 'declined', 'email_failed', 'running', 'succeeded', 'failed', 'expired', 'blocked'] },
        { name: 'expires', type: 'date', required: true },
        { name: 'approved_at', type: 'date' },
        { name: 'started_at', type: 'date' },
        { name: 'finished_at', type: 'date' },
        { name: 'attempt', type: 'number', min: 0, max: 100 },
        { name: 'lease_owner', type: 'text', max: 200, hidden: true },
        { name: 'lease_expires', type: 'date', hidden: true },
        { name: 'last_error', type: 'text', max: 100, hidden: true },
        { name: 'detail', type: 'json', maxSize: 10000 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_ns_update_target_rollout_firm ON ns_update_targets (rollout, firm)',
        'CREATE INDEX idx_ns_update_target_status_lease ON ns_update_targets (status, lease_expires)',
        'CREATE INDEX idx_ns_update_target_token ON ns_update_targets (token_hash)',
      ],
    }));
  }
}, () => {
  for (const name of ['ns_update_targets', 'ns_update_rollouts']) {
    try {
      const records = app.findRecordsByFilter(name, '', '', 0, 0);
      if (records.length) throw new Error('Refusing Type 3 update rollback: rollout history exists');
    } catch (error) {
      if (String(error).includes('Refusing Type 3 update rollback')) throw error;
    }
  }
  for (const name of ['ns_update_targets', 'ns_update_rollouts']) {
    try { app.delete(app.findCollectionByNameOrId(name)); } catch (_) {}
  }
});

function lockedCollectionRules() {
  return { listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null };
}
