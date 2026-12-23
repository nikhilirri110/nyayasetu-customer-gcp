import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { GcpOnboardingRequest, setupConfiguration } from '@/lib/os/gcp-onboarding';
import { HttpError } from '@/lib/os/server';

const { auth, send } = vi.hoisted(() => ({ auth: vi.fn(), send: vi.fn() }));
vi.mock('@/app/api/console/_auth', () => ({ requireConsoleAdmin: auth }));
vi.mock('@/lib/os/mailer', () => ({ sendEmail: send }));
import { POST } from '@/app/api/console/type3/gcp-onboarding/route';

const details = {
  name: 'A & B Law <Partners>', sub: 'ab-law',
  customer: {
    projectId: 'ab-law-prod', serviceAccountEmail: 'ns-deployer@ab-law-prod.iam.gserviceaccount.com',
    region: 'asia-south1', zone: 'asia-south1-a',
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
    expect(xml).toContain('--project ab-law-prod --region asia-south1 --zone asia-south1-a');
    expect(xml).toContain('--dry-run');
    expect(xml).toContain('project IAM policy changes');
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

  it('uses a configured immutable review revision and worker identity, not user input', () => {
    const worker = 'different-worker@main-i59jif.iam.gserviceaccount.com';
    expect(setupConfiguration({ TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL: worker, TYPE3_GCP_SETUP_REF: 'a'.repeat(40) }))
      .toMatchObject({ worker, ref: 'a'.repeat(40) });
    expect(() => setupConfiguration({ TYPE3_GCP_SETUP_REF: 'main' })).toThrow();
    expect(() => setupConfiguration({ TYPE3_GCP_SETUP_REPO: 'https://example.com/foo;evil.git' })).toThrow();
  });

  it('reports bad server setup configuration without sending', async () => {
    vi.stubEnv('TYPE3_GCP_SETUP_REF', 'main');
    expect((await POST(request(invitation))).status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });
});
