/// <reference path="../pb_data/types.d.ts" />
// Knowledge graph: one record per matter. Lisa reads every document, extracts
// the people, organisations, events, laws and facts it names (each tied to a
// verified quote), merges them across documents and records how the documents
// connect. The graph is derived data: it can always be rebuilt from the record.
//  - status: idle | queued | building | ready | failed
//  - graph: nodes, edges, communities, insights (the lawyer-facing picture)
//  - cache: per-source extractions keyed by content hash, so a rebuild only
//    reads documents that changed
// Writes: the engine only. The team reads.
migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  const matters = app.findCollectionByNameOrId('matters');
  const users = app.findCollectionByNameOrId('users');
  const TEAM = '@request.auth.id != "" && @request.auth.disabled = false && matter.firm = @request.auth.firm && matter.team.id ?= @request.auth.id';

  app.save(new Collection({
    type: 'base', name: 'matter_graphs', listRule: TEAM, viewRule: TEAM, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'status', type: 'select', maxSelect: 1, values: ['idle', 'queued', 'building', 'ready', 'failed'], required: true },
      { name: 'progress', type: 'number', min: 0, max: 100 },
      { name: 'note', type: 'text', max: 500 },
      { name: 'graph', type: 'json', maxSize: 8000000 },
      { name: 'cache', type: 'json', maxSize: 8000000, hidden: true },
      { name: 'stats', type: 'json', maxSize: 20000 },
      { name: 'requested_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
      { name: 'built_at', type: 'date' },
      { name: 'cost_usd', type: 'number' },
      { name: 'error', type: 'text', max: 2000 },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE UNIQUE INDEX idx_matter_graphs_matter ON matter_graphs (matter)', 'CREATE INDEX idx_matter_graphs_status ON matter_graphs (status)'],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId('matter_graphs')); } catch (_) {}
});
