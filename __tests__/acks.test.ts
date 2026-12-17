import { describe, expect, it } from 'vitest';
import { ACK_TEXT as APP_TEXT } from '@/lib/os/ack-text';
import { ackPayloadHash as appHash } from '@/lib/os/acks';
import { ACK_TEXT as ENGINE_TEXT, ackPayloadHash as engineHash } from '../engine/src/acks';

// The acknowledgement text is exact (spec section 9) and the app and the
// engine hash a payload the same way, so a request Nyaya Setu makes in its browser
// is the one the advocate gives in the app.
const payload = {
  site: 'filing.ecourts.gov.in', url: 'https://filing.ecourts.gov.in/pdedev/x', action: 'Submit: "e-File Case" (file the writ)',
  fields: [{ label: 'Petitioner', value: 'Lakshmi Devi' }, { label: 'Case type', value: 'W.P.' }],
  documents: [{ name: 'writ.pdf', sha256: 'a'.repeat(64), pages: 12, size: 1000 }], fee: 'Rs. 250',
};

describe('acknowledgement text and hash', () => {
  it('is the exact text, in both copies', () => {
    expect(APP_TEXT).toBe('I have checked this and I want Nyaya Setu to proceed. I understand Nyaya Setu can make mistakes and I am responsible for what is filed.');
    expect(ENGINE_TEXT).toBe(APP_TEXT);
  });

  it('hashes the same in the app and the engine', () => {
    expect(appHash(payload)).toBe(engineHash(payload));
    expect(appHash(payload)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('changes with any field, document or the fee; not with the url, names or sizes', () => {
    const h = appHash(payload);
    expect(appHash({ ...payload, fields: [{ label: 'Petitioner', value: 'Lakshmi' }, payload.fields[1]] })).not.toBe(h);
    expect(appHash({ ...payload, documents: [{ ...payload.documents[0], sha256: 'b'.repeat(64) }] })).not.toBe(h);
    expect(appHash({ ...payload, fee: 'Rs. 500' })).not.toBe(h);
    expect(appHash({ ...payload, action: 'Pay' })).not.toBe(h);
    expect(appHash({ ...payload, url: 'https://filing.ecourts.gov.in/pdedev/y', documents: [{ ...payload.documents[0], name: 'other.pdf', size: 1 }] })).toBe(h);
    expect(appHash({ ...payload, site: 'FILING.ecourts.gov.in' })).toBe(h);
  });
});
