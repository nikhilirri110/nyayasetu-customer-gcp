# Customer GCP recovery and release verification

Applies to the supplied incident in customer project noted-will-518014-m0, zone asia-south1-a, firm demolaw. The operator project is main-i59jif. The original VM creation failed because the deployment identity lacked compute.instances.setLabels. Earlier errors may already be fixed. Preserve the existing firm, Terraform prefix and firewall rules. Do not create a duplicate.

## 1. Customer administrator | Google Cloud Shell (Bash)

Use the customer script in deploy/nyayasetu/customer-gcp. If you uploaded setup-customer-project-v2.sh directly, set SCRIPT="$HOME/setup-customer-project-v2.sh" instead. Use only one copy.

~~~bash
SCRIPT=deploy/nyayasetu/customer-gcp/setup-customer-project.sh
PROJECT=noted-will-518014-m0
gcloud auth list --filter=status:ACTIVE --format='value(account)'
gcloud iam roles describe nsCustomerCompute --project="$PROJECT" --format='yaml(includedPermissions)'
bash "$SCRIPT" --project "$PROJECT" --region asia-south1 --zone asia-south1-a --update-roles --dry-run
~~~

Review the printed differences and binding expressions. The role definition affects all its assignees. For an existing customer, update mode only adds missing permissions to existing custom roles. It does not create accounts, alter role bindings or remove extra permissions. If the only missing permission is setLabels, the output should show just that addition. If network policy access is missing, review its impact on the default VPC before approving it. Check any other differences with the customer before continuing.

~~~bash
bash "$SCRIPT" --project "$PROJECT" --region asia-south1 --zone asia-south1-a --update-roles
bash "$SCRIPT" --project "$PROJECT" --region asia-south1 --zone asia-south1-a --update-roles --dry-run
~~~

Type the actual project ID at the first prompt and UPDATE at the permission prompt. Wait for IAM propagation. If a role is unbound or restricted to a different resource, changing its permission list alone cannot resolve that issue. An authorized administrator with Policy Troubleshooter access can inspect the relevant resources from the extracted repository.

~~~bash
bash deploy/nyayasetu/customer-gcp/check-access.sh "$PROJECT" demolaw asia-south1-a
~~~

Check the deployment principal ns-deployer@noted-will-518014-m0.iam.gserviceaccount.com. A denial on the default VPC or ns-demolaw VM requires review of the applicable conditions and deny policies. Unknown or unavailable results are inconclusive, especially for resources that do not yet exist. This diagnostic is read-only. Never grant Owner or Editor as a workaround.

New projects only: the normal setup script without --update-roles provisions accounts, project-wide custom role bindings and impersonation. Use a dedicated project and obtain customer approval for project IAM modification. The selected zone is checked in the application. Existing conditional grants are preserved. Do not use normal setup as a replacement for a permission-only repair.

## 2. Operator administrator | protected Bash environment

Check the per-project source using metadata only. The operator worker reads it under its own identity. It then uploads a version through customer impersonation. Do not use the shared managed secret for customer deployments.

~~~bash
SOURCE=ns-customer-noted-will-518014-m0-base-env
WORKER=ns-type3-worker@main-i59jif.iam.gserviceaccount.com
gcloud secrets describe "$SOURCE" --project=main-i59jif
gcloud secrets versions describe latest --secret="$SOURCE" --project=main-i59jif --format='value(state)'
~~~

If the secret exists with a valid ENABLED latest version, skip creation. If the administrator confirms it is missing, run the following from a protected directory containing the approved customer-base.env. This file must contain credentials approved for this customer, including the intended GCP project. Keep it out of Git and shell history.

~~~bash
test -s customer-base.env && gcloud secrets create "$SOURCE" --project=main-i59jif \
  --replication-policy=automatic --data-file=customer-base.env
~~~

If the container already exists but the latest version is unusable, the approved administrator may instead add a version.

~~~bash
test -s customer-base.env && gcloud secrets versions add "$SOURCE" --project=main-i59jif --data-file=customer-base.env
~~~

If the worker lacks access, grant access on this one secret only, subject to the operator's IAM policy.

~~~bash
gcloud secrets add-iam-policy-binding "$SOURCE" --project=main-i59jif \
  --member="serviceAccount:$WORKER" --role=roles/secretmanager.secretAccessor
~~~

The worker checks the exact latest version before any customer apply and does not overwrite an already-enabled destination version. Rotation on existing firms is a separate operation.

## 3. Operator | release to central VM (Bash)

Publish the reviewed tree to the Git repository used by the startup script. Create an immutable tag and configure TYPE3_GIT_REF to use it. Ensure fresh VMs can read that tag without credentials in the URL. Back up PocketBase securely, drain jobs and use the release steps in TYPE3-RELEASE.md. Existing deployments may use a different Compose env file. Identify it from deployment records before changing anything. Never overwrite the console environment or certificate storage.

~~~bash
sudo -i
~~~

In the root shell, inspect paths without printing container secrets.

~~~bash
cd /opt/nyayasetu/src
docker inspect ns-console-terraform-worker --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}'
docker inspect ns-console-terraform-worker --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}'
ENV_FILE=/opt/nyayasetu/console/.env
bash deploy/nyayasetu/terraform-worker/check-config.sh "$ENV_FILE"
~~~

If validation fails, stop. The example console.env.example lists the required worker subset. It is not a complete console configuration. After checking out the approved tag and confirming that no jobs are active, run these blocks separately. Stop on any error.

~~~bash
export NS_HOME=/opt/nyayasetu
git rev-parse --short=12 HEAD > .ns-version
chmod +x deploy/nyayasetu/ns
./deploy/nyayasetu/ns build
~~~

~~~bash
docker compose --env-file "$ENV_FILE" -f deploy/nyayasetu/terraform-worker/compose.yml stop terraform-worker
./deploy/nyayasetu/ns console-up
docker network inspect ns-console-type3 --format '{{json .Labels}}'
docker ps --format 'table {{.Names}}\t{{.Status}}'
~~~

Check PocketBase health and migration success before starting the worker.

~~~bash
docker compose --env-file "$ENV_FILE" -f deploy/nyayasetu/terraform-worker/compose.yml up -d --build
docker logs --since 10m --tail 100 ns-console-terraform-worker
~~~

For managed projects, run scripts/bootstrap-type3.ps1 -ValidateOnly in Windows PowerShell and review -PreflightOnly. Existing managed roles with drift require administrator review. The managed script requires the default network condition and reports missing or extra permissions. Do not replace conditional bindings with project-wide grants.

## 4. Retry the existing deployment

Use Verify GCP access on the customer form without submitting a second firm. On the original firm page select Try again once after the current job is terminal. Watch the status and the worker logs. Confirm the operator is using the same firm ID and prefix as before. The console checks the source when verifying the customer, and the worker checks it again on retry.

- instance_labels_denied or network_policy_denied: verify the two permissions and their binding scope. Do not restart the worker solely for a policy change.
- firewall_reconciliation_required or vm_reconciliation_required: compare live names, resource IDs, project, zone and the original firm state. Never import or delete by name alone.
- vm_owned_elsewhere or state_identity_mismatch: stop the job and review the project and selected record. Do not alter the state manually.
- customer_source_missing, customer_source_invalid or customer_source_denied: return to section 2.
- resource_lookup_failed: check Compute API access, network connectivity and read permissions.

In customer Cloud Shell, verify the named VM. Authorized operators may then connect through IAP.

~~~bash
gcloud compute instances describe ns-demolaw --zone=asia-south1-a --project=noted-will-518014-m0 --format='value(status)'
gcloud compute ssh ns-demolaw --zone=asia-south1-a --project=noted-will-518014-m0 --tunnel-through-iap
~~~

Inside the firm VM, keep log output private.

~~~bash
sudo tail -n 80 /var/log/nyayasetu-startup.log
sudo docker ps -a
sudo cat /opt/nyayasetu/deployment-result.txt
URL=$(sudo sed -n 's/^url=//p' /opt/nyayasetu/deployment-result.txt)
curl -fsS --max-time 20 "$URL/api/version"
curl -fsS --max-time 20 "$URL/voice/healthz"
~~~

Confirm both HTTP checks succeed, voice credentials are ok, the console reaches Active, and admin login and a real voice request work. Verify removal and recreation only on a separate disposable test firm.

## Release gates

The local tests use mocked cloud endpoints and a cached dependency tree. They cannot establish the customer's live IAM, provider behavior, available quota or actual deployment outcome. In an isolated Linux environment install the locked dependencies, run the full suite and production build, bash -n each shell script, and run terraform init -backend=false -lockfile=readonly and terraform validate in deploy/nyayasetu/terraform. Review any remaining failures before approving production. No GCP resources or IAM were changed during packaging.
