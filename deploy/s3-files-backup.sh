#!/usr/bin/env bash
# Uploaded client files (S3_BUCKET) are NOT in the nightly PocketBase backup.
# This script protects them (launch review: reliability C-1). See
# docs/v5/OPS.md, "Client file backups", before running anything.
#
#   bash deploy/s3-files-backup.sh plan    # print what setup would change (default, changes nothing)
#   bash deploy/s3-files-backup.sh setup --yes
#       - versioning ON for the files bucket (a delete or overwrite keeps the old version)
#       - noncurrent versions kept NONCURRENT_DAYS (default 90) days, then expired
#       - public access blocked, default encryption on (SSE-S3 unless KMS_KEY_ID is set)
#       - the same for the offsite bucket
#   bash deploy/s3-files-backup.sh sync    # nightly: copy new and changed files to the offsite bucket
#   bash deploy/s3-files-backup.sh status  # versioning state and the last sync time
#
# Credentials: an AWS CLI profile with rights on the buckets (AWS_PROFILE),
# NOT the app's S3 key from .env.prod. The app's key should not be able to
# delete object versions (docs/v5/OPS.md has the policy).
#
# Settings (environment; the files bucket and region default to S3_BUCKET and
# S3_REGION in .env.prod, read by name, never printed with any secret):
#   FILES_BUCKET, FILES_REGION   the live files bucket
#   OFFSITE_BUCKET               the copy, ideally in a second AWS account
#   OFFSITE_REGION               India: ap-south-1 or ap-south-2 only (data stays in India)
#   NONCURRENT_DAYS              default 90
#   KMS_KEY_ID                   optional, SSE-KMS key for default encryption
#
# Nightly cron on each server (after the 03:00 PocketBase backup):
#   30 4 * * * cd ~/councilgpt && AWS_PROFILE=files-backup OFFSITE_BUCKET=... OFFSITE_REGION=... bash deploy/s3-files-backup.sh sync >> ~/files-backup.log 2>&1
set -euo pipefail

CMD="${1:-plan}"; YES="${2:-}"
cd "$(dirname "$0")/.."
envval() { [ -f .env.prod ] && grep -E "^$1=" .env.prod | head -1 | cut -d= -f2- | tr -d '"'"'"' \r' || true; }

FILES_BUCKET="${FILES_BUCKET:-$(envval S3_BUCKET)}"
FILES_REGION="${FILES_REGION:-$(envval S3_REGION)}"
OFFSITE_BUCKET="${OFFSITE_BUCKET:-}"
OFFSITE_REGION="${OFFSITE_REGION:-$FILES_REGION}"
NONCURRENT_DAYS="${NONCURRENT_DAYS:-90}"
KMS_KEY_ID="${KMS_KEY_ID:-}"

log() { echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"; }
die() { log "ERROR: $*"; exit 1; }

command -v aws >/dev/null || die "the AWS CLI (aws) is not installed"
[ -n "$FILES_BUCKET" ] && [ -n "$FILES_REGION" ] || die "FILES_BUCKET / FILES_REGION not set and not found in .env.prod"
# India: client files never leave India.
if [ "$FILES_REGION" = ap-south-1 ] && [ -n "$OFFSITE_BUCKET" ] && ! [[ "$OFFSITE_REGION" =~ ^ap-south-[12]$ ]]; then
  die "India files must stay in India: OFFSITE_REGION must be ap-south-1 or ap-south-2"
fi
[ "$OFFSITE_BUCKET" != "$FILES_BUCKET" ] || die "OFFSITE_BUCKET must be a different bucket"

run() { # print, and run only with setup --yes
  echo "  aws $*"
  if [ "$CMD" = setup ] && [ "$YES" = --yes ]; then aws "$@"; fi
}

protect() { # $1 bucket, $2 region
  local b="$1" r="$2" enc
  run s3api put-bucket-versioning --region "$r" --bucket "$b" --versioning-configuration Status=Enabled
  run s3api put-bucket-lifecycle-configuration --region "$r" --bucket "$b" --lifecycle-configuration \
    "{\"Rules\":[{\"ID\":\"expire-old-versions\",\"Status\":\"Enabled\",\"Filter\":{},\"NoncurrentVersionExpiration\":{\"NoncurrentDays\":$NONCURRENT_DAYS},\"AbortIncompleteMultipartUpload\":{\"DaysAfterInitiation\":7}}]}"
  run s3api put-public-access-block --region "$r" --bucket "$b" --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  if [ -n "$KMS_KEY_ID" ]; then
    enc="{\"Rules\":[{\"ApplyServerSideEncryptionByDefault\":{\"SSEAlgorithm\":\"aws:kms\",\"KMSMasterKeyID\":\"$KMS_KEY_ID\"},\"BucketKeyEnabled\":true}]}"
  else
    enc='{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
  fi
  run s3api put-bucket-encryption --region "$r" --bucket "$b" --server-side-encryption-configuration "$enc"
}

case "$CMD" in
  plan|setup)
    if [ "$CMD" = setup ] && [ "$YES" != --yes ]; then die "setup changes bucket settings: run 'setup --yes' (or 'plan' to preview)"; fi
    log "files bucket $FILES_BUCKET ($FILES_REGION)"
    protect "$FILES_BUCKET" "$FILES_REGION"
    if [ -n "$OFFSITE_BUCKET" ]; then
      log "offsite bucket $OFFSITE_BUCKET ($OFFSITE_REGION)"
      protect "$OFFSITE_BUCKET" "$OFFSITE_REGION"
    else
      log "no OFFSITE_BUCKET set: only the files bucket is shown"
    fi
    [ "$CMD" = plan ] && log "plan only: nothing was changed"
    ;;
  sync)
    [ -n "$OFFSITE_BUCKET" ] || die "OFFSITE_BUCKET is required for sync"
    log "copying s3://$FILES_BUCKET -> s3://$OFFSITE_BUCKET"
    # No --delete: a file deleted (or wiped) in the live bucket stays in the copy.
    aws s3 sync "s3://$FILES_BUCKET" "s3://$OFFSITE_BUCKET" --source-region "$FILES_REGION" --region "$OFFSITE_REGION" \
      --only-show-errors --no-progress
    date -u +%Y-%m-%dT%H:%M:%SZ | aws s3 cp - "s3://$OFFSITE_BUCKET/_backup/last-sync.txt" --region "$OFFSITE_REGION" --only-show-errors
    log "done"
    ;;
  status)
    aws s3api get-bucket-versioning --region "$FILES_REGION" --bucket "$FILES_BUCKET"
    if [ -n "$OFFSITE_BUCKET" ]; then
      aws s3api get-bucket-versioning --region "$OFFSITE_REGION" --bucket "$OFFSITE_BUCKET"
      echo "last sync: $(aws s3 cp "s3://$OFFSITE_BUCKET/_backup/last-sync.txt" - --region "$OFFSITE_REGION" 2>/dev/null || echo never)"
    fi
    ;;
  *) die "usage: $0 plan | setup --yes | sync | status" ;;
esac
