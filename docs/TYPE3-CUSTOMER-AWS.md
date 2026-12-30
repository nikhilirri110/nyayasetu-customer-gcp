# Customer-owned AWS Type 3

For new direct deployments, the default is now the customer's uploaded
application environment, not mandatory managed Gemini. See
[AWS direct approval](AWS-DIRECT-APPROVAL.md) for the email/manual authorization,
GCE worker identity detection, customer-mode upload and optional managed AI.
For automatic Voice authentication while preserving customer text-model settings,
use [managed Google authentication](AWS-DIRECT-APPROVAL.md#managed-google-authentication-without-changing-customer-llm-settings).
The legacy broker instructions below remain applicable to existing broker firms.


For a **new direct Google-to-AWS authorization** follow [AWS direct approval](AWS-DIRECT-APPROVAL.md). The broker steps below are the legacy path for existing stacks.

The console supports GCP as before and can select AWS for a customer-owned dedicated VM. The central console, worker, job database and Terraform state remain on the existing GCP deployment. Gemini and voice use Google APIs through per-customer Workload Identity Federation.

## Operator setup

1. Publish this branch to a repository readable by the firm VMs and set `TYPE3_GIT_REF` to the published branch or release tag. The AWS executor currently clones `https://github.com/nikhilirri110/nyayasetu-customer-gcp.git`.
2. Create an AWS broker IAM role in an operator-controlled account. Trust the attached GCP worker service account through the built-in Google federated principal. Restrict `accounts.google.com:sub` and `accounts.google.com:aud` to its numeric unique ID and `accounts.google.com:oaud` to `sts.amazonaws.com`. Grant only `sts:AssumeRole` on approved customer deployment role ARNs. Add customer grants as accounts are approved.
3. Set `TYPE3_AWS_BROKER_ROLE_ARN` in both the console and worker environments. Set `TYPE3_AWS_SOURCE_PROJECT` on the worker to the GCP project containing the customer configuration secrets. The worker needs secret accessor access to those specific secrets and GCP metadata identity access. Keep the existing GCS state bucket and worker signing key configuration.
4. Rebuild the worker and console and apply the PocketBase migration through the normal console release process. Confirm no jobs are running before upgrading the console.

## Per customer

1. Choose an AWS region, an existing VPC and a subnet with an active IPv4 internet gateway route. The deployment creates an Elastic IP, security group and EC2 instance. The subnet must permit outbound access to package repositories, GitHub, Google APIs and certificate services. Ports 80 and 443 are public.
2. In the console select **Its own VM**, then **AWS**. Copy the generated external ID and broker ARN. Download `nyayasetu-aws-customer.yaml`. The customer reviews and deploys the CloudFormation stack with those values and the selected region. A named IAM policy requires `CAPABILITY_NAMED_IAM`. Copy the output deployment role ARN into the form. The template grants regional EC2 management permissions and scoped IAM and secret permissions. Review it against the customer's security controls before use. The EC2 write permissions are broad within the region.
3. Configure a Google workload identity pool and AWS provider for that customer's account. Restrict the provider to the customer's Nyaya Setu VM roles (`ns-<15-character-firm-id>-vm`) and grant only the required Vertex AI permissions to a dedicated Google service account. Grant the matching federated principals `roles/iam.workloadIdentityUser` on that account. Review Google’s [AWS federation guide](https://cloud.google.com/iam/docs/workload-identity-federation-with-other-clouds). Generate an AWS credential configuration using `gcloud iam workload-identity-pools create-cred-config ... --aws --enable-imdsv2 --service-account=... --output-file=...`.
4. In the operator's source project create enabled Secret Manager secrets `ns-aws-ACCOUNT_ID-wif` containing the generated credential JSON and `ns-aws-ACCOUNT_ID-base-env` containing the approved application environment. Include the Google project and location, AI, mail and backup settings required by the existing deployment. Use per-customer values and protect the source secrets. Never put credentials in the console form.
5. Enter the account, role, region, VPC and subnet in the console. Verify access, then build the VM. Verification checks role assumption, network placement and source configuration availability. It cannot prove all effective IAM permissions or live Google API access in advance. The worker checks application and voice readiness after startup.

## Operational notes

For existing **broker deployments**, the onboarding form optionally accepts a customer `.env` file up to 64 KB. Upload it before verifying access. It creates the customer source secret in the operator's GCP Secret Manager. Existing secrets are never overwritten. **Remove file** clears the browser selection, not the saved secret. After upload, verify access again (an existing check is refreshed automatically). Leave the file empty to use a preconfigured secret. AWS federation configuration remains a separate `ns-aws-ACCOUNT_ID-wif` secret.

The upload is a complete customer configuration, not a patch to the central console environment. Missing values are never copied from the console; application defaults apply where defined, and missing required credentials can prevent startup or break an integration. The direct managed-Gemini approval flow has its own optional direct AWS upload after authorization, without a GCP copy of customer configuration; see [AWS direct approval](AWS-DIRECT-APPROVAL.md#optional-customer-environment-file). Neither path overwrites an AWS VM secret that already has an AWSCURRENT version.

To enable uploads, the worker identity needs permission to create secrets and add versions in the source project, plus access to read the resulting customer secrets. Review the project-level scope of `secretmanager.secrets.create` before granting it. GCP customer uploads use the existing operator project. If a creation succeeds and adding the first version fails, an administrator must add the version or remove the empty secret before retrying.

The worker stores Terraform state and leases in the existing central GCS bucket. AWS secrets are uploaded directly to Secrets Manager and are excluded from Terraform variables. The VM retrieves its own secret with its instance role. Google federation configuration contains no private key. EC2 metadata requires IMDSv2 with hop limit 2 for container access.

Removal uses Terraform and the customer role. Secrets Manager retains deleted secrets for seven days. Review AWS resources and billing after a test deployment. Existing GCP deployment paths remain available. The AWS path requires live validation in a disposable customer account before production use.
