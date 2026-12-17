// Nyaya Setu console: subdomain rules match the server's, rupees become the
// engine's dollars, provisioner requests are signed, and the console API exists
// only on the console.
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkSub, signJob, suggestSub } from '@/lib/os/console';
import { budgetUsd, normaliseLicense } from '@/lib/os/license';

afterEach(() => vi.unstubAllEnvs());

describe('subdomains', () => {
  const shell = (s: string) => {
    // The value goes into the script itself: Windows bash shims (WSL) drop extra
    // argv and do not pass environment variables through.
    const quoted = `'${s.replace(/'/g, `'\\''`)}'`;
    const cmd = `export NS_HOME=$(mktemp -d); source deploy/nyayasetu/lib.sh; validate_sub ${quoted}`;
    try { execFileSync('bash', ['-c', cmd], { stdio: 'pipe' }); return true; } catch { return false; }
  };
  it('agrees with the server on every case', () => {
    for (const s of ['medhaslaw', 'reddy-associates', 'Medha', 'a', 'www', 'console', 'x--y', '-x', 'medhaslaw-', 'medhas_law', 'a'.repeat(40), 'nstest']) {
      expect(checkSub(s, []) === '', s).toBe(shell(s));
    }
  });
  it('refuses one already in use', () => {
    expect(checkSub('medhaslaw', ['medhaslaw'])).toMatch(/already/);
  });
  it('suggests one from the firm name', () => {
    expect(suggestSub("Medha's Law")).toBe('medhaslaw');
    expect(suggestSub('Reddy & Associates, Hyderabad')).toBe('reddyassociateshyderabad');
    expect(checkSub(suggestSub('1 Crown Office Row'), [])).toBe('');
  });
});

describe('money', () => {
  it('turns a rupee budget into the engine dollar cap', () => {
    expect(budgetUsd(normaliseLicense({ budget_inr: 8400, inr_per_usd: 84 }))).toBe(100);
  });
});

describe('provisioner signatures', () => {
  it('match the provisioner', async () => {
    const { verify } = await import('../deploy/nyayasetu/provisioner/sign.mjs');
    const key = 'k'.repeat(48);
    const ts = String(Date.now());
    const body = JSON.stringify({ cmd: 'status', args: ['--json'] });
    expect(verify(key, ts, body, signJob(key, ts, body))).toBe(true);
  });
});

describe('console API outside the console', () => {
  it('answers 404 on an instance and on the shared site', async () => {
    const { GET } = await import('@/app/api/console/firms/route');
    for (const role of ['instance', '']) {
      vi.stubEnv('NS_ROLE', role);
      const res = await GET(new Request('http://x/api/console/firms'));
      expect(res.status).toBe(404);
    }
  });
});

describe('what the server knows', () => {
  it('counts a subdomain as taken when it exists on the server but not in the console', async () => {
    const { takenSubs } = await import('@/lib/os/console');
    expect(takenSubs([{ sub: 'medhaslaw' }], { firms: [{ sub: 'medhaslaw' }, { sub: 'orphan' }] }).sort()).toEqual(['medhaslaw', 'orphan']);
    expect(takenSubs([{ sub: 'a1b' }], null)).toEqual(['a1b']);
  });
  it('shows each firm the server facts: nightly backups, version, rollback target', async () => {
    const { withServer } = await import('@/lib/os/console');
    const firms = [{ sub: 'medhaslaw', version: '5ada291', previous_version: '', last_backup: '' }];
    const server = { firms: [{ sub: 'medhaslaw', version: 'ee5c673', previous: '5ada291', state: 'running', last_backup: '2026-11-09T20:00:05Z s3://b/nyayasetu/medhaslaw/nightly/x.zip' }] };
    expect(withServer(firms as any, server)[0]).toMatchObject({ version: 'ee5c673', previous_version: '5ada291', last_backup: '2026-11-09T20:00:05Z s3://b/nyayasetu/medhaslaw/nightly/x.zip', state: 'running' });
    expect(withServer(firms as any, null)[0].version).toBe('5ada291');
  });
});
