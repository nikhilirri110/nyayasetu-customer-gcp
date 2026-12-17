import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blockedAfterLookup, blockedUrl, normalizeUrl, privateAddress } from '../src/guard.js';
import { profileDir } from '../src/profiles.js';
import { signTicket, verifyTicket } from '../src/ticket.js';

describe("what Lisa's browser may open", () => {
  it('opens public web sites', () => {
    expect(blockedUrl('https://www.nycourts.gov/ecourts')).toBeNull();
    expect(blockedUrl('http://example.com/a?b=1')).toBeNull();
    expect(blockedUrl('about:blank')).toBeNull();
  });

  it('never reaches the server, its containers, private ranges or cloud metadata', () => {
    for (const u of ['http://pocketbase:8090/api/', 'http://engine:8787/quick/ask', 'http://localhost:3000', 'http://127.0.0.1', 'http://10.0.0.5', 'http://172.18.0.2', 'http://192.168.1.1',
      'http://169.254.169.254/latest/meta-data', 'http://metadata.google.internal', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://intranet/', 'http://printer.local']) {
      expect(blockedUrl(u), u).not.toBeNull();
    }
    expect(blockedUrl('file:///etc/passwd')).toMatch(/not allowed/);
    expect(blockedUrl('chrome://settings')).toMatch(/not allowed/);
  });

  it('adds https to a bare address', () => {
    expect(normalizeUrl('court.gov/search')).toBe('https://court.gov/search');
    expect(normalizeUrl('http://a.com')).toBe('http://a.com');
  });

  it('accepts only its own fresh tickets', () => {
    const t = signTicket({ u: 'abc123def456', exp: Date.now() + 60_000 }, 'k'.repeat(32));
    expect(verifyTicket(t, 'k'.repeat(32))?.u).toBe('abc123def456');
    expect(verifyTicket(t, 'x'.repeat(32))).toBeNull();
    expect(verifyTicket(signTicket({ u: 'abc123def456', exp: Date.now() - 1 }, 'k'.repeat(32)), 'k'.repeat(32))).toBeNull();
    expect(verifyTicket(signTicket({ u: '../etc', exp: Date.now() + 60_000 }, 'k'.repeat(32)), 'k'.repeat(32))).toBeNull();
  });
});

describe('the address guard resolves names before it trusts them', () => {
  const dns = (map: Record<string, string[]>) => async (h: string) => { if (!(h in map)) throw new Error('ENOTFOUND'); return map[h]; };

  it('refuses a public-looking name that points inside', async () => {
    const r = dns({ '127.0.0.1.nip.io': ['127.0.0.1'], 'rebind.example.com': ['93.184.216.34', '10.0.0.7'], 'meta.example.com': ['169.254.169.254'], 'v6.example.com': ['::1'], 'nat64.example.com': ['64:ff9b::a00:1'] });
    for (const u of ['http://127.0.0.1.nip.io:8787/healthz', 'https://rebind.example.com/', 'http://meta.example.com/latest', 'http://v6.example.com/', 'http://nat64.example.com/']) {
      expect(await blockedAfterLookup(u, r, 1), u).toMatch(/private/);
    }
  });

  it('lets public names through and refuses names that do not resolve', async () => {
    const r = dns({ 'www.nycourts.gov': ['23.1.2.3', '2600:1408::1'] });
    expect(await blockedAfterLookup('https://www.nycourts.gov/x', r, 2)).toBeNull();
    expect(await blockedAfterLookup('https://nowhere.example.org/', r, 3)).toMatch(/resolve/);
    expect(await blockedAfterLookup('http://10.1.1.1/', r, 4)).toMatch(/private/);
  });

  it('knows which addresses are private', () => {
    for (const ip of ['10.0.0.1', '172.20.0.3', '192.168.0.1', '127.0.0.53', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:7f00:1']) expect(privateAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '2606:4700::1111']) expect(privateAddress(ip), ip).toBe(false);
  });
});

describe('browser profiles are kept per firm', () => {
  it('moves an old flat profile into its firm directory and finds it again by id', () => {
    const root = mkdtempSync(join(tmpdir(), 'profiles-'));
    mkdirSync(join(root, 'matter000001'));
    writeFileSync(join(root, 'matter000001', 'Cookies'), 'x');
    expect(profileDir(root, 'matter000001', 'firmaaaaaa1')).toBe(join(root, 'firm-firmaaaaaa1', 'matter000001'));
    expect(existsSync(join(root, 'firm-firmaaaaaa1', 'matter000001', 'Cookies'))).toBe(true);
    expect(profileDir(root, 'matter000001')).toBe(join(root, 'firm-firmaaaaaa1', 'matter000001'));
    expect(profileDir(root, 'matter000002')).toBe(join(root, 'matter000002'));
    expect(profileDir(root, 'matter000003', '../etc')).toBe(join(root, 'matter000003'));
  });
});
