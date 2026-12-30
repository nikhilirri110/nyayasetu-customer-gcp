// Empty values identify existing direct approvals/firm records, which used managed Gemini.
migrate((app) => {
  for (const [collectionName, fieldName] of [
    ['ns_aws_approvals', 'ai_mode'], ['ns_aws_approvals', 'google_subject'], ['ns_firms', 'aws_ai_mode'],
  ]) {
    const collection = app.findCollectionByNameOrId(collectionName);
    if (!collection.fields.getByName(fieldName)) collection.fields.add(new Field({ name: fieldName, type: 'text', max: 32 }));
    app.save(collection);
  }
}, () => { throw new Error('Retain the AI mode and identity of existing AWS deployments'); });
