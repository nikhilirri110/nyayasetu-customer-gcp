# AWS customer approval and optional company-managed Gemini

Use this flow for **new firms**. An existing broker stack stays on its original path. Never replace it in place. The customer pays for EC2, EBS, public addresses and AWS Secrets Manager. The configured AI account pays for model requests. The role grants standing access until the customer revokes it. Expiration only closes the authorization request. The console offers manual CloudFormation authorization (no approval email) and the existing email-link path. Both use the same approval-specific role and verification.

## Default: customer-owned application environment

For new direct AWS firms, set no `TYPE3_AWS_AI_POOL`, `TYPE3_AWS_AI_EMAIL`,
`TYPE3_AWS_GOOGLE_SUBJECT` or `TYPE3_AWS_AI_ENV` on a clean test console.
The central GCE VM must still use its dedicated worker service account and
cloud-platform scope. The console obtains the numeric Google subject from the
trusted GCE metadata identity endpoint and checks its service account email
against `TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL`. No AI pool is needed for
Google-to-AWS authorization; the AWS CloudFormation deployment role keeps the
same subject and approval-specific audience restrictions. A subject override
is supported for existing installations.

1. Keep existing HTTPS, HMAC, PocketBase and GCS state configuration. Enable
   SMTP for optional authorization emails; manual template authorization
   continues to work without SMTP. Set `TYPE3_GIT_REF` to a public reviewed release.
2. After customer approval, verify the deployment role and public subnet.
   Upload an approved customer application `.env` in the console. This is
   required in customer mode; there is no production/managed fallback.
3. The worker writes exactly those bytes to `ns-FIRM_ID-base-env` in the
   approved AWS account, capped at 64 KiB. Existing secrets are not overwritten.
   Verify again; Terraform adopts only ownership-verified secret metadata.
4. Configure the actual LLM provider, model variables, API credentials and
   customer SMTP in that file. No Google pool, provider, or central AI source is
   used. Test the application with the customer's selected AI provider.
5. Voice is off by default for new customer-mode approvals. To enable it, or
   to use Google-backed Gemini/transcription, supply your own approved Google
   credentials in the uploaded file as a plain single-line
   `NS_CUSTOMER_GOOGLE_CREDENTIALS_B64` value (base64 of the customer credential
   JSON). Prefer a customer-managed AWS external-account federation
   configuration; use a service account key only if the customer explicitly
   permits and secures it. The VM writes the credential file locally with
   mode 0600; it is never passed in Terraform variables, cloud-init metadata
   or console records. Set the matching project, model and location variables.
   Without Google credentials, disable voice and do not choose Google-powered
   application or transcription features. The worker requires startup
   completion, but does not require voice readiness when the license disables it.
6. Existing direct approvals and firms are treated as managed Gemini unless
   explicitly created in customer mode. Keep managed configuration available
   for any such firms, including removal of their federation providers.
   Do not change stored AI mode or remove credentials from a running firm to
   switch it in place. Avoid removing managed configuration from consoles
   that still own managed Gemini firms; use a fresh test console for the
   customer-only path.

Update both app and PocketBase images, including
`1790003900_aws_ai_mode.js`, and the Terraform worker. Run
`check-config.sh /opt/nyayasetu/console/.env --aws` (or `--aws-manual`).
The GitHub release must be readable by the customer's instance.

## Managed Google authentication (without changing customer LLM settings)

Use this operator-configured mode when customers supply their own complete
application `.env`, but NyayaSetu provides the Google identity for Voice and
Google-backed transcription. This is distinct from the full managed Gemini
mode described below. Run `deploy/nyayasetu/setup-managed-aws.sh` as an
authorized Google Cloud administrator with `AI_PROJECT` and `WORKER_EMAIL`
set. Use a dedicated billed AI project, not broad administrator access for the
runtime service account. Set the script's pool and email output in the central
console `.env`, together with `TYPE3_AWS_AI_MODE=managed_google`. The numeric
Google subject may remain unset (GCE metadata discovery); the managed source
secret `TYPE3_AWS_AI_ENV` is not required for this mode.

Rebuild console and worker from the published Git ref. New email or manual
approvals are pinned to this mode; the worker checks the pool and requires the
customer upload before provisioning. Each approved AWS runtime role is bound
to its own federation provider; on cleanup the matching provider is removed.
The uploaded bytes are unchanged (including LLM provider and SMTP). The boot
script installs keyless federation metadata and the Voice gateway/app use the
managed Google project. Include valid Voice model and location settings in the
customer `.env`; the managed project pays for Google calls, so use project-level
billing monitoring and quotas. No customer JSON key or central secret is copied.
If the customer selects Gemini for chat, its `GEMINI_PROJECT` must also be
accessible to the managed service account. Voice uses the managed project even
when chat uses a non-Google provider. Voice remains optional in the license.

Existing customer or managed Gemini approvals/records keep their pinned mode;
retry alone does not migrate an existing customer-mode EC2 boot script. Start
with a new approval for a disposable test firm; preserve the environment file
and clean up only after no job is running and the owner confirms it is safe.

## Optional operator-managed Gemini

The remainder of the guide applies when you intentionally opt into managed
Gemini by setting both `TYPE3_AWS_AI_POOL` and `TYPE3_AWS_AI_EMAIL`. Use the
dedicated source secret described below. A partial managed configuration is
rejected rather than silently changing the provider.

## Operator setup, once

1. Publish this branch or a reviewed tag to the configured public repository. EC2 clones it at first boot. Confirm the source is readable without an operator Git credential. Point TYPE3_GIT_REF at that release. Keep the central state bucket and console keys unchanged.
2. Use a dedicated operator AI project with billing and quota alerts. Use an isolated worker VM identity. Anyone able to request Google identity tokens as this worker can use its AWS delegation. Restrict who can access that VM, its metadata server and the worker's impersonation permissions. Do not grant Owner.
3. Review deploy/nyayasetu/setup-managed-aws.sh. From the checked-out release in Google Cloud Shell, set these two variables and run the script. It creates the dedicated pool, prediction account, custom roles and grants. Reserve that pool exclusively for this worker.

    export AI_PROJECT=your-operator-ai-project
    export WORKER_EMAIL=your-console-worker@your-project.iam.gserviceaccount.com
    bash deploy/nyayasetu/setup-managed-aws.sh

4. For managed mode, copy the printed settings into /opt/nyayasetu/console/.env. Confirm the Google subject matches the numeric unique ID of the service account attached to the console VM. Verify the worker can get the pool and create, inspect and delete providers there. Each direct firm gets one provider tied to its specific EC2 role. All use the operator prediction service account. This does not impose a hard per-firm Google spending limit.
5. Keep TYPE3_SOURCE_BASE_ENV_SECRET or set TYPE3_AWS_AI_ENV to a worker-readable projects/PROJECT/secrets/NAME/versions/latest reference. Set LLM_PROVIDER=gemini, GEMINI_PROJECT to the AI project, GEMINI_LOCATION and MODEL_CHAT to a supported combination, and supply the planner, drafting, review, council, council alternate, fast, reader, allowed models and voice settings. Use plain unquoted values. Confirm model availability in that location. The default filter omits SMTP, third-party API tokens, backup keys and cloud keys. Arrange customer mail delivery separately or use a dedicated tenant environment for the test.
6. Only for the authorized single-account test, TYPE3_AWS_FULL_ENV_ACCOUNT can equal the 12-digit test account. This sends **every value** in the configured source secret to that account's Secrets Manager for each new firm there. Use a dedicated, reviewed source. Never enable it for an unrelated customer. Do not place console secrets in that source. Newly created AWS secrets are initialized once. Editing the source does not rotate existing instances.
7. Manual AWS authorization does not need SMTP. For the optional email authorization path, the same PocketBase mail service as the customer-owned GCP setup guide handles delivery and suppression. Set console SMTP_HOST, SMTP_PORT, SMTP_SENDER_ADDRESS and the appropriate SMTP_USERNAME and SMTP_PASSWORD. Set SMTP_TLS=true for implicit TLS or false for STARTTLS. SMTP may still be needed for first-admin invitations and application email independent of AWS approval. APP_URL is derived from CONSOLE_DOMAIN. The public /api/aws/authorize endpoint must be reachable over HTTPS for the private review/download link. Redact query strings in access logs. Treat authorization URLs like private mail.
8. Optional quick create: publish **public/nyayasetu-aws-direct.yaml** to a versioned, customer-readable S3 URL. Set TYPE3_AWS_TEMPLATE_URL to https://BUCKET.s3.REGION.amazonaws.com/KEY. Prefer a pinned object version with restricted write access. Without an S3 URL, customers download a prefilled template from the review page and upload it to CloudFormation. No operator AWS broker account is needed.
9. Back up PocketBase and wait for active jobs to finish. Use the normal release process to build and update console and worker, including the PocketBase image with migrations 1790003700_aws_approvals.js and 1790003800_aws_direct_env.js. From a clean checkout on the console VM:

    cd /opt/nyayasetu/src
    export NS_HOME=/opt/nyayasetu
    git rev-parse --short=12 HEAD > .ns-version
    chmod +x deploy/nyayasetu/ns
    ./deploy/nyayasetu/ns build

   Set NS_VERSION in /opt/nyayasetu/console/.env to the exact contents of .ns-version before starting the console. Never delete volumes for an upgrade.

    ./deploy/nyayasetu/ns console-up
    docker compose --env-file /opt/nyayasetu/console/.env -f deploy/nyayasetu/terraform-worker/compose.yml up -d --build
    docker ps --format 'table {{.Names}}\t{{.Status}}'

## Optional customer environment file

1. Complete AWS authorization and verify access in the onboarding form. The file input becomes enabled for that approved account and region. Choose a customer-specific `.env` and click **Upload environment**. The combined customer file, filtered managed AI settings and optional per-firm mail relay settings must fit the AWS Secrets Manager 64 KiB limit.
2. The admin-authenticated console forwards the upload over the private, signed worker endpoint. The worker obtains temporary AWS credentials for the exact approval-specific role and atomically creates `ns-FIRM_ID-base-env` **in the customer's account and selected region** with AWS-managed encryption and required ownership tags. No customer environment values are stored in GCP Secret Manager, PocketBase, Terraform state or logs. No new GCP project or source-secret setting is needed. The worker still reads the existing managed Gemini source for filtered AI settings; those values remain authoritative. The worker writes a mode-0600 temporary file on its tmpfs, deletes it after upload, and clears its byte buffers.
3. Existing AWS secrets are never overwritten by the upload form. It reports a conflict; remove the selected file to use the existing approved upload, or arrange a customer-authorized rotation. The form refreshes access verification and unlocks deployment only after a pending file has been uploaded or removed.
4. The provisioning job validates the exact secret name, ARN, account, region, tags and approval marker, then imports **only resource metadata** into Terraform under its usual job lease. It skips writing a new value when the AWS secret already has an AWSCURRENT version. A confirmed upload is recorded as a boolean only; if its secret is subsequently missing or uninitialized, the new job fails closed rather than silently deploying defaults. With no upload, the existing managed default flow is unchanged.
5. The EC2 instance's scoped runtime role reads the final secret on boot, as before. The updated direct CloudFormation template removes GetSecretValue from the deployment role (existing stacks need a reviewed template update for that IAM improvement). VM administration and the ability to pass the runtime role still require trust; this design is not a zero-access service. Keep the central console behind HTTPS and the worker on the same isolated internal network; if separated across hosts, use authenticated encrypted transport.
6. Before deploying, review the file for customer-only values: no operator credentials or static AWS keys. Use the existing managed federation. Customer AWS administrators can audit access and rotate credentials through their authorized process. The upload creates a billable AWS secret before VM creation; if onboarding is abandoned, the customer should review and delete that unused firm secret (and authorization stack) after confirming no deployment uses it. Do not force-delete a live secret.

The legacy AWS broker and GCP uploads retain their existing source-secret paths.

## Customer steps

1. In the central console enter firm name, slug, first admin, license, AWS account, region, machine and disk. Select **Its own VM → AWS**. Choose either manual authorization (no AWS administrator email) or email authorization. Both require the configured Google subject, managed AI pool, prediction account, HTTPS URL and valid optional template URL. Complete the operator setup, then use `bash deploy/nyayasetu/terraform-worker/check-config.sh /opt/nyayasetu/console/.env --aws-manual` for manual approval or `--aws` for email approval. Restart the console and worker with the reviewed settings.
2. **Manual (no SMTP):** click **Generate AWS authorization template**. The admin receives a private, 24-hour review link and a **Download prefilled CloudFormation template** link. Share the template or review link privately with the customer AWS administrator; no email is sent by the console. Review account, region, size and requested permissions. In the customer's account and approved region, create a CloudFormation stack named `NyayaSetu-APPROVAL_ID` using the downloaded YAML (or the review page's quick create). Keep parameter defaults, acknowledge named IAM, and wait for CREATE_COMPLETE. Return to the onboarding form and explicitly click **Verify AWS access**. A download or link click alone cannot authorize deployment. The form preserves the approval ID and method in session storage, not the private link; after a refresh use the already-downloaded template or generate a new request and clean up unused stacks.
3. **Optional email:** enter the AWS administrator's email and click **Send AWS authorization request**. If mail delivery fails, retry or use manual authorization. The recipient opens the private review link within 24 hours, reviews the details and follows **Continue to AWS** to create the same stack. Keep the onboarding page open; it retries the role check every 20 seconds. Stopping verification does not revoke any created role or delete the stack. The customer should remove unused approval stacks.
4. Review the discovered public subnet and verify access again if changing it. Only after **Access verified**, optionally upload the customer environment file as described above. Click **Deploy firm** once. The server rechecks the connection and approved configuration before queueing Terraform. Approval does not preflight all AWS policy decisions. Monitor the job, test first-administrator sign-in/invitation (mail may need separate setup) and ask a real agent a test question. The managed startup probe makes a small billable Gemini request. Voice readiness checks credentials separately.

## Pilot and cleanup

Use an isolated test AWS account first. The template allows regional creation and address association, regional EC2 reads, tagged instance termination and scoped role and secret operations. Review service control policies, quotas, AWS billing, internet egress and public HTTP/HTTPS before approval. Validate two different customers cannot use one another's trust, state, or secrets. Test removal in the console **before** deleting the authorization stack. Check EC2, Elastic IP, security group, instance profile and federation provider cleanup. AWS Secrets Manager retains deleted secrets for seven days. Existing STS sessions can continue until expiration. The customer controls the CloudFormation stack and can revoke the trust. Revocation alone does not clean up resources.

If the worker reports a failure, inspect its job phase and /var/log/nyayasetu-startup.log through an authorized management connection. Do not paste tokens, raw .env values, or invitation links in support logs. Restoring an earlier release does not undo cloud resources. Keep the direct worker available for cleanup of direct deployments.
