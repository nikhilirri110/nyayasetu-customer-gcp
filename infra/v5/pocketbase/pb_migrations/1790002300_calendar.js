/// <reference path="../pb_data/types.d.ts" />
// Calendar (LAWYER-WORKFLOW-PLAN.md section 11).
//
//  - calendar_events: the lawyer's own Google or Outlook events, read through
//    their connection (read only), 30 days back to 120 days ahead. Minimal
//    fields: no description or attendee addresses unless the event is linked
//    to a matter. Only the lawyer reads their own events; a partner's firm view
//    gets busy or free from the server, never titles.
//  - users.ics_token_hash / ics_redact: the private calendar feed link (only
//    its hash is stored; rotating it breaks the old link). Hidden fields.
//  - deadlines: `hearing` and `filing` kinds, where a date came from (origin),
//    who confirmed it, the court, who is responsible and which reminders went.
migrate((app) => {
  const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');
  const connectors = app.findCollectionByNameOrId('connectors');

  try { app.findCollectionByNameOrId('calendar_events'); } catch (_) {
    const OWN = LIVE + ' && user = @request.auth.id';
    app.save(new Collection({
      type: 'base', name: 'calendar_events', listRule: OWN, viewRule: OWN, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'connector', type: 'relation', collectionId: connectors.id, maxSelect: 1, cascadeDelete: true },
        { name: 'provider_id', type: 'text', max: 1000, required: true },
        { name: 'etag', type: 'text', max: 200 },
        { name: 'title', type: 'text', max: 1000 },
        { name: 'start', type: 'date', required: true },
        { name: 'end', type: 'date' },
        { name: 'all_day', type: 'bool' },
        { name: 'location', type: 'text', max: 1000 },
        { name: 'meeting_url', type: 'text', max: 2000 },
        { name: 'web_link', type: 'text', max: 2000 },
        { name: 'attendees', type: 'number', onlyInt: true },
        { name: 'status', type: 'select', maxSelect: 1, values: ['confirmed', 'tentative', 'cancelled'] },
        { name: 'busy', type: 'bool' },
        { name: 'private', type: 'bool' },
        { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: false },
        { name: 'suggested_matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: false },
        { name: 'match', type: 'json', maxSize: 4000 },
        { name: 'detail', type: 'text', max: 8000 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_calendar_events_id ON calendar_events (connector, provider_id)', 'CREATE INDEX idx_calendar_events_user ON calendar_events (user, start)'],
    }));
  }

  if (!users.fields.getByName('ics_token_hash')) users.fields.add(new Field({ name: 'ics_token_hash', type: 'text', max: 64, hidden: true }));
  if (!users.fields.getByName('ics_redact')) users.fields.add(new Field({ name: 'ics_redact', type: 'bool' }));
  app.save(users);

  const deadlines = app.findCollectionByNameOrId('deadlines');
  const kind = deadlines.fields.getByName('kind');
  for (const v of ['hearing', 'filing']) if (!kind.values.includes(v)) kind.values = kind.values.concat([v]);
  if (!deadlines.fields.getByName('origin')) deadlines.fields.add(new Field({ name: 'origin', type: 'select', maxSelect: 1, values: ['manual', 'extracted', 'email', 'hearing_note', 'calendar'] }));
  if (!deadlines.fields.getByName('verified_by')) deadlines.fields.add(new Field({ name: 'verified_by', type: 'relation', collectionId: users.id, maxSelect: 1 }));
  if (!deadlines.fields.getByName('verified_at')) deadlines.fields.add(new Field({ name: 'verified_at', type: 'date' }));
  if (!deadlines.fields.getByName('court')) deadlines.fields.add(new Field({ name: 'court', type: 'text', max: 500 }));
  if (!deadlines.fields.getByName('assignee')) deadlines.fields.add(new Field({ name: 'assignee', type: 'relation', collectionId: users.id, maxSelect: 1 }));
  if (!deadlines.fields.getByName('all_day')) deadlines.fields.add(new Field({ name: 'all_day', type: 'bool' }));
  if (!deadlines.fields.getByName('reminders_sent')) deadlines.fields.add(new Field({ name: 'reminders_sent', type: 'json', maxSize: 2000 }));
  app.save(deadlines);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId('calendar_events')); } catch (_) {}
  try {
    const users = app.findCollectionByNameOrId('users');
    users.fields.removeByName('ics_token_hash'); users.fields.removeByName('ics_redact');
    app.save(users);
  } catch (_) {}
  try {
    app.db().newQuery("UPDATE deadlines SET kind = 'other' WHERE kind IN ('hearing', 'filing')").execute();
    const d = app.findCollectionByNameOrId('deadlines');
    const kind = d.fields.getByName('kind');
    kind.values = kind.values.filter((v) => v !== 'hearing' && v !== 'filing');
    for (const n of ['origin', 'verified_by', 'verified_at', 'court', 'assignee', 'all_day', 'reminders_sent']) d.fields.removeByName(n);
    app.save(d);
  } catch (_) {}
});
