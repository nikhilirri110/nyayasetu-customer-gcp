// Only the fact of a confirmed upload is stored; never the environment values.
migrate((app) => {
  for (const [collectionName, fieldName] of [
    ['ns_aws_approvals', 'env_uploaded'], ['ns_firms', 'aws_env_uploaded'],
  ]) {
    const collection = app.findCollectionByNameOrId(collectionName);
    if (!collection.fields.getByName(fieldName)) collection.fields.add(new Field({name: fieldName, type: 'bool'}));
    app.save(collection);
  }
}, () => { throw new Error('Retain metadata for uploaded AWS customer configuration'); });
