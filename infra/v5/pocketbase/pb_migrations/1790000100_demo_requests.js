/// <reference path="../pb_data/types.d.ts" />
// CouncilGPT marketing site — demo requests (brief §29).
//
// Written only by the server route /api/os/demo-request (superuser). Every API
// rule is null, so no client can list, read, create, edit or delete these rows.

migrate((app) => {
  const c = new Collection({
    type: 'base',
    name: 'demo_requests',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: 'email', type: 'email', required: true },
      { name: 'name', type: 'text', required: true, max: 120 },
      { name: 'organization', type: 'text', required: true, max: 160 },
      { name: 'role', type: 'text', max: 120 },
      { name: 'practice', type: 'text', max: 80 },
      { name: 'team_size', type: 'text', max: 40 },
      {
        name: 'region',
        type: 'select',
        maxSelect: 1,
        values: ['United States', 'India', 'Other'],
      },
      { name: 'message', type: 'text', max: 2000 },
      { name: 'source', type: 'text', max: 60 },
      { name: 'user_agent', type: 'text', max: 300 },
      { name: 'status', type: 'select', maxSelect: 1, values: ['new', 'contacted', 'scheduled', 'closed'] },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: [
      'CREATE INDEX idx_demo_requests_email ON demo_requests (email)',
      'CREATE INDEX idx_demo_requests_created ON demo_requests (created)',
    ],
  });
  app.save(c);
}, (app) => {
  app.delete(app.findCollectionByNameOrId('demo_requests'));
});
