/// <reference path="../pb_data/types.d.ts" />
// Conversations: what a lawyer said with Lisa on a phone call or in the voice
// panel, so the next call picks up where the last one left off instead of
// starting from zero. One record per call or voice session: the recent turns,
// the questions put to Lisa (asked, answered, delivered) and their answers.
// Written by the app only (the voice gateway reports a call when it ends);
// the lawyer can read their own. Read back by lib/os/conversations.ts.
migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const OWN = '@request.auth.id != "" && user = @request.auth.id';
  app.save(new Collection({
    type: 'base', name: 'conversations', listRule: OWN, viewRule: OWN, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'channel', type: 'select', maxSelect: 1, values: ['phone', 'voice'], required: true },
      { name: 'ref', type: 'text', max: 120 },
      { name: 'turns', type: 'json', maxSize: 120000 },
      { name: 'asks', type: 'json', maxSize: 80000 },
      { name: 'ended', type: 'date' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE INDEX idx_conversations_user ON conversations (user, created)', 'CREATE INDEX idx_conversations_ref ON conversations (ref)'],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId('conversations')); } catch (_) {}
});
