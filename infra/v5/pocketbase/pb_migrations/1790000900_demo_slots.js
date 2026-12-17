/// <reference path="../pb_data/types.d.ts" />
// Demo bookings: a request can hold one 30-minute slot. The unique partial index
// is the double-booking guard; two visitors racing for the same time cannot both
// win, whatever the server does.

migrate((app) => {
  const c = app.findCollectionByNameOrId('demo_requests');
  c.fields.add(new Field({ name: 'slot_start', type: 'date' }));
  c.fields.add(new Field({ name: 'slot_tz', type: 'text', max: 64 }));
  const status = c.fields.getByName('status');
  status.values = ['new', 'booked', 'contacted', 'scheduled', 'closed', 'cancelled'];
  c.indexes = [...c.indexes, "CREATE UNIQUE INDEX idx_demo_requests_slot ON demo_requests (slot_start) WHERE slot_start != '' AND status != 'cancelled'"];
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId('demo_requests');
  c.indexes = c.indexes.filter((i) => !i.includes('idx_demo_requests_slot'));
  c.fields.removeByName('slot_start');
  c.fields.removeByName('slot_tz');
  app.save(c);
});
