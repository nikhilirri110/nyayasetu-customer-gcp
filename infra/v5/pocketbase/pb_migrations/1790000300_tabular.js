/// <reference path="../pb_data/types.d.ts" />
// Tabular review: work product kind + evidence cell addressing.
migrate((app) => {
  const wp = app.findCollectionByNameOrId('work_products');
  const kind = wp.fields.getByName('kind');
  kind.values = [...kind.values, 'tabular_review'];
  app.save(wp);
  const ev = app.findCollectionByNameOrId('evidence');
  ev.fields.add(new Field({ name: 'cell', type: 'text', max: 200 }));
  app.save(ev);
}, (app) => {
  const ev = app.findCollectionByNameOrId('evidence');
  ev.fields.removeByName('cell');
  app.save(ev);
});
