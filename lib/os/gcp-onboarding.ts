// Server-only: render the same customer setup facts into an email and a Word
// guide. This does not grant cloud access or initiate provisioning.
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { z } from 'zod';
import { escapeHtml } from './account-email';
import { CustomerTarget } from './type3-customer';
import { FirmSubdomainSchema, GcpMachineTypeSchema } from './type3-deployment';
import type { OutgoingEmail } from './mailer';
import { PERMISSION_GROUPS } from '../../deploy/nyayasetu/terraform-worker/gcp-permissions.mjs';

import { iapSetupCommand } from './gcp-iap-setup';

const fields = {
  name: z.string().trim().min(2).max(200).regex(/^[^\u0000-\u001f\u007f]+$/),
  sub: FirmSubdomainSchema,
  customer: CustomerTarget.refine(c => !!c.runtimeServiceAccountEmail && !!c.firmSlug, 'A client-managed runtime account is required'),
  machine_type: GcpMachineTypeSchema,
  boot_disk_gb: z.number().int().min(50).max(2000),
};

export const GcpOnboardingRequest = z.discriminatedUnion('action', [
  z.object({ ...fields, action: z.literal('send'), email: z.string().trim().email().max(254) }).strict(),
  z.object({ ...fields, action: z.literal('download') }).strict(),
]).refine(data => data.customer.firmSlug === data.sub, 'The secret must use the firm address');

export type GcpOnboardingDetails = z.infer<typeof GcpOnboardingRequest>;

// Use the configured worker identity; no customer-supplied credentials or
// repository/script arguments. New console onboarding uses client-managed IAM.
const DEFAULT_WORKER = 'ns-type3-worker@main-i59jif.iam.gserviceaccount.com';

export function setupConfiguration(env: Readonly<Record<string, string | undefined>> = process.env) {
  const worker = env.TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL || DEFAULT_WORKER;
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(worker)) {
    throw new Error('Invalid GCP worker identity');
  }
  return { worker };
}

const REQUIRED_APIS = [
  'compute.googleapis.com', 'secretmanager.googleapis.com', 'iam.googleapis.com',
  'iamcredentials.googleapis.com', 'serviceusage.googleapis.com',
  'cloudresourcemanager.googleapis.com', 'aiplatform.googleapis.com',
];

function guide(data: GcpOnboardingDetails, config: ReturnType<typeof setupConfiguration>) {
  const { customer: c } = data;
  const secret = data.sub + '-base-env';
  const projectDetails = [
    `Firm: ${data.name} (${data.sub})`,
    `Google Cloud project: ${c.projectId}`,
    `Deployment account: ${c.serviceAccountEmail}`,
    `Client-managed VM account: ${c.runtimeServiceAccountEmail}`,
    `Client-owned environment secret: ${secret}`,
    `Region / zone: ${c.region} / ${c.zone}`,
    `VM: ${data.machine_type}; boot disk: ${data.boot_disk_gb} GB`,
    `Nyaya Setu worker identity: ${config.worker}`,
  ];
  // Keep the project-level permissions aligned with the worker's client-managed
  // verifier. Account and secret permissions are scoped to existing resources.
  const projectPermissions = PERMISSION_GROUPS
    .filter(g => ['services', 'compute', 'lookup'].includes(g.id))
    .map(g => `${g.label}: ${g.permissions.filter(p => p !== 'serviceusage.services.enable').join(', ')}`);
  const steps = [
    { title: '1. Review the proposed deployment', lines: [
      'Use a dedicated customer-owned Google Cloud project with billing enabled, a default VPC, and approved firewall rules and external IP access. Google bills your project for its resources.',
      'Your authorized cloud administrator must approve the compute/network permissions and placement below. Terraform creates the VM, disk and firewall rules; it does not enable APIs, create service accounts or change IAM policies in this mode.',
      'No service account key, password or long-lived token is needed. Never email credentials. Do not use the legacy setup script, which requests broader IAM permissions.',
    ] },
    { title: '2. Enable the required APIs', lines: [
      'In Google Cloud Console, choose the project above. Under APIs & Services, enable all seven APIs below. Alternatively, an authorized customer administrator may run this in Cloud Shell after reviewing it:',
      `gcloud services enable ${REQUIRED_APIS.join(' ')} --project=${c.projectId}`,
    ] },
    { title: '3. Configure the two service accounts', lines: [
      `Create or confirm the enabled deployment account ${c.serviceAccountEmail}. Set its description to exactly: Nyaya Setu deployment identity (authorised region ${c.region}, zone ${c.zone})`,
      `On that deployment account only, grant ${config.worker} Service Account Token Creator (roles/iam.serviceAccountTokenCreator). Do not grant it project-wide.`,
      `Create or confirm the enabled, separate runtime account ${c.runtimeServiceAccountEmail}. Grant it Vertex AI User (roles/aiplatform.user) on the customer project.`,
      `Grant the deployment account Service Account User (roles/iam.serviceAccountUser) and service account get permission on the runtime account. It must also be able to read its own service account (iam.serviceAccounts.get).`,
    ] },
    { title: '4. Grant the reviewed deployment permissions', lines: [
      'Use customer-approved custom roles with the following permissions on the customer project (the worker verifies these groups). Review conditional grants separately:',
      ...projectPermissions,
      'Do not give the deployment account Owner, Editor, project IAM policy write access, API enablement, or service-account creation/deletion permissions. The customer administrator manages IAM and APIs.',
    ] },
    { title: '5. Prepare the client-owned environment secret', lines: [
      `Create the Secret Manager secret ${secret} in ${c.projectId} (not a secret in the Nyaya Setu project). The customer may provide an enabled latest version securely, or the worker can upload the configured customer environment if none exists.`,
      `On this secret only, grant ${c.runtimeServiceAccountEmail} Secret Manager Secret Accessor (roles/secretmanager.secretAccessor).`,
      `On this secret only, grant ${c.serviceAccountEmail} the permissions secretmanager.secrets.get, secretmanager.versions.get and secretmanager.versions.add. Do not send the secret contents by email.`,
    ] },
    { title: '6. Tell your Nyaya Setu operator', lines: [
      'Send the operator only the project ID, both account email identifiers, firm address, region and zone. The operator will click Verify GCP access. The console and worker re-check access before deploying.',
      'Verification checks the deployment identity, APIs, runtime account and existing secret. It cannot prove the runtime account’s Vertex AI or secret grants; the customer must confirm those separately. Opening this document does not grant access or start deployment.',
      'The project owner can revoke the worker’s Service Account Token Creator grant on ns-deployer to stop future impersonation. Coordinate VM cleanup first. Destroy leaves the client-owned runtime account and secret in place.',
      'Ignore an unexpected request and contact your known Nyaya Setu operator if you have questions.',
    ] },
    { title: '7. Optional Ansible updates after deployment', lines: [
      `After ns-${data.sub} exists, a customer administrator can enable IAP and grant ${c.serviceAccountEmail} SSH tunnel access to this VM on port 22. Review the block and paste it into Cloud Shell from bash through NYAYASETU_IAP. Run it again if the VM is replaced.`,
      'This adds a VM-level grant and preserves existing access. Never grant this role project-wide. Each release still requires firm approval. To revoke this grant, remove the conditional binding in IAP under SSH and TCP Resources.',
      iapSetupCommand(c.projectId, c.zone, data.sub),
    ] },
  ];
  return { projectDetails, steps };
}

export async function buildGcpOnboardingDocument(data: GcpOnboardingDetails, config = setupConfiguration()) {
  const { projectDetails, steps } = guide(data, config);
  const paragraph = (line: string) => line.startsWith("bash <<") ? new Paragraph({
    children: line.split('\n').map((text, index) => new TextRun({
      text, break: index ? 1 : 0, font: 'Consolas', size: 17,
    })),
  }) : new Paragraph({
    spacing: { after: 120 },
    children: [new TextRun({
      text: line, font: /^(git |cd |gcloud |bash )/.test(line) ? 'Consolas' : 'Calibri',
      size: /^(git |cd |gcloud |bash )/.test(line) ? 19 : 22,
    })],
  });
  const document = new Document({
    creator: 'Nyaya Setu',
    title: 'Customer-owned GCP deployment setup',
    sections: [{ children: [
      new Paragraph({ text: 'Nyaya Setu | Customer GCP setup', heading: HeadingLevel.TITLE }),
      ...projectDetails.map(paragraph),
      ...steps.flatMap(({ title, lines }) => [
        new Paragraph({ text: title, heading: HeadingLevel.HEADING_1 }),
        ...lines.map(paragraph),
      ]),
    ] }],
  });
  return {
    filename: `nyayasetu-gcp-setup-${data.sub}.docx`,
    bytes: await Packer.toBuffer(document),
  };
}

export function renderGcpOnboardingEmail(data: Extract<GcpOnboardingDetails, { action: 'send' }>): Omit<OutgoingEmail, 'attachment'> {
  const { customer: c } = data;
  const subject = 'Review a Google Cloud deployment request from Nyaya Setu';
  const lines = [
    `Please review the proposed customer-owned Google Cloud deployment for ${data.name}.`,
    `Project: ${c.projectId}; region/zone: ${c.region}/${c.zone}; VM: ${data.machine_type}; disk: ${data.boot_disk_gb} GB.`,
    'The attached Word guide includes the required APIs, the deployment and client-managed runtime accounts, scoped IAM permissions and the client-owned secret. Your project pays for cloud resources. Review and approve the permissions before setup.',
    'For optional Ansible updates, the guide includes a one-time Cloud Shell command to run after the VM exists. Only your administrator should run it.',
    'When setup is complete, notify your Nyaya Setu operator so they can verify GCP access. Opening this email or attachment does not grant access or start deployment. Never send credentials. Ignore unexpected requests.',
  ];
  return {
    to: { address: data.email },
    subject,
    text: ['Hello,', ...lines, 'Nyaya Setu'].join('\n\n'),
    html: '<h2>Review your Google Cloud setup</h2><p>Hello,</p>' +
      lines.map(line => '<p>' + escapeHtml(line) + '</p>').join('') + '<p>Nyaya Setu</p>',
  };
}
