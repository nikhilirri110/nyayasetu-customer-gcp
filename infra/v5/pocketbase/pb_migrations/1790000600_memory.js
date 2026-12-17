/// <reference path="../pb_data/types.d.ts" />
// Memory: what Lisa should keep in mind. Two scopes:
//  - matter: preferences and facts for one matter (the team reads them; Lisa
//    learns them from the conversation, the team edits or deletes them).
//  - firm:   firm standards applied to every matter. Curators (partner, admin,
//    knowledge) approve; Lisa may only suggest.
// Writes go through /api/os/memory (role checks + audit) or the engine.
//
// Also: messages.attachments, the sources a lawyer attached to a question.
migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');
  const AUTHED = '@request.auth.id != ""';
  const READ = AUTHED + ' && firm = @request.auth.firm && (scope = "firm" || matter.team.id ?= @request.auth.id)';

  app.save(new Collection({
    type: 'base', name: 'memories', listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'scope', type: 'select', maxSelect: 1, values: ['firm', 'matter'], required: true },
      { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: true },
      { name: 'text', type: 'text', max: 1000, required: true },
      { name: 'kind', type: 'select', maxSelect: 1, values: ['preference', 'standard', 'fact'] },
      { name: 'origin', type: 'select', maxSelect: 1, values: ['manual', 'lisa'] },
      { name: 'status', type: 'select', maxSelect: 1, values: ['active', 'suggested'] },
      { name: 'source_message', type: 'text', max: 40 },
      { name: 'created_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE INDEX idx_memories_firm ON memories (firm, scope)', 'CREATE INDEX idx_memories_matter ON memories (matter)'],
  }));

  const messages = app.findCollectionByNameOrId('messages');
  messages.fields.add(new Field({ name: 'attachments', type: 'json', maxSize: 20000 }));
  app.save(messages);

  // Files attached in the Lisa conversation join the matter record as sources.
  const sources = app.findCollectionByNameOrId('sources');
  const origin = sources.fields.getByName('origin');
  if (!origin.values.includes('chat')) { origin.values = origin.values.concat(['chat']); app.save(sources); }
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId('memories')); } catch (_) {}
  try {
    const messages = app.findCollectionByNameOrId('messages');
    messages.fields.removeByName('attachments');
    app.save(messages);
  } catch (_) {}
});
