/// <reference path="../pb_data/types.d.ts" />
// Browser tasks: work Lisa does on the web in her own browser (look up a case
// on a court portal, fill a form, compare sites), watched live by the lawyer,
// who can take over at any time. Lisa stops for CAPTCHAs, logins and anything
// that submits, pays, files or sends. One record per task: the goal, every
// step she took, what she is waiting for, and the result. Written by the app
// and the engine only; a lawyer reads their own and their matters' tasks
// (engine/src/browse.ts).
migrate((app) => {
  // Idempotent: a live site may get the collection ahead of its next PocketBase restart.
  try { app.findCollectionByNameOrId('browser_tasks'); return; } catch (_) {}
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');
  // Your own tasks, and every task on a matter whose team you are on (a matter's browser is the team's).
  const OWN = '@request.auth.id != "" && (user = @request.auth.id || (matter != "" && matter.firm = @request.auth.firm && matter.team.id ?= @request.auth.id))';
  app.save(new Collection({
    type: 'base', name: 'browser_tasks', listRule: OWN, viewRule: OWN, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: false },
      { name: 'goal', type: 'text', max: 4000, required: true },
      { name: 'start_url', type: 'text', max: 2000 },
      { name: 'status', type: 'select', maxSelect: 1, values: ['queued', 'running', 'waiting', 'done', 'failed', 'stopped'], required: true },
      { name: 'steps', type: 'json', maxSize: 400000 },
      { name: 'ask', type: 'json', maxSize: 8000 },
      { name: 'result', type: 'text', max: 40000 },
      { name: 'error', type: 'text', max: 1000 },
      { name: 'url', type: 'text', max: 2000 },
      { name: 'cost_usd', type: 'number' },
      { name: 'source', type: 'select', maxSelect: 1, values: ['app', 'voice'] },
      { name: 'finished_at', type: 'date' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE INDEX idx_browser_tasks_user ON browser_tasks (user, created)', 'CREATE INDEX idx_browser_tasks_status ON browser_tasks (status)'],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId('browser_tasks')); } catch (_) {}
});
