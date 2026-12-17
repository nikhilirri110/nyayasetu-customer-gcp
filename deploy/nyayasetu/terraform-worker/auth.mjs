import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_SKEW_MS = 5 * 60_000;

export function signRequest(key, timestamp, method, path, body) {
  const message = `${timestamp}.${method.toUpperCase()}.${path}.${body}`;
  return createHmac('sha256', key).update(message).digest('hex');
}

export function verifyRequest(key, timestamp, method, path, body, signature, now = Date.now()) {
  if (
    typeof key !== 'string'
    || key.length < 32
    || !/^\d{13}$/.test(String(timestamp))
    || Math.abs(now - Number(timestamp)) > MAX_SKEW_MS
    || typeof signature !== 'string'
    || !/^[a-f0-9]{64}$/.test(signature)
  ) return false;
  const expected = Buffer.from(signRequest(key, timestamp, method, path, body));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
