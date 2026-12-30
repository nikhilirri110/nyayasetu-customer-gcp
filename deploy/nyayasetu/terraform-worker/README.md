# Type 3 Terraform worker (GCP and AWS)

The worker is a separate, private service for Type 3. It does not share the
Type 2 provisioner container, network, CLI, or Docker socket. It accepts only
fixed `apply`, `destroy`, and `status` operations and verifies the PocketBase
job and firm itself before acting.

## Deployment and identity

Build from the repository root:

```sh
docker compose -f deploy/nyayasetu/terraform-worker/compose.yml build
```

Run on a GCE host with a dedicated attached worker service account and ADC.
The container uses a pinned Terraform binary and checked-in provider lockfile,
runs non-root with a read-only root filesystem and bounded temporary storage,
and has no Docker socket or credential-file mount. Both locked AWS and Google
providers are installed and validated when the image is built. A read-only
unpacked filesystem mirror (`/opt/nyayasetu/terraform-providers`) lets concurrent
jobs use those same provider binaries without duplicating them in `/tmp`. Rebuild
the worker image whenever either provider lockfile changes; runtime installs from
the public registry are deliberately disabled. For local development, use ADC from
`gcloud auth application-default login`; never put a service-account JSON file
in the container. `TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL` must identify the
attached worker identity and is used only to grant that identity access to
each newly created firm's `base.env` secret.

Start the console compose project first to create `ns-console-type3`. The
worker joins that private network, not `ns-console-int` used by the Type 2
provisioner, and publishes no host port. Protect the PocketBase credentials
and HMAC key through the deployment platform's secret facility; do not commit
them in `.env` or source control.

Required deployment settings:

| Setting | Purpose |
|---|---|
| `PB_ADMIN_EMAIL`, `PB_ADMIN_PASSWORD` | Worker-only PocketBase authentication |
| `TYPE3_WORKER_KEY` | At least 32 characters; HMAC-authenticates worker HTTP requests |
| `TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL` | Attached worker identity granted per-firm secret permissions |
| `TYPE3_TF_STATE_BUCKET` | Existing dedicated GCS bucket; no default is hardcoded |
| `TYPE3_LETSENCRYPT_EMAIL` | Certificate registration contact |
| `TYPE3_SOURCE_BASE_ENV_SECRET` | Server-side Secret Manager source version; required for apply |
| `TYPE3_MAX_ATTEMPTS` | Optional bounded retry count (default 3, maximum 10) |

The source secret setting is a resource name, not a payload. Apply remains
blocked until an operator provisions and authorizes the source secret. Its
payload is capped at 64 KiB.

## Job API and identity checks

The HTTP API is private-network-only:

- `POST /jobs` accepts exactly
  `{"job_id":"<PocketBase id>","operation":"apply|destroy|status"}`.
- `GET /jobs/<PocketBase id>` returns operation, status, phase, attempt
  counters, timestamps, and a sanitized error code.
- `GET /healthz` is an unauthenticated liveness check only.

All endpoints except `/healthz` require HMAC-SHA256 over:

```text
<unix-milliseconds>.<HTTP-method>.<request-path>.<body>
```

Send the timestamp in `x-type3-timestamp` and lowercase hex signature in
`x-type3-signature`; timestamps older than five minutes are rejected. Extra
request properties, secret values, firm IDs, paths, command arguments, and
state prefixes are rejected or not accepted.

The worker independently fetches the job and related firm from PocketBase,
validates their relation and Type 3/GCP metadata, and derives
`nyayasetu/type3/<verified-firm-id>`. Terraform init receives only the
operator-configured bucket and this derived GCS `prefix`; no `key` setting is
used. Destroy re-verifies the same identities and initializes only the
verified firm's state prefix before calling the fixed Terraform destroy
operation.

## Staged apply and secret handling

1. Terraform applies only fixed Secret Manager IAM-binding targets with
   `create_firm_vm=false`. Dependencies create the firm secret container and
   dedicated VM service account. Targeting only bootstrap resources prevents
   a retry from destroying a VM created during an earlier attempt.
2. The worker reads the configured source version directly from Secret Manager
   using ADC and streams the payload in memory to the firm's `base.env` secret.
3. It verifies an enabled target version. A missing/disabled version fails the
   job and cannot proceed to VM creation.
4. Terraform creates the VM and firewall with `create_firm_vm=true`.
5. VM startup uses its attached service account to retrieve `base.env` with
   bounded retries before provisioning the application. The worker waits up to
   60 minutes for `/api/version` health.

Secret payloads are not included in HTTP requests, logs, Terraform variables,
plan files, state, VM metadata, or PocketBase. Failures are reduced to safe
error codes. The worker does not persist secret payloads to its temporary
directory.

`base.env` should contain only keys actually needed by enabled integrations:
`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, optional Bedrock AWS credentials
when the application uses that model provider, optional
`INDIAN_KANOON_API_KEY`, and SMTP credentials when SMTP is configured. Other
fields are provider/model configuration. FCM push credentials are not wired
through the current firm Compose configuration. Type 3 uses the VM service
account and ADC rather than `gcp.json`; Type 2 retains its existing
credential-file behavior. Generated per-firm engine, PocketBase, console, and
voice credentials remain handled by the existing provisioning workflow.

## Persistence, locking, and recovery

PocketBase `ns_jobs` is the durable queue. On startup and periodically, the
worker scans queued jobs and jobs with expired leases, allowing work to resume
after a container restart. Job records hold lease owner/expiry, heartbeat,
attempt counters, phase, status, and safe error codes, never secret values.

Before processing a firm, the worker creates a GCS lock object using a
generation precondition under `nyayasetu/type3/<firm-id>/worker.lock.json`.
Lease renewal and expired-lock takeover also use GCS generation preconditions.
Terraform's GCS backend separately locks the state. Configure object versioning
on the dedicated bucket for state recovery; investigate state and resources
before restoring an older object generation. Never share or manually edit a
firm's state.

Retryable failures are retried up to the bounded job attempt limit. Invalid
configuration, missing source configuration, and missing/disabled secret
versions fail closed without starting the VM. Readiness timeout is recorded as
a failure and retried only within the configured attempt bound.

## GCP APIs and least privilege

Enable and review these APIs before deployment:

- Compute Engine: `compute.googleapis.com`
- Secret Manager: `secretmanager.googleapis.com`
- Service Usage: `serviceusage.googleapis.com`
- IAM: `iam.googleapis.com`
- Cloud Storage: `storage.googleapis.com`
- Vertex AI for the firm application's Google model calls:
  `aiplatform.googleapis.com`

Do not grant project Editor/Owner or service-account key creation. Build
custom roles and scope them as narrowly as possible:

**Worker identity**

- GCS backend and worker-lock objects in the dedicated state bucket:
  `storage.buckets.get` at the bucket; `storage.objects.create`, `delete`,
  `get`, and `update` on `nyayasetu/type3/` objects, restricted with an IAM
  condition where supported; and `storage.objects.list` at the dedicated
  Type 3 bucket because object listing is bucket-scoped. The bucket must not
  contain unrelated Terraform state. The central worker identity can access
  every Type 3 prefix; firms cannot access this bucket or each other's state.
- Source secret: `secretmanager.versions.access` on the one configured source
  secret (`roles/secretmanager.secretAccessor` at that secret is the
  predefined alternative).
- Terraform project operations, scoped with custom roles and IAM Conditions
  where supported:
  - Service Usage: `serviceusage.services.get`,
    `serviceusage.services.enable`, `serviceusage.services.list`, and
    `resourcemanager.projects.get`.
  - Secret Manager resource lifecycle and policy: `secretmanager.secrets.create`,
    `secretmanager.secrets.get`, `secretmanager.secrets.delete`,
    `secretmanager.secrets.getIamPolicy`, and
    `secretmanager.secrets.setIamPolicy`. The worker also gets
    `secretmanager.versions.access` on the configured source secret.
  - Dedicated VM service accounts: `iam.serviceAccounts.create`,
    `iam.serviceAccounts.get`, `iam.serviceAccounts.delete`, and
    `iam.serviceAccounts.actAs` only on the generated `ns-*-vm` identities.
    No `iam.serviceAccountKeys.create`, token-creator, or project-wide
    `actAs` permission is required.
  - Compute Engine: `compute.projects.get`; instance
    `compute.instances.create`, `get`, `delete`, `setMetadata`,
    `setServiceAccount`, and `setTags`; boot-disk `compute.disks.create`,
    `get`, `delete`, and `use`; firewall `compute.firewalls.create`, `get`,
    `update`, `delete`, and `list`; default VPC
    `compute.networks.get`, `use`, and `useExternalIp` on the default VPC;
    `compute.zones.get`, `compute.machineTypes.get`, `compute.images.get`,
    `compute.zoneOperations.get`, and `compute.globalOperations.get` for
    resource lookup and asynchronous operation polling. If deployments permit
    in-place machine-type changes, also grant only the needed instance
    stop/start and machine-type update permissions.
    The current Terraform module does not update the default VPC's network
    policy, so `compute.networks.updatePolicy` is not required.
- On each firm's target `base.env` secret, Terraform grants the worker
  `roles/secretmanager.secretVersionAdder` and `roles/secretmanager.viewer`
  only at that secret. The first role permits upload; the second permits
  checking the version state. The VM gets `roles/secretmanager.secretAccessor`
  only on its own secret.

**Dedicated firm VM identity**

- `secretmanager.versions.access` on that firm's `base.env` secret only.
- The narrow Vertex AI prediction permission needed by the enabled model API
  (for example `aiplatform.endpoints.predict`) and
  `serviceusage.services.use` on the project when using Vertex AI.
- No GCS state access, worker permissions, or service-account keys.

The list above is the module's intended custom-role permission set, not a
production grant. Verify it against the pinned Terraform Google provider's
API calls in a non-production project using denied-permission audit logs
before enabling apply. Some resource-create permissions necessarily authorize
creation within the project; where GCP supports it, constrain requests by
resource name, region/zone, service-account name, and secret name. If those
conditions are insufficient for the project's risk tolerance, use a separate
GCP project for Type 3. No IAM bindings or GCP resources have been created by
this repository change. The worker must never grant itself broader project
permissions as part of a job.

## Network and remaining deployment work

The firm VM exposes only public ports 80/443. SSH ingress is restricted to the
IAP TCP-forwarding range `35.235.240.0/20`; internal services are not routed.
Traefik uses a read-only file-provider configuration and no Docker API socket.
The current test module uses the default VPC and temporary `sslip.io` URLs;
production domain, DNS, billing, source-secret creation, state-bucket creation,
IAM assignment, and worker signing-key provisioning remain operator tasks.

Before enabling apply, configure the source secret and worker access, dedicated
state bucket/versioning, attached worker service account/custom roles, the
firm VM's narrow runtime roles, and the production domain/certificate plan.
The console supports stage reporting and confirmed deletion. Follow TYPE3-RELEASE.md
at the repository root. Test a disposable firm in a non-production project first.

## Managed AWS release checks

Run the following from the repository root on the central VM. Supply the actual
console and base files if they are outside the default installation.

```sh
bash deploy/nyayasetu/terraform-worker/check-config.sh /opt/nyayasetu/console/.env --aws /opt/nyayasetu/base.env
docker compose --env-file /opt/nyayasetu/console/.env -f deploy/nyayasetu/terraform-worker/compose.yml build terraform-worker
```

The AWS check validates resolved invitation settings and the worker's managed
identity inputs. It does not send email or assume a role. The worker build
checks the pinned provider with a read-only lock and validates the AWS module
without connecting to a state bucket. If the checksum check fails, verify the
provider source and review the diff from running
`terraform providers lock -platform=linux_amd64 -platform=windows_amd64`
in `deploy/nyayasetu/terraform-aws`. Never edit customer state to fix a package error.

After installing dependencies, run
`npx vitest run __tests__/*type3* __tests__/*aws*`.
The AWS authentication regression uses synthetic EC2 metadata and verifies
two successive session tokens. Before rolling out, use a disposable AWS firm
to verify delivery, startup, real inference and voice. Check that the console
shows the EC2 type, memory, vCPU count, region and EBS size.

Publish the worker and central console together with the updated startup
template. Existing EC2 hosts ignore user-data changes. A Terraform retry
alone will not rerun cloud-init. On a failed host, preserve the data volumes,
inspect /var/log/nyayasetu-startup.log, and verify the deployed application
and engine versions. For an AI failure check the instance role, automatic
federation, configured model and region. Do not inject permanent credentials
or force a finished stage. Keep the authorization stack until cleanup succeeds.
