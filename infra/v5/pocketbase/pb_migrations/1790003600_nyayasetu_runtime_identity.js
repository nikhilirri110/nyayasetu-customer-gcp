/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const firms = app.findCollectionByNameOrId('ns_firms');
  if (!firms.fields.getByName('customer_runtime_service_account_email')) {
    firms.fields.add(new Field({ name: 'customer_runtime_service_account_email', type: 'text', max: 254 }));
    app.save(firms);
  }
}, () => { throw new Error('Runtime identity metadata must be retained while cloud resources exist'); });
