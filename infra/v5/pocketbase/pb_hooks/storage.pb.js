/// <reference path="../pb_data/types.d.ts" />
// File storage from the environment. Locally this points PocketBase at the
// MinIO container; in production the same variables point at an S3 bucket.
// With S3_BUCKET unset, files stay on local disk (pb_data/storage).
onBootstrap((e) => {
  e.next();
  const bucket = $os.getenv("S3_BUCKET");
  if (!bucket) return;
  const s = e.app.settings();
  const want = {
    enabled: $os.getenv("S3_ENABLED") !== "false",
    bucket: bucket,
    region: $os.getenv("S3_REGION") || "us-east-1",
    endpoint: $os.getenv("S3_ENDPOINT") || "",
    accessKey: $os.getenv("S3_ACCESS_KEY") || "",
    secret: $os.getenv("S3_SECRET") || "",
    forcePathStyle: $os.getenv("S3_FORCE_PATH_STYLE") === "true",
  };
  const same = s.s3.enabled === want.enabled && s.s3.bucket === want.bucket && s.s3.region === want.region &&
    s.s3.endpoint === want.endpoint && s.s3.accessKey === want.accessKey && s.s3.secret === want.secret &&
    s.s3.forcePathStyle === want.forcePathStyle;
  if (same) return;
  s.s3.enabled = want.enabled;
  s.s3.bucket = want.bucket;
  s.s3.region = want.region;
  s.s3.endpoint = want.endpoint;
  s.s3.accessKey = want.accessKey;
  s.s3.secret = want.secret;
  s.s3.forcePathStyle = want.forcePathStyle;
  e.app.save(s);
  console.log(`[storage] files ${want.enabled ? `in s3://${want.bucket} (${want.endpoint || "AWS"})` : "on local disk"}`);
});
