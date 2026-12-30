import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { GcpOnboardingRequest, setupConfiguration } from '@/lib/os/gcp-onboarding';
import { HttpError } from '@/lib/os/server';
import { REQUIRED_APIS, RECOMMENDED_APIS } from '../deploy/nyayasetu/terraform-worker/gcp-verify.mjs';
import { PERMISSION_GROUPS } from '../deploy/nyayasetu/terraform-worker/gcp-permissions.mjs';

const { auth, send } = vi.hoisted(() => ({ auth: vi.fn(), send: vi.fn() }));
vi.mock('@/app/api/console/_auth', () => ({ requireConsoleAdmin: auth }));
vi.mock('@/lib/os/mailer', () => ({ sendEmail: send }));
import { POST } from '@/app/api/console/type3/gcp-onboarding/route';

const details = {
  name: 'A & B Law <Partners>', sub: 'ab-law',
  customer: {
    projectId: 'ab-law-prod', serviceAccountEmail: 'ns-deployer@ab-law-prod.iam.gserviceaccount.com',
    region: 'asia-south1', zone: 'asia-south1-a',
    runtimeServiceAccountEmail: 'ns-runtime@ab-law-prod.iam.gserviceaccount.com', firmSlug: 'ab-law',
  },
  machine_type: 'e2-standard-4', boot_disk_gb: 50,
};
const invitation = { ...details, action: 'send', email: 'cloud-admin@example.com' };
const request = (body: unknown) => new Request('https://console.example/api/console/type3/gcp-onboarding', {
  method: 'POST', body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
});

describe('customer GCP setup guide', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth.mockResolvedValue({ user: { email: 'operator@example.com' } });
    send.mockResolvedValue({ sent: true });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('emails the specified cloud administrator a real, personalized Word document', async () => {
    const response = await POST(request(invitation));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: true });
    expect(auth).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledOnce();
    const message = send.mock.calls[0][0];
    expect(message.to.address).toBe(invitation.email);
    expect(message.html).toContain('A &amp; B Law &lt;Partners&gt;');
    expect(message.html).not.toContain('<Partners>');
    expect(message.attachment.filename).toBe('nyayasetu-gcp-setup-ab-law.docx');
    const zip = await JSZip.loadAsync(Uint8Array.from(message.attachment.bytes));
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain(details.customer.serviceAccountEmail);
    expect(xml).toContain(details.customer.runtimeServiceAccountEmail);
    expect(xml).toContain('ab-law-base-env');
    expect(xml).toContain('destination.port == 22');
    expect(xml).toContain('ns-ab-law');
    expect(xml).toContain('roles/iap.tunnelResourceAccessor');
    expect(xml).toContain('iap_tunnel/zones/$zone/instances/$id');
    expect(xml).toContain('requestedPolicyVersion');
    expect(xml).not.toContain('resource.name.startsWith');
    expect(xml).toContain('authorised region asia-south1, zone asia-south1-a');
    for (const api of [...REQUIRED_APIS, ...RECOMMENDED_APIS]) expect(xml).toContain(api);
    for (const group of PERMISSION_GROUPS.filter(g => ['services', 'compute', 'lookup'].includes(g.id))) {
      for (const permission of group.permissions.filter(p => p !== 'serviceusage.services.enable')) expect(xml).toContain(permission);
    }
    for (const permission of ['iam.serviceAccounts.get', 'secretmanager.secrets.get', 'secretmanager.versions.get', 'secretmanager.versions.add']) expect(xml).toContain(permission);
    expect(xml).toContain('roles/iam.serviceAccountUser');
    expect(xml).toContain('roles/aiplatform.user');
    expect(xml).toContain('roles/secretmanager.secretAccessor');
    expect(xml).not.toContain('resourcemanager.projects.setIamPolicy');
    expect(xml).not.toContain('serviceusage.services.enable');
    expect(xml).not.toContain('iam.serviceAccounts.create');
    expect(xml).not.toContain('setup-customer-project.sh');
    expect(xml).toContain('No service account key');
    expect(xml).toContain('does not grant access');
    expect(xml).not.toContain('--yes');
  });

  it('downloads a Word document without sending email', async () => {
    const response = await POST(request({ ...details, action: 'download' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const doc = await response.json();
    expect(doc.filename).toBe('nyayasetu-gcp-setup-ab-law.docx');
    expect((await JSZip.loadAsync(Buffer.from(doc.content, 'base64'))).file('word/document.xml')).not.toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('checks console administration before processing the request', async () => {
    auth.mockRejectedValue(new HttpError(403, 'Forbidden'));
    expect((await POST(request(invitation))).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    { ...invitation, email: 'bad-email' },
    { ...invitation, email: 'first@example.com,second@example.com' },
    { ...invitation, name: 'Firm\r\nBcc: attacker@example.com' },
    { ...invitation, sub: '../escaped' },
    { ...invitation, boot_disk_gb: 49 },
    { ...invitation, customer: { ...details.customer, zone: 'us-central1-a' } },
    { ...invitation, customer: { ...details.customer, serviceAccountEmail: 'other@example.com' } },
    { ...invitation, customer: { ...details.customer, projectId: 'main-i59jif', serviceAccountEmail: 'ns-deployer@main-i59jif.iam.gserviceaccount.com' } },
    { ...invitation, customer: { ...details.customer, key: 'must-not-accept' } },
    { ...invitation, customer: { ...details.customer, runtimeServiceAccountEmail: undefined, firmSlug: undefined } },
    { ...invitation, customer: { ...details.customer, runtimeServiceAccountEmail: 'ns-runtime@another-project.iam.gserviceaccount.com' } },
    { ...invitation, customer: { ...details.customer, runtimeServiceAccountEmail: details.customer.serviceAccountEmail } },
    { ...invitation, customer: { ...details.customer, firmSlug: 'another-firm' } },
  ])('rejects invalid or unexpected request fields', async (body) => {
    expect(GcpOnboardingRequest.safeParse(body).success).toBe(false);
    expect((await POST(request(body))).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([['not_configured', 503], ['suppressed', 409], ['failed', 502]])(
    'does not claim success if SMTP returns %s',
    async (reason, status) => {
      send.mockResolvedValue({ sent: false, reason });
      const response = await POST(request(invitation));
      expect(response.status).toBe(status);
      expect((await response.json()).error).toMatch(/download/i);
    },
  );

  it('uses the configured worker identity, not user input', () => {
    const worker = 'different-worker@main-i59jif.iam.gserviceaccount.com';
    expect(setupConfiguration({ TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL: worker })).toEqual({ worker });
    expect(() => setupConfiguration({ TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL: 'bad-worker;evil' })).toThrow();
  });

  it('reports bad server setup configuration without sending', async () => {
    vi.stubEnv('TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL', 'invalid');
    expect((await POST(request(invitation))).status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });
});
