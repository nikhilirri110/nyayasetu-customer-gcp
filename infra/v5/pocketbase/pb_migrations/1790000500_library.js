/// <reference path="../pb_data/types.d.ts" />
// Firm library (clauses, templates & precedents) and accounts (invitations,
// password-reset links, deactivation).
//
// Library collections are readable by members of the owning firm; every write
// goes through the app's /api/os/library routes (role checks + audit).
// Invitations are superuser-only: codes are stored as SHA-256 hashes.
// `users.disabled` + the users authRule lock a deactivated account out of
// password sign-in and token refresh.
migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const FIRM = '@request.auth.id != "" && firm = @request.auth.firm';
  const stamps = [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ];

  app.save(new Collection({
    type: 'base', name: 'clauses', listRule: FIRM, viewRule: FIRM, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'key', type: 'text', max: 200 },
      { name: 'title', type: 'text', max: 500, required: true },
      { name: 'category', type: 'text', max: 200 },
      { name: 'jurisdiction', type: 'text', max: 200 },
      { name: 'position', type: 'select', maxSelect: 1, values: ['favorable', 'balanced', 'concessive', 'fallback'] },
      { name: 'body', type: 'text', max: 100000 },
      { name: 'guidance', type: 'text', max: 20000 },
      { name: 'variants', type: 'json', maxSize: 400000 },
      { name: 'tags', type: 'json', maxSize: 20000 },
      { name: 'source', type: 'text', max: 1000 },
      { name: 'approved', type: 'bool' },
      { name: 'usage_count', type: 'number' },
      { name: 'created_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
      ...stamps,
    ],
    indexes: ['CREATE INDEX idx_clauses_firm ON clauses (firm)', 'CREATE UNIQUE INDEX idx_clauses_key ON clauses (firm, key) WHERE key != ""'],
  }));

  app.save(new Collection({
    type: 'base', name: 'library_documents', listRule: FIRM, viewRule: FIRM, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'title', type: 'text', max: 500, required: true },
      { name: 'kind', type: 'select', maxSelect: 1, values: ['template', 'precedent', 'form', 'checklist', 'guidance', 'other'] },
      { name: 'practice', type: 'text', max: 200 },
      { name: 'file', type: 'file', maxSelect: 1, maxSize: 52428800, protected: true },
      { name: 'filename', type: 'text', max: 500 },
      { name: 'text', type: 'text', max: 4000000 },
      { name: 'chars', type: 'number' },
      { name: 'summary', type: 'text', max: 4000 },
      { name: 'tags', type: 'json', maxSize: 20000 },
      { name: 'uploaded_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
      { name: 'approved', type: 'bool' },
      ...stamps,
    ],
    indexes: ['CREATE INDEX idx_library_docs_firm ON library_documents (firm)'],
  }));

  app.save(new Collection({
    type: 'base', name: 'invites', listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'kind', type: 'select', maxSelect: 1, values: ['invite', 'reset'] },
      { name: 'email', type: 'text', max: 300 },
      { name: 'name', type: 'text', max: 300 },
      { name: 'role', type: 'text', max: 40 },
      { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: 'code_hash', type: 'text', max: 128 },
      { name: 'expires', type: 'date' },
      { name: 'used', type: 'bool' },
      { name: 'used_at', type: 'date' },
      { name: 'revoked', type: 'bool' },
      { name: 'invited_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
      ...stamps,
    ],
    indexes: ['CREATE UNIQUE INDEX idx_invites_code ON invites (code_hash)'],
  }));

  // Deactivation: a disabled user cannot sign in or refresh a session.
  const u = app.findCollectionByNameOrId('users');
  u.fields.add(new Field({ name: 'disabled', type: 'bool' }));
  u.authRule = 'disabled = false';
  app.save(u);
}, (app) => {
  for (const n of ['invites', 'library_documents', 'clauses']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  try {
    const u = app.findCollectionByNameOrId('users');
    u.authRule = '';
    u.fields.removeByName('disabled');
    app.save(u);
  } catch (_) {}
});
