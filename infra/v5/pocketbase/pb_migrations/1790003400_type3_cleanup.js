// A firm and its history must disappear together in one PocketBase transaction.
// If older deployments have simultaneous active jobs, resolve them before upgrading.
migrate((app) => {
  const jobs = app.findCollectionByNameOrId('ns_jobs');
  jobs.fields.getByName('firm').cascadeDelete = true;
  jobs.addIndex('idx_ns_one_live_job', true, 'firm', "firm != '' AND status IN ('queued','leased','running')");
  app.save(jobs);
}, (app) => {
  const jobs = app.findCollectionByNameOrId('ns_jobs');
  jobs.removeIndex('idx_ns_one_live_job');
  jobs.fields.getByName('firm').cascadeDelete = false;
  app.save(jobs);
});
