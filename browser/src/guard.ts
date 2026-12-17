// What Lisa's browser may reach. It runs inside the server's network, so it
// must never load the app's internal services (PocketBase, the engine), the
// host, private ranges or cloud metadata, whoever is driving it. Only http and
// https to public hosts. The compose network is the second fence: the browser
// container is not on the network PocketBase lives on.
//
// Two checks: blockedUrl looks at the address as written (names and literal
// IPs); blockedAfterLookup also resolves the name and refuses it when ANY
// address it resolves to is private, loopback, link-local or metadata, so
// 127.0.0.1.nip.io or a DNS name pointed at 10.x cannot reach the network.
// Chrome resolves again on its own, so a rebinding name with a tiny TTL can
// still slip between the two lookups: deploy/browser-egress.sh is the fence
// for that (firewall rules on the browser network).
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

const INTERNAL_NAMES = /^(localhost|pocketbase|engine|app|voice|browser|traefik|gotenberg|host\.docker\.internal|metadata(\.google\.internal)?)$/i;

function privateV4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

function privateV6(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (v === '::' || v === '::1') return true;
  if (/^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v)) return true;
  // NAT64 (64:ff9b::a.b.c.d) and 6to4 (2002:AABB:CCDD::) carry an IPv4 address inside.
  const nat64 = /^64:ff9b::(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (nat64) return privateV4(nat64[1]);
  const six = /^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4}):/.exec(v);
  if (six) { const a = parseInt(six[1], 16), b = parseInt(six[2], 16); return privateV4(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`); }
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return privateV4(mapped[1]);
  // The URL parser writes IPv4-mapped addresses in hex: ::ffff:7f00:1 is 127.0.0.1 (NAT64 too).
  const hex = /^(?:::ffff|64:ff9b:):([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v);
  if (hex) { const a = parseInt(hex[1], 16), b = parseInt(hex[2], 16); return privateV4(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`); }
  return false;
}

/** Null when the URL may be loaded, otherwise the reason it may not. */
export function blockedUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return 'not a web address'; }
  if (u.protocol === 'about:' || u.protocol === 'data:' || u.protocol === 'blob:') return null;
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return `${u.protocol} addresses are not allowed`;
  const host = u.hostname.replace(/\.$/, '');
  if (!host) return 'no host';
  if (INTERNAL_NAMES.test(host) || /\.(local|internal|localhost)$/i.test(host)) return 'internal addresses are not allowed';
  const bare = host.replace(/^\[|\]$/g, '');
  const kind = isIP(bare);
  if (kind === 4 && privateV4(bare)) return 'private addresses are not allowed';
  if (kind === 6 && privateV6(bare)) return 'private addresses are not allowed';
  // A single-label name (no dot) is a container or LAN name, never a public site.
  if (!kind && !host.includes('.')) return 'internal addresses are not allowed';
  return null;
}

/** "court.gov/search" -> "https://court.gov/search"; anything else unchanged. */
export function normalizeUrl(raw: string): string {
  const s = String(raw || '').trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;
  return `https://${s}`;
}

/** True when an IP address (v4 or v6) is not on the public internet. */
export function privateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return privateV4(ip);
  if (kind === 6) return privateV6(ip);
  return true;
}

type Resolver = (host: string) => Promise<string[]>;
const systemResolver: Resolver = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

// Page loads fire dozens of requests per host: remember answers briefly.
const cache = new Map<string, { why: string | null; until: number }>();
const CACHE_MS = 30_000;

/**
 * blockedUrl, then DNS: null when every address the host resolves to is
 * public. A name that does not resolve is refused (Chrome could not load it
 * either, and a resolver that fails here must not fail open).
 */
export async function blockedAfterLookup(raw: string, resolve: Resolver = systemResolver, now = Date.now()): Promise<string | null> {
  const first = blockedUrl(raw);
  if (first) return first;
  const u = new URL(raw);
  if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'ws:' && u.protocol !== 'wss:') return null;
  const host = u.hostname.replace(/\.$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  if (isIP(host)) return null; // a literal address was already checked
  const hit = cache.get(host);
  if (hit && hit.until > now) return hit.why;
  let why: string | null;
  try {
    const ips = await resolve(host);
    why = !ips.length ? 'that address does not resolve' : ips.some(privateAddress) ? 'that name points at a private address' : null;
  } catch {
    why = 'that address does not resolve';
  }
  if (cache.size > 5000) cache.clear();
  cache.set(host, { why, until: now + CACHE_MS });
  return why;
}
