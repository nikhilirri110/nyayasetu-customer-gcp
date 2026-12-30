# Type 3 in the customer's own GCP project

## Client-managed runtime identity

New customer-owned GCP onboarding in the console uses a client-managed VM
service account. The client retains control of IAM. Terraform creates the VM,
disk and firewall rules, and uses the existing secret and runtime account.
It does not create service accounts, change IAM policies or enable APIs in this
mode. Existing records without a runtime account retain the original behavior
described below. Do not switch an existing record by editing its metadata.

Before verification, the client administrator should:

1. Enable Compute Engine, Secret Manager, IAM, IAM Credentials, Service Usage,
   Cloud Resource Manager and Vertex AI APIs. Approve the network, firewall
   and public IP configuration used by the Terraform module.
2. Create `ns-deployer@PROJECT_ID.iam.gserviceaccount.com`. Set its description
   to `Nyaya Setu deployment identity (authorised region REGION, zone ZONE)`
   using the approved placement. Grant the worker
   `ns-type3-worker@main-i59jif.iam.gserviceaccount.com` Service Account Token
   Creator on **ns-deployer only**.
3. Grant ns-deployer the Compute and lookup permissions needed by the module
   and Service Usage get/list and project get. It needs service account get on
   itself and the runtime account. Grant Service Account User on the runtime
   account to ns-deployer so it can attach the account to the VM. No project IAM
   write permission is needed.
4. Create a separate runtime service account and grant it Vertex AI User
   (`roles/aiplatform.user`) on the project.
5. Create the secret named `FIRM_ADDRESS-base-env`, where FIRM_ADDRESS is the
   console's firm address. Grant the runtime account Secret Manager Secret
   Accessor on this secret. Grant ns-deployer secret metadata get, version get
   and version add on this secret. The worker uploads the configured environment
   if no enabled latest version exists. The client can also populate it first.
6. Enter the project, approved region and zone, and runtime account email in
   the console. Verify GCP access before building.

Verification tests the deployment identity on the project, runtime account and
secret. It checks that the runtime account exists and is enabled. It cannot
prove the runtime account's Vertex AI or secret access without additional
access, so the client must verify those grants. Runtime access is exercised
during application startup.

Destroy removes Terraform-owned compute resources and leaves the client-owned
secret and runtime account in place. Apply client retention and deletion
policies to those resources separately.

### Environment file upload

Upload the approved customer `.env` (up to 64 KiB) before clicking **Verify GCP
access**, or use a configuration already stored for the customer. The console
creates `ns-customer-PROJECT_ID-base-env` in the operator's source project.
It never overwrites an existing source or merges missing values from the
operator's main environment. **Remove file** clears the browser selection, not
the saved secret. A successful upload refreshes an existing access check, or
prompts you to verify. Resolve any errors before building.

If the client's `FIRM_ADDRESS-base-env` has an enabled latest version, the
worker checks its metadata and uses that version unchanged. No central source
secret is required in that case, and a newly uploaded central source is not
copied. Otherwise the worker needs permission to read the customer source and
add a version in the client project. Upload and access verification check
configuration availability, not every provider credential. Missing values
are not inherited; app defaults apply where defined, and required credentials
or model settings may fail startup or individual features.

### Email or download the customer setup guide

In **Onboard a firm**, select **Its own VM → GCP → Customer-owned GCP**.
Enter the firm name and address, project ID, separate client-managed VM account,
region/zone, machine size and disk. Enter the authorized customer's GCP
administrator email and select **Email setup document**. **Download setup
document** works without email. The personalized Word guide lists the seven
required APIs, the two service accounts, scoped permissions and the existing
firm environment secret. It does not direct the new client-managed deployment
to the legacy setup script or ask for IAM policy writes.

Email acceptance does not verify access or start provisioning. The customer
administrator must complete setup; **Verify GCP access** must still confirm all
required APIs and permission groups before the build may begin.

The console uses the existing PocketBase SMTP mailer and bounce/complaint
suppression list. Set the existing `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`,
`SMTP_PASSWORD`, `SMTP_TLS` and `SMTP_SENDER_ADDRESS` as appropriate for the
provider. Rebuild and deploy **both** the console app and PocketBase images
together; the new attachment endpoint fails closed on older mail hooks.
Set `TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL` to the actual Terraform worker identity
if different from the documented default. The guide never contains credentials
or environment secret contents. The first-admin invitation is unchanged.

Test with an operator-controlled mailbox before customer use. SMTP acceptance
does not guarantee inbox delivery. If sending fails, retry or download the
document and send it through your approved channel.

## Legacy deployment model

Type 3 already gives one firm a dedicated VM. This document covers the second
option on the same form: the VM can live in the **customer's** Google Cloud
project instead of the Nyaya Setu project. Google bills the customer. They keep
control of the project, and can revoke Nyaya Setu's access at any time without
asking anyone.

Nothing here changes the managed option, Type 1, or Type 2. A firm record with no
`deployment_ownership` is, and stays, Nyaya Setu managed.

## 1. The two owners

| | Nyaya Setu managed GCP | Customer-owned GCP |
|---|---|---|
| Project | `main-i59jif` | the customer's project |
| Who pays Google | Nyaya Setu | the customer |
| Who Terraform acts as | the worker's own identity | the customer's deployment service account, impersonated |
| Who can stop a deployment | Nyaya Setu | the customer, by removing one IAM grant |
| Terraform state | central bucket, `nyayasetu/type3/<firm id>` | same bucket, same prefix |
| Credentials | none (attached identity) | none (short-lived impersonated tokens) |

Both write state to the same central bucket, and both use a prefix derived from
the PocketBase firm id. That is why destroy always finds the right state and can
never touch another firm or the Nyaya Setu infrastructure.

## 2. How a customer-owned deployment works

```text
console (browser)
  |  POST /api/console/type3/verify        signed HMAC request
  v
console server  -------------------------->  Terraform worker (private network)
  |   stores identifiers only                     |
  |                                               | 1. impersonate the customer SA
  |                                               |    (IAM Credentials)
  |                                               | 2. read the project, the SA,
  |                                               |    permissions and APIs
  |                                               v
  |                                            Google Cloud (customer project)
  |
  |  POST /api/console/firms (ownership=customer)
  |     - re-runs the same check server-side
  |     - only then creates the firm and the job
  v
PocketBase ns_jobs  --- polled by --->  Terraform worker
                                          |
                                          | terraform init  (central bucket)
                                          | terraform apply (customer project,
                                          |   provider impersonates the SA)
                                          | secret upload, VM start, health check
                                          v
                                       customer project: VM, disk, firewall,
                                       VM service account, base.env secret
```

The worker is the only component that can prove access, because it holds the
identity that impersonates the customer account. The console never sees a token:
it gets back a report of named checks.

The Terraform provider does the impersonation itself
(`impersonate_service_account`), so it refreshes short-lived tokens for the whole
run. No access token is ever written into a variable, a plan, or state.

## 3. Trust boundary

| Grant | Scope | Why |
|---|---|---|
| `roles/iam.serviceAccountTokenCreator` for `ns-type3-worker@main-i59jif.iam.gserviceaccount.com` | **only** the customer deployment service account | lets the worker mint a token for that one account |
| the six custom roles below | the customer project, five condition-restricted and one scoped to this project's IAM policy | lets that account build the VM and give each firm VM its Vertex AI role |

There is no key file, no JSON credential, no long-lived token, and no
Owner/Editor grant. One role is broader than the rest and is called out below:
`nsCustomerIamBindings` can change this project's IAM policy, because the
deployment must give each firm's own VM identity `roles/aiplatform.user`.
Removing the token-creator binding is the customer's off switch: the next
verify, deploy, or destroy fails with `impersonation_denied`. Removing
`nsCustomerIamBindings` after the first deployment is the way to shrink the
grant to "cannot change IAM any more"; later deployments then need the VM role
granted by hand.

Inside the customer project the deployment account is not given the state
bucket, because it never touches it. State is written by the worker with its own
identity.

## 4. What is stored, and what is not

In `ns_firms`, for a customer-owned firm:

| Field | Example | Secret? |
|---|---|---|
| `deployment_ownership` | `customer` | no |
| `gcp_project_id` | `medha-law-prod` | no |
| `customer_service_account_email` | `ns-deployer@medha-law-prod.iam.gserviceaccount.com` | no, an identifier |
| `gcp_region`, `gcp_zone` | `asia-south1`, `asia-south1-a` | no |
| `customer_access_status` | `verified` | no |
| `customer_access_checked_at`, `checked_by` | timestamp, console admin email | no |
| `customer_access_detail` | `impersonation,project,service_account,placement,permissions,apis` | no |

Never stored, anywhere: tokens, key files, key material, secret payloads. The
`base.env` payload is streamed in memory from the source secret to the firm's
secret, exactly as for managed deployments.

Each job also records `deployment_ownership`. That copy is **not** trusted: the
worker re-reads the firm and rejects a job whose copy disagrees.

## 5. Prerequisites

The customer needs:

- a Google Cloud project with billing enabled;
- someone who can grant IAM there (Project Owner, or
  `resourcemanager.projects.setIamPolicy` plus `iam.roles.create`);
- the `gcloud` CLI, signed in to that project;
- an organisation policy that allows a principal from another organisation
  (`main-i59jif`) to be granted a role. Most orgs allow this; if
  `constraints/iam.allowedPolicyMemberDomains` blocks it, the customer must
  allowlist `gserviceaccount.com` or run the deployment in an organisation that
  does.

Nyaya Setu needs:

- the worker running with its attached identity (`ns-type3-worker@main-i59jif`);
- `TYPE3_WORKER_URL` and `TYPE3_WORKER_KEY` set on the console, matching the
  worker's key.

## 6. Step 1: the customer prepares their project

Run once, from this repository, signed in to the customer's project:

```sh
cd deploy/nyayasetu/customer-gcp
gcloud config set project medha-law-prod
gcloud auth login

# see every change first
./setup-customer-project.sh --project medha-law-prod --region asia-south1 --zone asia-south1-a --dry-run

# then apply it
./setup-customer-project.sh --project medha-law-prod --region asia-south1 --zone asia-south1-a
```

It prints, at the end, the four values to paste into the console. It is
idempotent: running it again changes nothing that already matches.

What it does, and only this:

1. Enables `compute`, `secretmanager`, `iam`, `iamcredentials`, `serviceusage`
   and `cloudresourcemanager` on the customer project.
2. Creates one service account (`ns-deployer@<project>.iam.gserviceaccount.com`)
   whose description records the authorised region and zone:
   `Nyaya Setu deployment identity (authorised region asia-south1, zone asia-south1-a)`.
3. Creates six project roles on a dedicated project. Fresh setup grants project-wide compute, secret, service account and IAM authority. A description-based placement check does not restrict cloud IAM. Obtain explicit approval. The update-only mode preserves existing conditional bindings.
4. Allows the operator worker to impersonate the deployment account. Never provide a JSON key.
5. In the operator project, prepare the exact customer-specific source secret before verification. See [recovery and rollout](../CUSTOMER-GCP-RECOVERY.md).

## 7. Step 2: point the console at the worker

On the console host, in `/opt/nyayasetu/console/.env`:

```sh
TYPE3_WORKER_URL=http://ns-console-terraform-worker:8798
TYPE3_WORKER_KEY=<the same value the worker uses>
```

`TYPE3_WORKER_URL` already defaults to that value in `console.compose.yml`, so
only the key is usually needed. The key must be at least 32 characters and must
equal the worker's `TYPE3_WORKER_KEY`. Without both, the console answers the
verify request with 503 and a sentence saying so; it never queues a deployment
on an unverified project.

The console joins the `ns-console-type3` network, which the worker also joins.
Both are private; nothing is published to the host.

Restart the console app after changing the file:

```sh
cd /opt/nyayasetu/console
docker compose -p ns-console -f console.compose.yml up -d app
```

## 8. Step 3: onboard the firm

Console, **Onboard a firm**:

1. Firm name and address.
2. Where it runs: **Its own VM**.
3. Infrastructure ownership: **Customer-owned GCP**.
4. Project ID, deployment service account, region, zone. The list offers
   Mumbai, Delhi, Singapore, Iowa and Belgium; the zone list follows the region,
   so a mismatched pair cannot be entered.
5. **Verify GCP access**. Each check is shown with its own result:
   impersonation, project, service account, region and zone, permissions, APIs.
6. Machine size and disk.
7. First admin, license, submit.

The submit button stays disabled until the check passes. Editing any customer
field clears the result, so a stale pass cannot be reused.

On submit the server runs the same check again and only then creates the firm.
The form's word is never trusted.

## 9. Step 4: watch it

The firm page shows the ownership, the project, the deployment identity and the
access verdict, then the usual phases:

| Phase | What is happening |
|---|---|
| `queued` | waiting for the worker |
| `init` | Terraform initialised against this firm's state prefix |
| `plan` | bootstrap apply: secret container, VM service account, secret IAM |
| `secret_upload` | `base.env` copied from the source secret into the firm's secret |
| `vm_starting`, `readiness` | VM created; the app builds and starts (20 to 45 minutes) |
| `complete` | the firm URL answers |

The same job kinds, phases, and error codes apply to both owners.

## 10. Re-checking access later

On the firm page, **Check access** runs the same verification and records the
result. A failure marks `customer_access_status` as `failed` and says why. A
retry of a failed deployment re-checks access first, so the administrator gets
the reason instead of a Terraform timeout.

## 11. Removing a customer-owned firm

**Remove firm** requires the exact slug and queues destruction of the dedicated deployment.
Maintain customer grants until completion. Cleanup checks the target resources and state before
deleting the linked console record, jobs and events. External backups, audit trails and provider
retention windows are separate. Shared customer setup is not deleted.

## 12. Deploying the worker

Use the central console environment instructions in [the current release guide](../CUSTOMER-GCP-RECOVERY.md). Use a reviewed release tag in the repository accessible to the VM.

## 13. Billing and cost

The customer pays for:

- the VM (`e2-standard-4` is the default: about $100 to $130 a month if left on,
  less with sustained use);
- the 50 GB boot disk (about $4 a month);
- egress, which is small for a web app;
- Secret Manager versions (a few cents);
- anything the firm's own AI usage calls, if the project is the one billed.

The customer is **not** billed for the Terraform state bucket; that stays in the
Nyaya Setu project. The Nyaya Setu license price does not change with ownership,
because the only thing Nyaya Setu stops paying for is the compute.

The customer can put a budget and alerts on the project; nothing in this flow
requires it, but it is the usual next request.

## 14. Troubleshooting

| What you see | Cause | Fix |
|---|---|---|
| `Access checks need the Terraform worker` | `TYPE3_WORKER_URL` unset on the console | set it, restart the app |
| `The console and worker keys do not match` | `TYPE3_WORKER_KEY` differs | make them equal, restart both |
| `impersonation` check fails, "Grant the ... Token Creator role" | the token-creator binding is missing or was removed | re-run the setup script, or re-add the binding |
| `placement` check fails | the console region/zone differs from the authorised one | use the authorised pair, or re-run the setup script |
| `permissions` check fails, lists names | a role or its condition is missing/too narrow | re-run the setup script; review the binding conditions |
| `apis` check fails | an API is disabled | enable the named APIs |
| `customer_iam_not_verified` in a job | the firm was created before this feature, or access failed | press **Check access**, then retry |
| `impersonation_denied` during a job | the customer removed the grant | they re-grant, then retry |
| `customer_project_not_found` | wrong project ID, or the account cannot see it | check the ID and the project's status |
| Terraform answers 403 on a zone | deployment zone differs from the authorised zone | choose the authorised zone |
| Verify passes, Terraform 403 on `iam.serviceAccounts.actAs` | the VM account condition is too narrow | re-run the setup script |
| 403 mentioning `allowedPolicyMemberDomains` | org policy blocks external principals | the customer allowlists the worker's domain |

Every failure is reduced to a safe error code in the job record; no Google
response body, token, or payload is stored.

## 15. Security review

- **No long-lived credentials.** Impersonation mints tokens valid for at most an
  hour, cached only in the worker's memory. No key JSON is created, uploaded, or
  accepted anywhere: the schemas reject unknown fields, so a key pasted into the
  form is a validation error.
- **No credentials in state or records.** Terraform's provider obtains tokens by
  impersonation and does not write them; the backend still uses the worker's own
  ADC for the central bucket.
- **No Owner/Editor.** Six custom roles, five condition-restricted to `ns-*`
  resources, the authorised zone, `*-base-env` secrets and the default network;
  the sixth can only change this project's IAM policy, which is how each firm VM
  gets `roles/aiplatform.user`. That one is a real expansion of trust: a
  compromised deployment identity could grant itself more. Remove its binding
  once the firms you need exist, and grant the VM role yourself afterwards.
- **Customer-controlled off switch.** Removing one binding stops all Nyaya Setu
  access, and destroy fails closed rather than deleting the wrong thing.
- **Cannot operate Nyaya Setu infrastructure.** A customer record naming
  `main-i59jif` is rejected at the schema, the console, the worker route, and
  the worker's firm check.
- **Firm isolation.** State prefix is derived from the firm id; destroy
  re-verifies the job, the firm and the project before initialising.
- **Server-side truth.** The console re-runs the check before creating the firm;
  the worker re-checks the firm before every run and refuses a job whose
  ownership copy disagrees.
- **Rejected, not ignored.** The verify endpoint accepts exactly four identifier
  fields and rejects anything else, so a caller cannot smuggle a scope, a token,
  or a command through it.

## 16. What is not done here

- No live customer project was created or changed while building this. The
  scripts, the Terraform changes, and the worker were tested offline with mocked
  Google endpoints. A green test suite is not proof that Google accepts the
  grants; section 12 step 7 is the step that proves it.
- The worker host, the state bucket, the source secret and its version, the
  worker's own custom roles, and the console env are all operator tasks.
- A customer's own domain (instead of `sslip.io`) is not part of this flow.
- Deleting the six custom roles after a destroy is manual.

## 17. Files that make this work

| File | Role |
|---|---|
| `lib/os/type3-deployment.ts` | schemas for both owners; rejects the managed project, mismatched accounts and credentials |
| `lib/os/type3-onboard.ts` | firm fields for a Type 3 record; access gate |
| `lib/os/type3-verify.ts` | signs the verify request and turns the worker's report into a sentence |
| `lib/os/type3-access.ts` | the report types, shared by server and form |
| `lib/os/type3-jobs.ts` | queues jobs with the non-authoritative owner copy |
| `app/api/console/type3/verify/route.ts` | the Verify GCP access endpoint |
| `app/api/console/firms/route.ts` | onboard: server-side check before create |
| `app/api/console/firms/[sub]/[action]/route.ts` | `verify-access`, and re-check on retry |
| `components/os/console/onboard.tsx` | ownership choice and the gated form |
| `components/os/console/firm.tsx` | ownership, access verdict, Check access, destroy wording |
| `deploy/nyayasetu/terraform-worker/config.mjs` | ownership-aware firm/job verification |
| `deploy/nyayasetu/terraform-worker/gcp-auth.mjs` | short-lived impersonated tokens |
| `deploy/nyayasetu/terraform-worker/gcp-verify.mjs` | the six checks |
| `deploy/nyayasetu/terraform-worker/terraform.mjs` | target project, identity, pre-flight |
| `deploy/nyayasetu/terraform-worker/server.mjs` | signed `POST /verify` |
| `deploy/nyayasetu/terraform/main.tf`, `variables.tf` | provider impersonation, ownership label |
| `infra/v5/pocketbase/pb_migrations/1790003300_nyayasetu_type3_customer.js` | the new fields, backfilled |
| `deploy/nyayasetu/customer-gcp/setup-customer-project.sh` | the customer's one command |
