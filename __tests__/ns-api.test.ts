// Nyaya Setu: the console talks to each instance over Docker networks with
// that instance's key. Requests through Traefik never reach these routes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requireConsoleKey, seatsLeft, firmSettingsFor } from '@/app/api/ns/_lib';
import { normaliseLicense } from '@/lib/os/license';

afterEach(() => vi.unstubAllEnvs());
const req = (headers: Record<string, string>) => new Request('http://ns-medhaslaw-app:3000/api/ns/health', { headers });

describe('requireConsoleKey', () => {
  it('accepts the instance key over the private network', () => {
    vi.stubEnv('NS_ROLE', 'instance'); vi.stubEnv('NS_CONSOLE_KEY', 'k'.repeat(40));
    expect(() => requireConsoleKey(req({ authorization: `Bearer ${'k'.repeat(40)}` }))).not.toThrow();
  });
  it('refuses a wrong or missing key', () => {
    vi.stubEnv('NS_ROLE', 'instance'); vi.stubEnv('NS_CONSOLE_KEY', 'k'.repeat(40));
    expect(() => requireConsoleKey(req({ authorization: `Bearer ${'x'.repeat(40)}` }))).toThrow(expect.objectContaining({ status: 404 }));
    expect(() => requireConsoleKey(req({}))).toThrow(expect.objectContaining({ status: 404 }));
  });
  it('refuses anything that came through Traefik', () => {
    vi.stubEnv('NS_ROLE', 'instance'); vi.stubEnv('NS_CONSOLE_KEY', 'k'.repeat(40));
    // Traefik adds X-Real-Ip and X-Forwarded-Server to everything it passes on; Next.js never does.
    for (const h of ['x-real-ip', 'x-forwarded-server']) {
      expect(() => requireConsoleKey(req({ authorization: `Bearer ${'k'.repeat(40)}`, [h]: '1.2.3.4' }))).toThrow(expect.objectContaining({ status: 404 }));
    }
  });
  it('accepts the x-forwarded headers Next.js adds to every request itself', () => {
    vi.stubEnv('NS_ROLE', 'instance'); vi.stubEnv('NS_CONSOLE_KEY', 'k'.repeat(40));
    const next = { 'x-forwarded-for': '172.20.0.5', 'x-forwarded-host': 'ns-medhaslaw-app:3000', 'x-forwarded-proto': 'http', 'x-forwarded-port': '3000' };
    expect(() => requireConsoleKey(req({ authorization: `Bearer ${'k'.repeat(40)}`, ...next }))).not.toThrow();
  });
  it('refuses everything when this is not an instance, or the key is short', () => {
    vi.stubEnv('NS_ROLE', 'console'); vi.stubEnv('NS_CONSOLE_KEY', 'k'.repeat(40));
    expect(() => requireConsoleKey(req({ authorization: `Bearer ${'k'.repeat(40)}` }))).toThrow(expect.objectContaining({ status: 404 }));
    vi.stubEnv('NS_ROLE', 'instance'); vi.stubEnv('NS_CONSOLE_KEY', 'short');
    expect(() => requireConsoleKey(req({ authorization: 'Bearer short' }))).toThrow(expect.objectContaining({ status: 404 }));
  });
});

describe('seats and settings', () => {
  it('counts open invitations against seats', () => {
    expect(seatsLeft(normaliseLicense({ seats: 3 }), 2, 1)).toBe(0);
    expect(seatsLeft(normaliseLicense({ seats: 3 }), 1, 0)).toBe(2);
  });
  it('turns on the lawyer day for a new firm and follows the voice switch', () => {
    const s = firmSettingsFor(normaliseLicense({ seats: 3, features: { voice: false, causelists: true } }), { label: 'Claude', region: 'GLOBAL' });
    expect(s.model_policy).toMatchObject({ daily_brief: true, hearing_capture: true, calendar: true, closure_workflow: true, email_triage: false, web_browser: false, voice_agent: false });
    expect(s.residency.region).toBe('IN');
    expect(s.license.features.voice).toBe(false);
  });
});
