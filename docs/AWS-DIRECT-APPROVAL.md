# AWS customer approval and company-managed Gemini

Use this flow for **new firms**. An existing broker stack stays on its original path. Never replace it in place. The customer pays for EC2, EBS, public addresses and AWS Secrets Manager. The operator pays for Vertex requests. The role grants standing access until the customer revokes it. Expiration only closes the invitation.

## Operator setup, once

1. Publish this branch or a reviewed tag to the configured public repository. EC2 clones it at first boot. Confirm the source is readable without an operator Git credential. Point TYPE3_GIT_REF at that release. Keep the central state bucket and console keys unchanged.
2. Use a dedicated operator AI project with billing and quota alerts. Use an isolated worker VM identity. Anyone able to request Google identity tokens as this worker can use its AWS delegation. Restrict who can access that VM, its metadata server and the worker's impersonation permissions. Do not grant Owner.
3. Review deploy/nyayasetu/setup-managed-aws.sh. From the checked-out release in Google Cloud Shell, set these two variables and run the script. It creates the dedicated pool, prediction account, custom roles and grants. Reserve that pool exclusively for this worker.

    export AI_PROJECT=your-operator-ai-project
    export WORKER_EMAIL=your-console-worker@your-project.iam.gserviceaccount.com
    bash deploy/nyayasetu/setup-managed-aws.sh

4. Copy the three printed settings into /opt/nyayasetu/console/.env. Confirm the Google subject matches the numeric unique ID of the service account attached to the console VM. Verify the worker can get the pool and create, inspect and delete providers there. Each direct firm gets one provider tied to its specific EC2 role. All use the operator prediction service account. This does not impose a hard per-firm Google spending limit.
5. Keep TYPE3_SOURCE_BASE_ENV_SECRET or set TYPE3_AWS_AI_ENV to a worker-readable projects/PROJECT/secrets/NAME/versions/latest reference. Set LLM_PROVIDER=gemini, GEMINI_PROJECT to the AI project, GEMINI_LOCATION and MODEL_CHAT to a supported combination, and supply the planner, drafting, review, council, council alternate, fast, reader, allowed models and voice settings. Use plain unquoted values. Confirm model availability in that location. The default filter omits SMTP, third-party API tokens, backup keys and cloud keys. Arrange customer mail delivery separately or use a dedicated tenant environment for the test.
6. Only for the authorized single-account test, TYPE3_AWS_FULL_ENV_ACCOUNT can equal the 12-digit test account. This sends **every value** in the configured source secret to that account's Secrets Manager for each new firm there. Use a dedicated, reviewed source. Never enable it for an unrelated customer. Do not place console secrets in that source. Newly created AWS secrets are initialized once. Editing the source does not rotate existing instances.
7. AWS authorization email uses the same PocketBase mail service as the customer-owned GCP setup guide, including SMTP and email-suppression settings. Set console SMTP_HOST, SMTP_PORT, SMTP_SENDER_ADDRESS and the appropriate SMTP_USERNAME and SMTP_PASSWORD. Set SMTP_TLS=true for implicit TLS or false for STARTTLS. APP_URL is derived from CONSOLE_DOMAIN. The public /api/aws/authorize endpoint must be reachable over HTTPS. Redact query strings in access logs. Treat invitation URLs like private mail.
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

1. In the central console enter firm name, slug, first admin, license, AWS account, region, machine and disk. Select Its own VM and AWS. Enter the AWS administrator's email, which may differ from the first app administrator. Click **Send AWS authorization request**. The section is always visible for AWS. If sending is disabled, it identifies missing or invalid direct approval settings (pool, prediction account, worker Google subject, HTTPS URL or optional template URL). Complete the operator setup, run `bash deploy/nyayasetu/terraform-worker/check-config.sh /opt/nyayasetu/console/.env --aws` and restart the console and worker with the reviewed settings. If mail delivery fails, the console displays the error and allows you to retry; no approval is claimed.
2. The recipient opens the review link within 24 hours. Check the account, region, requested size and template. Use **Continue to AWS**. With no S3 template, upload the downloaded YAML. Keep parameter defaults. Acknowledge named IAM creation and create the stack. Wait for CREATE_COMPLETE. The stack creates a deployment role and managed permissions boundary. It does not start EC2.
3. While the onboarding screen is open it retries the role check every 20 seconds. A link click is never treated as approval. Reenter the same settings in the same browser tab to resume polling. Stopping polling does not cancel a grant. The customer's AWS administrator should remove unused approval stacks.
4. Review the discovered public subnet and verify access again if changing it. Optionally upload the customer environment file as described above. Click **Deploy firm** once. The server rechecks the connection and approved configuration before queueing Terraform. Approval does not preflight all AWS policy decisions. Monitor the job, test the administrator invitation and ask a real agent a test question. The managed startup probe makes a small billable Gemini request. Voice readiness checks credentials separately.

## Pilot and cleanup

Use an isolated test AWS account first. The template allows regional creation and address association, regional EC2 reads, tagged instance termination and scoped role and secret operations. Review service control policies, quotas, AWS billing, internet egress and public HTTP/HTTPS before approval. Validate two different customers cannot use one another's trust, state, or secrets. Test removal in the console **before** deleting the authorization stack. Check EC2, Elastic IP, security group, instance profile and federation provider cleanup. AWS Secrets Manager retains deleted secrets for seven days. Existing STS sessions can continue until expiration. The customer controls the CloudFormation stack and can revoke the trust. Revocation alone does not clean up resources.

If the worker reports a failure, inspect its job phase and /var/log/nyayasetu-startup.log through an authorized management connection. Do not paste tokens, raw .env values, or invitation links in support logs. Restoring an earlier release does not undo cloud resources. Keep the direct worker available for cleanup of direct deployments.
