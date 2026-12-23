import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync(new URL('../infra/v5/pocketbase/pb_hooks/os_mail.pb.js', import.meta.url), 'utf8');
const base = { to: { address: 'admin@example.com' }, subject: 'GCP guide', html: '<p>Review</p>', text: 'Review' };
const filename = 'nyayasetu-gcp-setup-ab-law.docx';
const attachment = { filename, bytes: [80, 75, 3, 4, 9, 1] };

function hook({ suppressed = false, enabled = true, fail = false } = {}) {
  const handlers = new Map();
  const reader = { close: vi.fn() };
  const fileFromBytes = vi.fn(() => ({ reader: { open: () => reader } }));
  const send = vi.fn(() => { if (fail) throw new Error('SMTP failed'); });
  const auth = {};
  runInNewContext(source, {
    routerAdd: (method, path, fn, middleware) => {
      expect(method).toBe('POST'); expect(middleware).toBe(auth); handlers.set(path, fn);
    },
    $apis: { requireSuperuserAuth: () => auth },
    $filesystem: { fileFromBytes },
    BadRequestError: Error,
    MailerMessage: function (props) { Object.assign(this, props); },
    console: { log: vi.fn() },
  });
  const run = (body, path = body.attachment ? '/api/os/mail/setup-guide' : '/api/os/mail') => handlers.get(path)({
    request: { url: { path } },
    requestInfo: () => ({ body }),
    app: {
      settings: () => ({ smtp: { enabled }, meta: { senderAddress: 'sender@example.com', senderName: 'Nyaya Setu' } }),
      findFirstRecordByData: () => { if (!suppressed) throw new Error('not found'); return {}; },
      newMailClient: () => ({ send }),
    },
    noContent: status => status,
    json: status => status,
  });
  return { run, send, fileFromBytes, reader };
}

describe('PocketBase setup guide attachment', () => {
  it('continues to send previous emails with no attachment', () => {
    const h = hook();
    expect(h.run(base)).toBe(204);
    expect(h.send.mock.calls[0][0].attachments).toBeUndefined();
    expect(h.fileFromBytes).not.toHaveBeenCalled();
  });

  it('requires an attachment on the versioned setup-guide route', () => {
    const h = hook();
    expect(() => h.run(base, '/api/os/mail/setup-guide')).toThrow('Setup document required');
    expect(h.send).not.toHaveBeenCalled();
  });

  it('opens the supplied bytes in memory and closes after send', () => {
    const h = hook();
    expect(h.run({ ...base, attachment })).toBe(204);
    expect(h.fileFromBytes).toHaveBeenCalledWith(attachment.bytes, filename);
    expect(h.send.mock.calls[0][0].attachments[filename]).toBe(h.reader);
    expect(h.reader.close).toHaveBeenCalledOnce();
  });

  it('closes the reader when SMTP throws', () => {
    const h = hook({ fail: true });
    expect(() => h.run({ ...base, attachment })).toThrow('SMTP failed');
    expect(h.reader.close).toHaveBeenCalledOnce();
  });

  it.each([
    { ...attachment, filename: '../../private.docx' },
    { ...attachment, bytes: [0, 1, 2, 3] },
    { ...attachment, bytes: [80, 75, 3, 4, 256] },
    { ...attachment, bytes: [...attachment.bytes, ...Array(262144).fill(0)] },
  ])('rejects unsafe attachment input', value => {
    const h = hook();
    expect(() => h.run({ ...base, attachment: value })).toThrow('Invalid setup document');
    expect(h.send).not.toHaveBeenCalled();
    expect(h.fileFromBytes).not.toHaveBeenCalled();
  });

  it('honors existing suppression and missing SMTP', () => {
    for (const [options, code] of [[{ suppressed: true }, 409], [{ enabled: false }, 503]]) {
      const h = hook(options);
      expect(h.run({ ...base, attachment })).toBe(code);
      expect(h.send).not.toHaveBeenCalled();
    }
  });
});
