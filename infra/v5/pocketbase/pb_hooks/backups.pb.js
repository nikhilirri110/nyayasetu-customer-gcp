/// <reference path="../pb_data/types.d.ts" />
// Nightly backups from the environment (production). PocketBase makes a
// consistent snapshot of the database and, with files on local disk, the
// uploaded files too. With BACKUP_S3_BUCKET set the backups are written to that
// bucket instead of this server's disk, so losing the server loses nothing
// older than a day. Unset BACKUP_CRON: backups are left as they are.
onBootstrap((e) => {
  e.next();
  const cron = $os.getenv("BACKUP_CRON");
  if (!cron) return;
  const s = e.app.settings();
  const keep = parseInt($os.getenv("BACKUP_KEEP") || "14", 10) || 14;
  const bucket = $os.getenv("BACKUP_S3_BUCKET");
  const want = {
    enabled: !!bucket,
    bucket: bucket || "",
    region: $os.getenv("BACKUP_S3_REGION") || "",
    endpoint: $os.getenv("BACKUP_S3_ENDPOINT") || "",
    accessKey: $os.getenv("BACKUP_S3_ACCESS_KEY") || "",
    secret: $os.getenv("BACKUP_S3_SECRET") || "",
    forcePathStyle: $os.getenv("BACKUP_S3_FORCE_PATH_STYLE") === "true",
  };
  const b = s.backups;
  const same = b.cron === cron && b.cronMaxKeep === keep && b.s3.enabled === want.enabled && b.s3.bucket === want.bucket &&
    b.s3.region === want.region && b.s3.endpoint === want.endpoint && b.s3.accessKey === want.accessKey &&
    b.s3.secret === want.secret && b.s3.forcePathStyle === want.forcePathStyle;
  if (same) return;
  b.cron = cron;
  b.cronMaxKeep = keep;
  b.s3.enabled = want.enabled;
  b.s3.bucket = want.bucket;
  b.s3.region = want.region;
  b.s3.endpoint = want.endpoint;
  b.s3.accessKey = want.accessKey;
  b.s3.secret = want.secret;
  b.s3.forcePathStyle = want.forcePathStyle;
  e.app.save(s);
  console.log("[backups] nightly backups: " + cron + ", keep " + keep + (want.enabled ? ", to bucket " + want.bucket : ", on this server"));
});
