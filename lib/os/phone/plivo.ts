// Plivo (the phone carrier): number format, webhook signatures and XML answers.
// Pure functions, no I/O, so they are unit tested against Plivo's own SDK values.
import { createHmac, timingSafeEqual } from 'node:crypto';

export { normalizePhone, formatPhone, DIAL_PREFIX, phoneForCountry } from './numbers';

/**
 * X-Plivo-Signature-V3 for a POST with no query string, as the Plivo SDK's
 * validateV3Signature computes it: url + "?" + sorted key+value pairs + "." +
 * nonce, HMAC-SHA256 with the auth token, base64.
 */
export function plivoSignature(url: string, params: Record<string, string>, nonce: string, token: string): string {
  const sorted = Object.keys(params).sort().map((key) => key + params[key]).join('');
  const base = (Object.keys(params).length ? `${url}?${sorted}` : url) + '.' + nonce;
  return createHmac('sha256', token).update(base).digest('base64');
}

/** The header may list one signature per active auth token, comma separated. */
export function validPlivoSignature(header: string, url: string, params: Record<string, string>, nonce: string, token: string): boolean {
  if (!header || !nonce || !token) return false;
  const expected = Buffer.from(plivoSignature(url, params, nonce, token));
  return header.split(',').some((candidate) => {
    const given = Buffer.from(candidate.trim());
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Refuse before answering: the carrier does not bill it. */
export const REJECT_XML = `${XML_HEAD}<Response><Hangup reason="rejected"/></Response>`;
export const HANGUP_XML = `${XML_HEAD}<Response><Hangup/></Response>`;

/** Bidirectional 8 kHz mu-law audio to our gateway; the call stays up until we end it. */
export function streamXml(url: string): string {
  return `${XML_HEAD}<Response><Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000">${esc(url)}</Stream></Response>`;
}

/** Read a number verification code aloud, digit by digit, twice. */
export function codeXml(code: string): string {
  const spaced = code.split('').join(', ');
  const say = `Your Council G P T verification code is ${spaced}. Again, your code is ${spaced}.`;
  return `${XML_HEAD}<Response><Wait length="1"/><Speak voice="WOMAN" language="en-US">${esc(say)}</Speak><Wait length="1"/><Speak voice="WOMAN" language="en-US">${esc(`Once more: ${spaced}. Goodbye.`)}</Speak><Hangup/></Response>`;
}
