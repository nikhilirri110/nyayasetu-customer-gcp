// Admin-only. No raw email token or AWS credential is persisted.
migrate((app) => {
  const records = new Collection({
    type: 'base', name: 'ns_aws_approvals',
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'approval', type: 'text', required: true, max: 24 },
      { name: 'token_hash', type: 'text', required: true, max: 64 },
      { name: 'details', type: 'json', required: true, maxSize: 4096 },
      { name: 'expires', type: 'date', required: true },
      { name: 'connected', type: 'bool' },
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_aws_approval ON ns_aws_approvals (approval)',
      'CREATE UNIQUE INDEX idx_aws_token ON ns_aws_approvals (token_hash)',
    ],
  });
  app.save(records);
}, () => { throw new Error('Retain AWS approval records for deployed firms'); });
