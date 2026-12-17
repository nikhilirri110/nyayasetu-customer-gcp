/// <reference path="../pb_data/types.d.ts" />
// Mailbox and calendar connections, and email triage (LAWYER-WORKFLOW-PLAN.md
// Phase 1 and 1b).
//
//  - connectors: one per lawyer per vendor (Google or Microsoft), connected by
//    the lawyer themself. Tokens are AES-256-GCM encrypted with CONNECTOR_ENC_KEY
//    (lib/os/secret-box.ts) and in hidden fields, so a browser never receives
//    them. A lawyer sees only their own connection.
//  - connector_events: what each sync did (counts and errors, never content).
//  - inbox_items: one triaged email in the lawyer's mailbox: headers, a short
//    plain-text snippet, rule signals, the decision model's answer, matter
//    candidates with the reasons, and its queue (new lead, existing matter,
//    quarantine). Only the lawyer whose mailbox it is can read it.
//  - leads: a prospective client from an email, until it is converted to a
//    matter (by the lawyer, through the new-matter wizard) or rejected.
//  - contacts: email addresses the firm knows (clients, opposing counsel,
//    courts), used by the triage rules to match email to matters.
migrate((app) => {
  const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
  const OWN = LIVE + ' && user = @request.auth.id';
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');
  const stamps = [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ];
  const has = (n) => { try { app.findCollectionByNameOrId(n); return true; } catch (_) { return false; } };

  if (!has('connectors')) {
    app.save(new Collection({
      type: 'base', name: 'connectors', listRule: OWN, viewRule: OWN, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'vendor', type: 'select', maxSelect: 1, values: ['google', 'microsoft'], required: true },
        { name: 'account_email', type: 'text', max: 320 },
        { name: 'features', type: 'json', maxSize: 200 },
        { name: 'scope', type: 'text', max: 4000 },
        { name: 'secret', type: 'text', max: 20000, hidden: true },
        { name: 'status', type: 'select', maxSelect: 1, values: ['active', 'needs_reconnect', 'error', 'disconnected'], required: true },
        { name: 'last_error', type: 'text', max: 1000 },
        { name: 'mail_cursor', type: 'text', max: 4000, hidden: true },
        { name: 'mail_since', type: 'date' },
        { name: 'last_mail_sync', type: 'date' },
        { name: 'next_mail_sync', type: 'date' },
        { name: 'last_cal_sync', type: 'date' },
        { name: 'next_cal_sync', type: 'date' },
        { name: 'lease_until', type: 'date' },
        { name: 'settings', type: 'json', maxSize: 4000 },
        { name: 'connected_at', type: 'date' },
        ...stamps,
      ],
      indexes: ['CREATE UNIQUE INDEX idx_connectors_user_vendor ON connectors (user, vendor)', 'CREATE INDEX idx_connectors_due ON connectors (status, next_mail_sync)'],
    }));
  }
  const connectors = app.findCollectionByNameOrId('connectors');

  if (!has('connector_events')) {
    app.save(new Collection({
      type: 'base', name: 'connector_events', listRule: OWN, viewRule: OWN, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'connector', type: 'relation', collectionId: connectors.id, maxSelect: 1, cascadeDelete: true },
        { name: 'kind', type: 'select', maxSelect: 1, values: ['connected', 'disconnected', 'mail_sync', 'calendar_sync', 'token_refresh', 'error'], required: true },
        { name: 'ok', type: 'bool' },
        { name: 'count', type: 'number' },
        { name: 'detail', type: 'json', maxSize: 4000 },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_connector_events ON connector_events (connector, created)'],
    }));
  }

  if (!has('contacts')) {
    const FIRM = LIVE + ' && firm = @request.auth.firm';
    app.save(new Collection({
      type: 'base', name: 'contacts', listRule: FIRM, viewRule: FIRM, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'email', type: 'text', max: 320, required: true },
        { name: 'name', type: 'text', max: 300 },
        { name: 'role', type: 'select', maxSelect: 1, values: ['client', 'opposing_counsel', 'co_counsel', 'court', 'colleague', 'other'] },
        { name: 'matters', type: 'relation', collectionId: matters.id, maxSelect: 200, cascadeDelete: false },
        { name: 'verified', type: 'bool' },
        { name: 'muted_by', type: 'relation', collectionId: users.id, maxSelect: 500, cascadeDelete: false },
        { name: 'created_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
        ...stamps,
      ],
      indexes: ['CREATE UNIQUE INDEX idx_contacts_firm_email ON contacts (firm, email)'],
    }));
  }

  if (!has('inbox_items')) {
    app.save(new Collection({
      type: 'base', name: 'inbox_items', listRule: OWN, viewRule: OWN, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'connector', type: 'relation', collectionId: connectors.id, maxSelect: 1, cascadeDelete: true },
        { name: 'vendor', type: 'select', maxSelect: 1, values: ['google', 'microsoft'] },
        { name: 'message_id', type: 'text', max: 400, required: true },
        { name: 'internet_id', type: 'text', max: 1000 },
        { name: 'thread_id', type: 'text', max: 400 },
        { name: 'from_email', type: 'text', max: 320 },
        { name: 'from_name', type: 'text', max: 300 },
        { name: 'to', type: 'json', maxSize: 20000 },
        { name: 'cc', type: 'json', maxSize: 20000 },
        { name: 'subject', type: 'text', max: 1000 },
        { name: 'snippet', type: 'text', max: 4000 },
        { name: 'received_at', type: 'date' },
        { name: 'attachments', type: 'json', maxSize: 20000 },
        { name: 'web_link', type: 'text', max: 2000 },
        { name: 'signals', type: 'json', maxSize: 20000 },
        { name: 'category', type: 'select', maxSelect: 1, values: ['new_lead', 'existing_matter', 'court_or_registry', 'opposing_counsel', 'internal', 'spam_or_phishing', 'newsletter', 'other', 'unclassified'] },
        { name: 'urgency', type: 'number' },
        { name: 'needs_reply', type: 'bool' },
        { name: 'decision', type: 'json', maxSize: 20000 },
        { name: 'candidates', type: 'json', maxSize: 20000 },
        { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: false },
        { name: 'queue', type: 'select', maxSelect: 1, values: ['leads', 'matters', 'quarantine', 'other'] },
        { name: 'status', type: 'select', maxSelect: 1, values: ['new', 'reviewed', 'imported', 'rejected', 'archived'], required: true },
        { name: 'triaged_by', type: 'select', maxSelect: 1, values: ['pending', 'rules', 'model', 'lawyer'] },
        { name: 'quarantine_reason', type: 'text', max: 500 },
        { name: 'read', type: 'json', maxSize: 60000 },
        { name: 'decided_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
        ...stamps,
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_inbox_items_msg ON inbox_items (connector, message_id)',
        'CREATE INDEX idx_inbox_items_user ON inbox_items (user, status, received_at)',
        'CREATE INDEX idx_inbox_items_thread ON inbox_items (user, thread_id)',
        'CREATE INDEX idx_inbox_items_triage ON inbox_items (triaged_by)',
      ],
    }));
  }
  const inboxItems = app.findCollectionByNameOrId('inbox_items');

  if (!has('leads')) {
    // A lead is the lawyer's own until converted; partners and admins see the firm's leads.
    const READ = LIVE + ' && firm = @request.auth.firm && (user = @request.auth.id || @request.auth.role = "partner" || @request.auth.role = "admin")';
    app.save(new Collection({
      type: 'base', name: 'leads', listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: false },
        { name: 'inbox_item', type: 'relation', collectionId: inboxItems.id, maxSelect: 1, cascadeDelete: false },
        { name: 'name', type: 'text', max: 300 },
        { name: 'email', type: 'text', max: 320 },
        { name: 'phone', type: 'text', max: 60 },
        { name: 'summary', type: 'text', max: 4000 },
        { name: 'status', type: 'select', maxSelect: 1, values: ['new', 'info_requested', 'converted', 'rejected'], required: true },
        { name: 'converted_matter', type: 'relation', collectionId: matters.id, maxSelect: 1 },
        { name: 'note', type: 'text', max: 4000 },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_leads_firm ON leads (firm, status)'],
    }));
  }

  // Sources that came from a mailbox say so (origin "email" exists already).
  const sources = app.findCollectionByNameOrId('sources');
  if (!sources.fields.getByName('inbox_item')) {
    sources.fields.add(new Field({ name: 'inbox_item', type: 'text', max: 40 }));
    app.save(sources);
  }
}, (app) => {
  for (const n of ['leads', 'inbox_items', 'contacts', 'connector_events', 'connectors']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  try { const s = app.findCollectionByNameOrId('sources'); s.fields.removeByName('inbox_item'); app.save(s); } catch (_) {}
});
