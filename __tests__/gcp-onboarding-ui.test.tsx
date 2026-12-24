// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/os/console/api', () => ({ consoleApi: api, DOMAIN_ROOT: 'example.com' }));
vi.mock('@/components/os/platform/api', () => ({ platformApi: vi.fn() }));
import { REQUIRED_APIS, RECOMMENDED_APIS } from '../deploy/nyayasetu/terraform-worker/gcp-verify.mjs';
import { ConsoleOnboard } from '@/components/os/console/onboard';

let mount: HTMLDivElement;
let root: Root;
const button = (text: string) => [...mount.querySelectorAll('button')].find(el => el.textContent?.includes(text))!;
const field = (text: string) => [...mount.querySelectorAll('label')].find(el => el.querySelector('span')?.textContent === text)!;
async function change(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLInputElement ? 'input' : 'change', { bubbles: true }));
  });
}
async function click(el: HTMLElement) { await act(async () => { el.click(); }); }

describe('customer GCP guide controls', () => {
  beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    api.mockReset();
    mount = document.createElement('div');
    document.body.appendChild(mount);
    root = createRoot(mount);
    await act(async () => root.render(<ConsoleOnboard />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    mount.remove();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  });

  it('shows guide controls only for customer-owned GCP, and sending never unlocks deployment', async () => {
    expect(button('Email setup document')).toBeUndefined();
    await click(button('Its own VM'));
    expect(button('Email setup document')).toBeUndefined();
    await change(field('Infrastructure ownership').querySelector('select')!, 'customer');
    expect(button('Email setup document').disabled).toBe(true);
    expect(button('Download setup document').disabled).toBe(true);
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer project ID').querySelector('input')!, 'example-law-prod');
    expect(button('Download setup document').disabled).toBe(true);
    await change(field('Client-managed VM service account').querySelector('input')!, 'ns-runtime@example-law-prod.iam.gserviceaccount.com');
    expect(button('Download setup document').disabled).toBe(false);
    expect(button('Email setup document').disabled).toBe(true);
    await change(field('GCP administrator email').querySelector('input')!, 'cloud-admin@example.com');
    expect(button('Email setup document').disabled).toBe(false);
    api.mockResolvedValueOnce({ sent: true });
    await click(button('Email setup document'));
    expect(api).toHaveBeenCalledWith('/type3/gcp-onboarding', { json: expect.objectContaining({
      action: 'send', email: 'cloud-admin@example.com', name: 'Example Law',
      customer: expect.objectContaining({ projectId: 'example-law-prod', runtimeServiceAccountEmail: 'ns-runtime@example-law-prod.iam.gserviceaccount.com', firmSlug: 'examplelaw' }),
    }) });
    expect(mount.textContent).toContain('Setup guide sent');
    expect(button('Build its VM').disabled).toBe(true);
    api.mockResolvedValueOnce({ ok: true });
    await click(button('Verify GCP access'));
    expect(button('Build its VM').disabled).toBe(true); // an ok flag alone is insufficient
    api.mockResolvedValueOnce({
      ok: true,
      api_status: [...REQUIRED_APIS, ...RECOMMENDED_APIS].map(api => ({ api, required: true, status: 'enabled' })),
      permission_status: ['services', 'accounts', 'secrets', 'compute', 'lookup'].map(id => ({ id, label: id, permissions: [{ permission: id, status: 'granted' }] })),
    });
    await click(button('Verify GCP access'));
    expect(button('Build its VM').disabled).toBe(false);
    await change(field('Customer project ID').querySelector('input')!, 'other-law-prod');
    expect(button('Build its VM').disabled).toBe(true);
    expect(mount.textContent).not.toContain('Setup guide sent');
  });

  it('does not show GCP guide controls on AWS', async () => {
    await click(button('Its own VM'));
    await change(field('Infrastructure ownership').querySelector('select')!, 'customer');
    expect(button('Email setup document')).toBeDefined();
    api.mockResolvedValueOnce({ brokerRoleArn: 'arn:aws:iam::123456789012:role/Broker' });
    await change(field('Cloud provider').querySelector('select')!, 'aws');
    expect(button('Email setup document')).toBeUndefined();
    expect(button('Verify AWS access')).toBeDefined();
    expect(mount.textContent).toContain('Download customer CloudFormation template');
  });

  it('exposes the mail error and allows retry and manual download', async () => {
    await click(button('Its own VM'));
    await change(field('Infrastructure ownership').querySelector('select')!, 'customer');
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer project ID').querySelector('input')!, 'example-law-prod');
    await change(field('Client-managed VM service account').querySelector('input')!, 'ns-runtime@example-law-prod.iam.gserviceaccount.com');
    await change(field('GCP administrator email').querySelector('input')!, 'cloud-admin@example.com');
    api.mockRejectedValueOnce(new Error('Console email is not configured. Download the guide to send it manually.'));
    await click(button('Email setup document'));
    expect(mount.querySelector('[role=alert]')?.textContent).toContain('Console email is not configured');
    expect(button('Email setup document').disabled).toBe(false);
    expect(button('Download setup document').disabled).toBe(false);
  });
});
