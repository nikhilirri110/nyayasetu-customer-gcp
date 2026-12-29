# Customer GCP fixes v2

Start with [CUSTOMER-GCP-RECOVERY.md](CUSTOMER-GCP-RECOVERY.md) for the latest worker environment, role updates and recovery steps. If the role already exists, review --update-roles --dry-run. Do not grant unconditional permissions over existing conditions.

The current Type 3 suite passed 87 tests, with one skipped. Mocked cases include the customer-specific source secret, status codes, safe diagnostics, the ns-demolaw partial apply and firewall conflict. TypeScript, managed bootstrap local validation, Compose configuration with synthetic inputs, Terraform formatting and offline startup template rendering passed. Provider download failed at registry.terraform.io. Live IAM, Bash execution, a clean production build and a complete real deployment are unverified. Earlier full-suite limitations below still apply.

## Customer-approved Ansible update rollout

The console's **Type 3 GCP updates** panel creates a release request for every active Type 3 GCP firm. Before sending, it shows each firm's console-recorded installed version beside the proposed commit and links to the GitHub comparison where both revisions are available. The operator supplies a plain-language release summary; the email and approval page show that summary and the old-to-new release pair. The firm admin must open the one-time link and approve that exact 40-character commit SHA. Declined, expired, or undelivered requests are not run. Ansible processes approved firms one at a time through IAP, backs up PocketBase data into that firm's own PocketBase volume, updates the checkout and containers, and checks `/api/version` and `/voice/healthz`.

This first rollout supports **GCP Type 3 only**. AWS Type 3 is excluded because its current security group exposes only web ports and its instance role has no Systems Manager session permissions. Do not open public SSH for AWS as a workaround.

Before enabling this rollout in production:

- Build and start `ansible-update-runner` with the Type 3 worker Compose project. Keep it on `ns-console-type3`; do not publish a host port or run multiple copies. It uses the attached worker identity and existing PocketBase admin credentials.
- Publish the release as an immutable Git commit and enter the full commit SHA in the console. Do not use a branch name or a tag that can be moved.
- For each managed GCP VM, grant the attached `ns-type3-worker` identity `roles/iap.tunnelResourceAccessor` on that specific VM. Keep the VM's SSH firewall restricted to Google's IAP TCP range. The runner uses SSH keys that expire after 90 minutes.
- For each customer-owned VM, the customer administrator must grant `roles/iap.tunnelResourceAccessor` to that project's `ns-deployer` account on that specific VM. The central runner impersonates only that account. This VM-level IAP grant is separate from the firm admin's email approval. Do not grant IAP access at project scope.
- Confirm metadata-based SSH is permitted on the target VM. This playbook uses a short-lived SSH key and does not support a VM configured to require OS Login.
- The pre-update PocketBase archive is stored in the firm's existing database volume. It is not copied to the central project or an off-VM backup service. Confirm the firm's existing backup policy meets its recovery requirements before approving an update.

Ansible failures are recorded per firm and can be retried from the console after access or health issues are resolved. Do not scale the runner horizontally without adding an atomic job-claim mechanism. A release approval authorizes one firm and one commit; it does not grant new Google Cloud permissions. The new rollout path has not been tested against live GCP/IAP or a real firm VM; validate it with a disposable firm before production.

# Type 3 deployment update

This update is for the managed and customer-owned dedicated GCP VM paths. Shared Type 1 and Type 2 deployments do not use this deletion workflow. No live infrastructure has been changed.

## 1. Before installation

- Test the release with a disposable firm first. Back up the central PocketBase data using your existing protected backup process. Anyone with access to retained backups may still be able to restore deleted records.
- Finish running jobs before upgrading. Resolve duplicate active ns_jobs rows for the same firm first. The new PocketBase migration refuses a duplicate active job instead of choosing a winner.
- Commit the full revised source, including the new migration and lifecycle.mjs, to the repository the VMs clone. Use a reviewed release tag. Give the central host and new firm VMs read access without embedding credentials in metadata. Changing only a workstation copy will not update GCP.
- For a new installation follow the usual project bootstrap, central VM and secret setup first. Existing installations must keep their .env, certificate store, database volume, keys and state bucket.

## 2. Enable detailed progress

For existing managed projects, a project administrator should review the role and add only the guest attribute read permission if missing. The existing VM scope on the binding must remain in place.

~~~bash
gcloud iam roles describe nsType3FirmCompute --project=main-i59jif
gcloud iam roles update nsType3FirmCompute --project=main-i59jif \
  --add-permissions=compute.instances.getGuestAttributes
~~~

For customer deployments the customer administrator makes the equivalent update to nsCustomerCompute in the customer project. The new setup scripts include this permission. Existing custom role drift may stop bootstrap until reconciled. Keep impersonation enabled through removal. The customer-specific source secret must exist in the central project as ns-customer-PROJECT_ID-base-env with a readable enabled version.

New VMs publish stage codes to nyayasetu/stage. Do not publish log text or secrets. The worker treats these as display hints only. On an older VM, with missing IAM, or if guest attributes are disabled, the console falls back to the current job phase. Do not recreate a live VM solely to get telemetry.

## 3. Upgrade the central VM

Run as root on the central VM. Check for uncommitted changes first. Use a clean checkout and replace RELEASE_TAG with the tag you published. Set TYPE3_GIT_REF in the existing console .env to the same tag. Stop on any failure.

~~~bash
cd /opt/nyayasetu/src
export NS_HOME=/opt/nyayasetu
git status --short
git fetch --tags origin
git checkout RELEASE_TAG
git rev-parse --short=12 HEAD > .ns-version
chmod +x deploy/nyayasetu/ns
nano /opt/nyayasetu/console/.env
./deploy/nyayasetu/ns build
~~~

After confirming no jobs are active, stop the old worker if installed. This avoids mixed versions during the database migration.

~~~bash
docker compose --env-file /opt/nyayasetu/console/.env \
  -f deploy/nyayasetu/terraform-worker/compose.yml stop terraform-worker
./deploy/nyayasetu/ns console-up
docker network inspect ns-console-type3 --format '{{json .Labels}}'
docker logs --tail 40 ns-console-pb
~~~

Only continue after PocketBase starts successfully. Console Compose creates ns-console-type3. Do not create it manually or rerun an existing Traefik container. The migration enables cascade deletion for related jobs. Related events already cascade. Never manually delete the parent through PocketBase to bypass cloud cleanup.

~~~bash
docker compose --env-file /opt/nyayasetu/console/.env \
  -f deploy/nyayasetu/terraform-worker/compose.yml config --quiet
docker compose --env-file /opt/nyayasetu/console/.env \
  -f deploy/nyayasetu/terraform-worker/compose.yml up -d --build
docker ps --format 'table {{.Names}}\t{{.Status}}'
docker logs --tail 30 ns-console-terraform-worker
~~~

## 4. Verify with a disposable firm

1. Onboard a new unique test slug through Separate VM. Open its details. The page polls every five seconds. Short stages can pass between polls. Check the image names in order (application, engine, voice, PocketBase, provisioner), container setup and voice checks. The readiness window is now 60 minutes.
2. Compare the displayed stage with sudo tail -f /var/log/nyayasetu-startup.log on the firm VM. Check sudo docker ps, the deployment result, administrator sign-in and voice. Confirm the selected license seats, expiry and monthly budget.
3. Record the test firm ID, project, zone and slug. Select Remove firm only for the disposable firm and type the exact slug. Verify the UI returns to the list. Check that ns_firms no longer has that ID and ns_jobs and ns_events contain no links to that firm. Other firms must remain intact.
4. Verify the VM, boot disk, two firewall rules, service account and per-firm secret are gone. Check the dedicated state prefix including old generations. Test reusing the slug after cloud deletion has propagated. Repeat separately with an authorized customer test project.

## Failure handling and limits

- A failed removal retains the console record. Resolve the reported cause and use Retry removal. Some resources may already have been deleted. Retrying cannot restore erased data.
- cleanup_schema_missing means the central PocketBase migration or related schema is absent. Check the deployed PocketBase image and startup logs.
- state_identity_mismatch or unexpected_state_object requires an administrator to reconcile the state with the intended project and firm. A 409 or firm_resources_remain can mean another deployment owns a matching name. Never delete by name alone.
- cleanup_verification_failed means absence was not established. Check the target identity, access and propagation. state_cleanup_failed can indicate a retention hold or missing storage permissions.
- This release targets resources managed by this Terraform module, eligible GCS state generations and linked console rows. It does not wipe unrelated resources, manually created DNS records, snapshots, off-VM backups, external services, mail, logs, audit trails, shared secrets or provider-retained copies. Cloud retention policies, soft deletion and recovery windows still apply. A lock generation can remain if the worker exits during release.
- The console, state bucket, shared project services and customer deployer are intentionally retained. Existing orphaned resources and earlier detached PocketBase records require explicit ownership reconciliation. Do not use manual blanket cleanup.

## Earlier release verification

- Type 3 Vitest run: 73 passed and one skipped. This includes mocked cleanup, lost state protection and progress tests. TypeScript passed with no emit.
- Docker Compose config checks passed with dummy environment values for the worker and console. Terraform formatting and offline startup template rendering passed.
- A clean package install was unavailable offline. Tests used locally available dependencies from a related checkout with a different lockfile. Reinstall from the included lockfiles in CI.
- Root suite snapshot before the final state guard: 1,254 passed, four skipped and two failed. Windows blocked the Bash and grep checks. The engine run passed 423 tests and failed one because actual relay routes include more endpoints than the test expects. Review allowed regions before handling customer data. No endpoint policy was changed.
- The combined suite also encountered missing agent-worker dependencies, Windows symlink restrictions and date-sensitive assertions. A clean full-suite pass, production build, live PocketBase migration, real GCP deployment and destruction have not been demonstrated. Use the disposable test procedure above before production.
