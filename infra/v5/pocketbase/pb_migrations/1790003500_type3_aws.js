migrate((app) => {
  const firms = app.findCollectionByNameOrId('ns_firms');
  const cloud = firms.fields.getByName('cloud_provider');
  cloud.values = ['none', 'gcp', 'aws'];
  for (const field of [
    { name: 'aws_account_id', type: 'text', max: 12 },
    { name: 'aws_role_arn', type: 'text', max: 600 },
    { name: 'aws_external_id', type: 'text', max: 1224, hidden: true },
    { name: 'aws_region', type: 'text', max: 32 },
    { name: 'aws_vpc_id', type: 'text', max: 32 },
    { name: 'aws_subnet_id', type: 'text', max: 32 },
    { name: 'aws_machine_type', type: 'text', max: 32 },
  ]) {
    if (!firms.fields.getByName(field.name)) firms.fields.add(new Field(field));
  }
  app.save(firms);
}, () => { throw new Error('AWS metadata must be retained while deployments exist'); });
