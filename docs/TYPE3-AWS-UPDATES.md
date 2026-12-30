# Customer-approved Type 3 AWS application updates

This feature adds AWS Systems Manager Run Command as the AWS transport for the
existing Ansible rollout. The GCP transport remains IAP. It does not change
Terraform resources, open SSH, load customer environment values into the
controller, or automatically expand a customer's IAM permissions.

## Customer-owned authorization (once per existing or new VM)

The AWS account administrator, not the central console, must do the following.
Read the templates before creating or updating stacks. Run Command has root
access on the selected Linux host; firm email approval is an application-level
control, not a replacement for IAM.

1. Check the existing firm's account, region, firm record ID, EC2 instance ID,
   deployment role name, and instance profile. Use the actual values from the
   console and the customer account, not example IDs.
2. Update the firm's **original** CloudFormation authorization stack with the
   appropriate revised template (`public/nyayasetu-aws-direct.yaml` for direct
   approvals, `public/nyayasetu-aws-customer.yaml` for legacy broker deployments).
   Retain every existing parameter and set `EnableApplicationUpdates=true`.
   Review the change set; only the permissions boundary should need an update.
   The default is false. Existing direct roles keep their original audience,
   Google subject, account, approval ID, and region. Do not replace the role or
   the VM. If authorization used a separately hosted template, publish the
   reviewed new template or upload the file to CloudFormation manually.
3. Create a **separate** CloudFormation stack from
   [nyayasetu-aws-update-access.yaml](../public/nyayasetu-aws-update-access.yaml)
   in the same account and region, with the actual `CustomerAccount`,
   `DeploymentRegion`, `FirmId`, `InstanceId` and `DeploymentRoleName`.
   Acknowledge IAM resource creation only after reviewing the change set.
   This grants agent messaging to the existing firm runtime role and
   `ssm:SendCommand` only for AWS-RunShellScript and the exact tagged EC2
   instance. `ssm:GetCommandInvocation` requires a regional wildcard resource;
   the runner requests only the command/instance IDs it submitted. It does not
   request broad SSM administrator or Parameter Store read permissions.
4. Verify that the Ubuntu SSM Agent is installed/running and that the instance
   can reach the regional SSM and message endpoints over HTTPS. The original
   Ubuntu Jammy AMI may have the snap agent preinstalled; the account admin
   must verify rather than assume this. See the
   [AWS SSM Agent installation guide](https://docs.aws.amazon.com/systems-manager/latest/userguide/ssm-agent.html).
   If missing, arrange an authorized customer-side installation via their
   existing secure management process; **do not open public SSH**.
5. In the AWS console, Systems Manager > Fleet Manager, verify the exact
   instance shows as managed and online. On the customer's authorized shell:
   `aws ssm describe-instance-information --region "$AWS_REGION" --filters "Key=InstanceIds,Values=$INSTANCE_ID"`.
   The operator's deploy role does not need this account-wide inventory read.
6. Direct AWS mode gets an approval-specific Google metadata identity token
   from the central VM. Legacy broker mode additionally requires the existing
   `TYPE3_AWS_BROKER_ROLE_ARN` configured in the central console environment.
   No long-lived AWS access keys are required.

For the legacy shared boundary, enabling agent messaging changes the boundary
ceiling only; actual agent permission is granted separately to the chosen
runtime role by the instance-specific stack. An administrator must review its
effect on other roles using the shared boundary.

To revoke update access, finish any active update and delete the separate
update-access stack first. It attaches inline policies outside Terraform;
remove that stack before removing a firm so Terraform can delete the role.
Disable the boundary option if no remaining firm needs it. Never
destroy deployment, state, database, or app data merely to enable updates.

## Rebuild central runner

With a verified database backup, no active jobs, and a reviewed repository
checkout on the central VM:

```bash
cd /opt/nyayasetu/src
export NS_HOME=/opt/nyayasetu
git pull --ff-only origin feature/aws-customer-owned-gcp
git rev-parse --short=12 HEAD > .ns-version
./deploy/nyayasetu/ns build
./deploy/nyayasetu/ns console-up "$(cat .ns-version)"
docker compose --env-file /opt/nyayasetu/console/.env \
  -f deploy/nyayasetu/terraform-worker/compose.yml up -d --build
docker logs --tail 30 ns-console-ansible-update-runner
```

Run exactly one Ansible runner. The worker polls approved targets, validates
AWS account identity, instance profile, firm tags, public URL, and instance
state, then submits one SSM command. It refreshes temporary AWS credentials
while polling if required. The command is time bounded, and the VM uses a
local flock to prohibit overlapping upgrades. Logs with build output are
kept on the VM in `/opt/nyayasetu/type3-update.log` (root only); central logs
contain fixed error codes. AWS SSM receives only a fixed update script with
validated non-secret release/firm inputs. Terraform and customer secrets are
not modified during an application update.

The shared remote script fetches a fixed commit, builds, takes a PocketBase
backup through `ns upgrade`, changes the running release and verifies the exact
commit returned by `/api/version` plus the voice health check (unless explicitly
disabled in the AWS deployment record and license). It attempts rollback with
the local pre-upgrade archive on supported failures. A previous VM image or
independent backup is still advisable; rollback is not a substitute for an
independent recovery plan.

## Disposable-firm acceptance test (before a production rollout)

- Provision one disposable AWS firm and one disposable customer-owned GCP firm.
  Take independent backups. Record their existing versions, URLs and VM IDs.
- Verify AWS SSM registration and role/target scope using the customer's
  authorized account; verify GCP VM-specific IAP and impersonation access.
- Use the central UI, choose the intended provider, enter a published **full
  40-character** commit and meaningful notes. Verify the email contains the
  correct previous/proposed versions. Approve only the test firm; decline or
  allow other test requests to expire. Never use a real customer firm as the
  test target.
- Watch `docker logs -f ns-console-ansible-update-runner` and the job status.
  Verify approved targets succeed; declined targets remain unchanged.
- From a trusted terminal, query the exact test URL:
  `curl -fsS "$FIRM_URL/api/version" | jq -e --arg sha "$RELEASE_SHA" '.commit == $sha'`.
  If voice is enabled, check `/voice/healthz` and make a real voice call.
- Confirm test records/files still exist. On a disposable VM, test a controlled
  health-check failure; verify previous version/data and inspect the local
  update log. Test an inaccessible SSM/IAP target and a mismatched commit:
  neither may be marked successful. Retry only after checking the prior remote
  command is finished. If rollback is incomplete, restore from the verified
  backup under the customer's recovery procedure.

### Local/CI tests

```bash
python3 -m unittest discover -s deploy/nyayasetu/ansible-runner/tests -v
docker build -f deploy/nyayasetu/ansible-runner/Dockerfile -t nyayasetu-ansible-test .
docker run --rm --entrypoint ansible-playbook nyayasetu-ansible-test \
  -i localhost, /srv/ansible/update-type3-gcp.yml --syntax-check
```

The unit tests mock AWS and PocketBase. They do not provision or update real
cloud resources. Successful CI is not evidence of successful live updates.
