// Live-view tickets minted by the app (POST /api/os/browser/ticket) and verified
// here: HMAC-SHA256 with BROWSER_KEY over {u: user id, s: browser, exp}. The
// browser is a matter's (s = matter id, the app checked the lawyer is on its
// team) or the lawyer's own (s = user id). A ticket opens only that browser.
import { createHmac, timingSafeEqual } from 'node:crypto';

// f: the firm (optional): its browsers keep their profiles in their own directory.
export interface Ticket { u: string; s?: string; n?: string; f?: string; exp: number }

const b64 = (b: Buffer) => b.toString('base64url');

export function signTicket(t: Ticket, secret: string): string {
  const body = b64(Buffer.from(JSON.stringify(t)));
  return `${body}.${b64(createHmac('sha256', secret).update(body).digest())}`;
}

export function verifyTicket(raw: string, secret: string, now = Date.now()): Ticket | null {
  const [body, sig] = String(raw || '').split('.');
  if (!body || !sig || !secret) return null;
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Ticket;
    if (!t.u || !/^[a-z0-9]{6,40}$/.test(t.u) || (t.s !== undefined && !/^[a-z0-9]{6,40}$/.test(t.s)) || (t.f !== undefined && !/^[a-z0-9]{6,40}$/.test(t.f)) || typeof t.exp !== 'number' || t.exp < now) return null;
    return t;
  } catch {
    return null;
  }
}
