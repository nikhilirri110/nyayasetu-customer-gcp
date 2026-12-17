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
