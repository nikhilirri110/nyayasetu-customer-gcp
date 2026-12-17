/// <reference path="../pb_data/types.d.ts" />
// Intake transcripts and summaries carry origin "intake".
migrate((app) => {
  const sources = app.findCollectionByNameOrId('sources');
  const origin = sources.fields.getByName('origin');
  if (!origin.values.includes('intake')) { origin.values = origin.values.concat(['intake']); app.save(sources); }
}, (app) => {
  const sources = app.findCollectionByNameOrId('sources');
  const origin = sources.fields.getByName('origin');
  origin.values = origin.values.filter((v) => v !== 'intake');
  app.save(sources);
});
