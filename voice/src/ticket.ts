// Short-lived session tickets minted by the app (POST /api/os/voice/session)
// and verified here. HMAC-SHA256 over the payload with VOICE_SECRET.
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface Ticket {
  u: string;      // user id
  n: string;      // user name
  r: string;      // role
  f: string;      // firm id
  fn: string;     // firm name
  lang: string;   // VoiceLanguage
  page: string;   // page the pet was opened on
  c?: 'US' | 'IN'; // site country (COUNTRY_CODE)
  exp: number;    // epoch ms
}

const b64 = (b: Buffer) => b.toString('base64url');
const spent = new Map<string, number>();

export function signTicket(t: Ticket, secret: string): string {
  const body = b64(Buffer.from(JSON.stringify(t)));
  return `${body}.${b64(createHmac('sha256', secret).update(body).digest())}`;
}

export function verifyTicket(raw: string, secret: string, now = Date.now()): Ticket | null {
  const [body, sig] = String(raw || '').split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Ticket;
    if (!t.u || !t.f || typeof t.exp !== 'number' || t.exp < now) return null;
    // Single use: a replayed socket URL finds its signature already spent.
    for (const [k, exp] of spent) if (exp < now) spent.delete(k);
    if (spent.has(sig)) return null;
    spent.set(sig, t.exp);
    return t;
  } catch {
    return null;
  }
}
