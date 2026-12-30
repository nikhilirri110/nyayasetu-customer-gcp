// @vitest-environment jsdom
// The onboard form offers both places to run a firm, and stays on the shared
// server unless the operator picks the VM.
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/os/pb', () => ({ pb: () => ({ authStore: { token: 't' } }) }));
vi.mock('@/components/os/platform/api', () => ({
  NeedsCode: class NeedsCode extends Error {},
  platformSession: () => '',
  setPlatformSession: () => {},
  ago: () => '',
}));

import { ConsoleOnboard } from '@/components/os/console/onboard';

describe('Type 3 onboarding form', () => {
  it('offers both places and starts on the shared server', () => {
    const out = renderToStaticMarkup(<ConsoleOnboard />);
    expect(out).toContain('Where it runs');
    expect(out).toContain('Shared server');
    expect(out).toContain('Its own VM');
    expect(out).toContain('Start the instance');
    expect(out).not.toContain('Machine size');
    expect(out).not.toContain('Disk (GB)');
  });
});

it('switches between the GCP and AWS hardware selectors without leaking the previous sizes', async () => {
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  const root = createRoot(host);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ managed: true, brokerRoleArn: '' })));
  try {
    await React.act(async () => root.render(<ConsoleOnboard />));
    const vm = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Its own VM'));
    await React.act(async () => vm!.click());
    const provider = host.querySelector('option[value="aws"]')!.parentElement as HTMLSelectElement;
    const select = async (value: string) => {
      provider.value = value;
      await React.act(async () => { provider.dispatchEvent(new Event('change', { bubbles: true })); });
    };
    await select('aws');
    expect(host.textContent).toContain('m7i-flex.large · 2 vCPU, 8 GiB');
    expect(host.textContent).toContain('EBS root volume');
    expect(host.textContent).not.toContain('e2-standard');
    await select('gcp');
    expect(host.textContent).toContain('e2-standard-4');
    expect(host.textContent).not.toContain('m7i-flex.large');
  } finally {
    await React.act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
