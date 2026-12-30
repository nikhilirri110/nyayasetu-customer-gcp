# Multi-runner Type 3 releases

Stop every old update runner after active jobs finish. Back up the console database.
Rebuild and restart console PocketBase with the new update_lease.pb.js hook before
starting new runners. Never mix old and new runners. The new runner cannot start a
job without the hook. Keep all replicas on the same PocketBase instance.

From the terraform-worker directory, use the existing console environment file
and Docker Compose project. Remove the old stopped runner container when migrating
from the fixed container name. Start with one replica, then scale after a staging test.

    docker compose --env-file /opt/nyayasetu/console/.env up -d --build --scale ansible-update-runner=2 ansible-update-runner

Each replica accepts two AWS firms by default. Set TYPE3_AWS_UPDATE_CONCURRENCY
to 1 through 4 per replica. GCP runs one job per replica. The database grants one
two-hour lease per firm and checks ownership again at completion. Review expired
jobs on the VM before retrying. Keep the VM file lock enabled.

## Prebuilt Linux amd64 images

On an authenticated release builder with Git, tar, Python 3 and Docker Buildx,
run this from the repository root for a reviewed, full commit SHA.

    python3 deploy/nyayasetu/ansible-runner/publish_images.py "$SHA" "$REGISTRY_NAMESPACE" ./release-manifests

Use a registry namespace such as registry.example.org/team without a URL scheme.
The command pushes five images. Protect the generated SHA.json files as trusted
deployment configuration. Review and copy each complete file to the console
manifest directory before requesting approval. Make it readable by UID 10002
and writable only by release administrators. Do not store registry tokens there.

Set TYPE3_MANIFEST_HOST_DIR to the absolute console directory and
TYPE3_IMAGE_MANIFEST_DIR=/releases in the Compose environment, then recreate
runners. Each VM needs Docker pull access as root via its own credential helper
or an approved public registry. Verify network access from each customer environment.
With manifest mode enabled, a missing manifest, wrong digest or revision mismatch
stops the update. With it unset, the original local build and cache remain available.

## Staging checks

Use disposable firms and verify a backup before starting. Approve one AWS and
one GCP update. Check one attempt per target across two replicas, matching app
commit and enabled Voice health. Verify a second worker cannot finish the first
worker's lease. Test a bad manifest before a container change and a controlled
health failure after upgrade. Verify the old version and data after rollback.
