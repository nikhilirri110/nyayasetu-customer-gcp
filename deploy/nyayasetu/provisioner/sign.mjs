// Console to provisioner request signatures: HMAC-SHA256 over "<ts>.<body>",
// hex, fresh within five minutes. Keep in step with lib/os/console.ts.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const sign = (key, ts, body) => createHmac('sha256', key).update(`${ts}.${body}`).digest('hex');

export function verify(key, ts, body, sig, now = Date.now()) {
  if (!key || key.length < 32 || !sig || !/^\d{13}$/.test(String(ts))) return false;
  if (Math.abs(now - Number(ts)) > 5 * 60_000) return false;
  const a = Buffer.from(sign(key, ts, body));
  const b = Buffer.from(String(sig));
  return a.length === b.length && timingSafeEqual(a, b);
}
