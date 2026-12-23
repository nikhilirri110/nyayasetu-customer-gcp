// Server-only: render the same customer setup facts into an email and a Word
// guide. This does not grant cloud access or initiate provisioning.
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { z } from 'zod';
import { escapeHtml } from './account-email';
import { CustomerTarget } from './type3-customer';
import { FirmSubdomainSchema, GcpMachineTypeSchema } from './type3-deployment';
import type { OutgoingEmail } from './mailer';

const fields = {
  name: z.string().trim().min(2).max(200).regex(/^[^\u0000-\u001f\u007f]+$/),
  sub: FirmSubdomainSchema,
  customer: CustomerTarget,
  machine_type: GcpMachineTypeSchema,
  boot_disk_gb: z.number().int().min(50).max(2000),
};

export const GcpOnboardingRequest = z.discriminatedUnion('action', [
  z.object({ ...fields, action: z.literal('send'), email: z.string().trim().email().max(254) }).strict(),
  z.object({ ...fields, action: z.literal('download') }).strict(),
]);

export type GcpOnboardingDetails = z.infer<typeof GcpOnboardingRequest>;

// The default revision is the reviewed customer GCP release. An operator may
// point at a newer immutable release when the setup script changes.
const DEFAULT_REPO = 'https://github.com/nikhilirri110/nyayasetu-customer-gcp.git';
const DEFAULT_REF = '454ba735472868e733dce7ede7b7bcd912981ead';
const DEFAULT_WORKER = 'ns-type3-worker@main-i59jif.iam.gserviceaccount.com';

export function setupConfiguration(env: Readonly<Record<string, string | undefined>> = process.env) {
  const repo = env.TYPE3_GCP_SETUP_REPO || DEFAULT_REPO;
  const ref = env.TYPE3_GCP_SETUP_REF || DEFAULT_REF;
  const worker = env.TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL || DEFAULT_WORKER;
  // These values are printed as commands, never executed. Still reject shell
  // metacharacters, mutable refs and malformed administrator configuration.
  if (!/^https:\/\/github\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\.git$/.test(repo) ||
      !/^[a-f0-9]{40}$/.test(ref) ||
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(worker)) {
    throw new Error('Invalid GCP setup repository, revision or worker identity');
  }
  return { repo, ref, worker };
}

function guide(data: GcpOnboardingDetails, config: ReturnType<typeof setupConfiguration>) {
  const { customer: c } = data;
  const script = 'bash deploy/nyayasetu/customer-gcp/setup-customer-project.sh';
  const args = `--project ${c.projectId} --region ${c.region} --zone ${c.zone} --worker ${config.worker}`;
  const projectDetails = [
    `Firm: ${data.name} (${data.sub})`,
    `Google Cloud project: ${c.projectId}`,
    `Deployment account: ${c.serviceAccountEmail}`,
    `Region / zone: ${c.region} / ${c.zone}`,
    `VM: ${data.machine_type}; boot disk: ${data.boot_disk_gb} GB`,
    `Nyaya Setu worker identity: ${config.worker}`,
  ];
  const steps = [
    { title: '1. Review the proposed deployment', lines: [
      'Use a dedicated Google Cloud project owned by your firm, with billing enabled, a default VPC, and external IPs permitted. Google bills your project for its resources.',
      'A Google Cloud administrator with the required IAM, API enablement, and custom role permissions should review this request. Do not use a project containing unrelated production workloads.',
      'The setup script enables the required APIs, creates ns-deployer and six project-scoped custom roles, and allows the Nyaya Setu worker to impersonate that account. The grants include project IAM policy changes, compute, secrets and service-account management. Placement is checked by the application, not enforced by those fresh project-wide grants.',
      'No service account key, password or long-lived token is needed. Never email credentials. Only proceed if your organization explicitly approves the permissions and billing.',
    ] },
    { title: '2. Obtain and inspect the reviewed setup script', lines: [
      'Open Google Cloud Shell in the correct project and confirm the signed-in account. Obtain this exact reviewed Git revision:',
      `git clone ${config.repo} nyayasetu-gcp-setup`,
      'cd nyayasetu-gcp-setup',
      `git checkout --detach ${config.ref}`,
      'Review deploy/nyayasetu/customer-gcp/setup-customer-project.sh and docs/TYPE3-CUSTOMER-OWNED-GCP.md. If you cannot access the repository, ask your Nyaya Setu operator for the reviewed revision. Do not substitute an unreviewed script.',
      `gcloud config set project ${c.projectId}`,
      'gcloud auth list',
    ] },
    { title: '3. Preview, then apply only after approval', lines: [
      'Run this dry run first. It makes no changes; review the proposed permissions and commands:',
      `${script} ${args} --dry-run`,
      'If your authorized administrator approves, run the same command without --dry-run. The script asks you to confirm the project ID:',
      `${script} ${args}`,
      'If the preview reports role drift or restricted organization policies, stop and review with your administrator. Do not bypass the checks.',
    ] },
    { title: '4. Tell your Nyaya Setu operator', lines: [
      'After setup completes, send the operator the project ID, deployment account, region and zone above (identifiers only). The operator will click Verify GCP access; the console and worker re-check access before deploying. Opening this document does not grant access, approve the deployment or verify the project.',
      'The project owner can revoke the worker’s Service Account Token Creator grant on ns-deployer to stop future impersonation. Coordinate cleanup with the operator before revoking access for an existing deployment.',
      'Ignore an unexpected request and contact your known Nyaya Setu operator if you have questions.',
    ] },
  ];
  return { projectDetails, steps };
}

export async function buildGcpOnboardingDocument(data: GcpOnboardingDetails, config = setupConfiguration()) {
  const { projectDetails, steps } = guide(data, config);
  const paragraph = (line: string) => new Paragraph({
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
    'The attached Word guide contains the exact setup instructions, a dry-run command and the requested IAM permissions. Your project pays for cloud resources. Use a dedicated project and approve the permissions before running the setup.',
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
