/// <reference path="../pb_data/types.d.ts" />
// Documents edited in the browser are saved as new versions with origin "edited".
migrate((app) => {
  const sources = app.findCollectionByNameOrId('sources');
  const origin = sources.fields.getByName('origin');
  if (!origin.values.includes('edited')) { origin.values = origin.values.concat(['edited']); app.save(sources); }
}, (app) => {
  const sources = app.findCollectionByNameOrId('sources');
  const origin = sources.fields.getByName('origin');
  origin.values = origin.values.filter((v) => v !== 'edited');
  app.save(sources);
});
