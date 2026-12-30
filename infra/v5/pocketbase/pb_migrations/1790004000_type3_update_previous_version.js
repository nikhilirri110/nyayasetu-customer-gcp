// Capture each firm's console-recorded installed release for approval review.
function hasField(collection, name) {
  return Boolean(collection.fields.getByName(name));
}

migrate((app) => {
  const targets = app.findCollectionByNameOrId('ns_update_targets');
  if (!hasField(targets, 'previous_version')) {
    targets.fields.add(new Field({ name: 'previous_version', type: 'text', max: 60 }));
    app.save(targets);
  }
}, (app) => {
  const targets = app.findCollectionByNameOrId('ns_update_targets');
  if (hasField(targets, 'previous_version')) {
    targets.fields.removeByName('previous_version');
    app.save(targets);
  }
});
