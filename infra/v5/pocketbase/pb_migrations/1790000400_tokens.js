/// <reference path="../pb_data/types.d.ts" />
// Revocable, hashed access tokens for integrations (MCP clients, Office
// add-ins, OAuth-connected apps) + short-lived pairing codes + OAuth clients.
migrate((app) => {
  const users = app.findCollectionByNameOrId('users');
  const stamps = [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ];
  const own = '@request.auth.id != "" && user = @request.auth.id';
  app.save(new Collection({
    type: 'base', name: 'api_tokens', listRule: own, viewRule: own, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'name', type: 'text', max: 200 },
      { name: 'kind', type: 'select', maxSelect: 1, values: ['personal', 'addin', 'oauth'] },
      { name: 'client', type: 'text', max: 200 },
      { name: 'prefix', type: 'text', max: 20 },
      { name: 'token_hash', type: 'text', max: 128, hidden: true },
      { name: 'scopes', type: 'json', maxSize: 10000 },
      { name: 'expires', type: 'date' },
      { name: 'last_used', type: 'date' },
      { name: 'revoked', type: 'bool' },
      ...stamps,
    ],
    indexes: ['CREATE UNIQUE INDEX idx_api_tokens_hash ON api_tokens (token_hash)'],
  }));
  app.save(new Collection({
    type: 'base', name: 'pairing_codes', listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'code_hash', type: 'text', max: 128 },
      { name: 'purpose', type: 'select', maxSelect: 1, values: ['addin', 'oauth'] },
      { name: 'data', type: 'json', maxSize: 20000 },
      { name: 'expires', type: 'date' },
      { name: 'used', type: 'bool' },
      ...stamps,
    ],
    indexes: ['CREATE UNIQUE INDEX idx_pairing_code ON pairing_codes (code_hash)'],
  }));
  app.save(new Collection({
    type: 'base', name: 'oauth_clients', listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'client_id', type: 'text', max: 100, required: true },
      { name: 'client_name', type: 'text', max: 300 },
      { name: 'redirect_uris', type: 'json', maxSize: 20000 },
      { name: 'secret_hash', type: 'text', max: 128 },
      { name: 'meta', type: 'json', maxSize: 20000 },
      ...stamps,
    ],
    indexes: ['CREATE UNIQUE INDEX idx_oauth_client ON oauth_clients (client_id)'],
  }));
}, (app) => {
  for (const n of ['oauth_clients', 'pairing_codes', 'api_tokens']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
});
