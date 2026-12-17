import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_UPLOAD_BYTES, mimeFor, pickFileInput, readLimited, uploadName } from '../src/upload.js';

// Uploading a matter document into the page Lisa is on: the size limit, the
// file name, which input gets it, and the route keeping the service key and
// the address guard.
async function* chunks(...parts: Buffer[]) { for (const p of parts) yield p; }
const req = (headers: Record<string, string>, ...parts: Buffer[]) => Object.assign(chunks(...parts), { headers });

describe('upload into the remote browser', () => {
  it('reads up to 50 MB and refuses more, before reading it all when the size is declared', async () => {
    expect((await readLimited(req({}, Buffer.from('ab'), Buffer.from('cd')))).toString()).toBe('abcd');
    await expect(readLimited(req({ 'content-length': String(MAX_UPLOAD_BYTES + 1) }, Buffer.from('x')))).rejects.toMatchObject({ status: 413 });
    await expect(readLimited(req({}, Buffer.alloc(6), Buffer.alloc(6)), 10)).rejects.toMatchObject({ status: 413 });
    await expect(readLimited(req({}))).rejects.toMatchObject({ status: 400 });
    expect(MAX_UPLOAD_BYTES).toBe(50 * 1024 * 1024);
  });

  it('keeps only a safe file name', () => {
    expect(uploadName('../../etc/passwd')).toBe('passwd');
    expect(uploadName('C:\\docs\\Writ petition.pdf')).toBe('Writ petition.pdf');
    expect(uploadName('a<b>|c?.pdf')).toBe('abc.pdf');
    expect(uploadName('.hidden')).toBe('hidden');
    expect(uploadName('')).toBeNull();
    expect(mimeFor('writ.PDF')).toBe('application/pdf');
    expect(mimeFor('x.bin')).toBe('application/octet-stream');
  });

  it('sets the file on the named input, else the focused one, else the only one', async () => {
    const page = (o: { isFile?: boolean; focused?: boolean; count?: number }) => ({ byRef: async () => !!o.isFile, focused: async () => !!o.focused, count: async () => o.count ?? 0 });
    expect(await pickFileInput('e12', page({ isFile: true }))).toEqual({ by: 'ref', ref: 'e12' });
    await expect(pickFileInput('e12', page({ isFile: false }))).rejects.toMatchObject({ status: 400 });
    await expect(pickFileInput('#x', page({ isFile: true }))).rejects.toMatchObject({ status: 400 });
    expect(await pickFileInput(null, page({ focused: true, count: 3 }))).toEqual({ by: 'focused' });
    expect(await pickFileInput(null, page({ count: 1 }))).toEqual({ by: 'only' });
    await expect(pickFileInput(null, page({ count: 2 }))).rejects.toThrow(/more than one/);
    await expect(pickFileInput(null, page({ count: 0 }))).rejects.toThrow(/no file input/);
  });

  it('the route needs the service key, refuses while the lawyer drives, and checks the page against the guard', () => {
    const index = readFileSync(join(__dirname, '../src/index.ts'), 'utf8');
    const session = readFileSync(join(__dirname, '../src/session.ts'), 'utf8');
    expect(index).toMatch(/\(act\|state\|control\|task\|close\|forget\|upload\)\$/);
    // The key check comes after the path match and before any operation.
    expect(index.indexOf("req.headers['x-browser-key'] !== config.key")).toBeLessThan(index.indexOf("if (op === 'upload')"));
    expect(index).toMatch(/if \(s\.control === 'human'\) return send\(res, 409, \{ paused: true/);
    expect(session).toMatch(/async upload\([\s\S]*blockedAfterLookup\(p\.url\(\)\)/);
    expect(session).toContain("await ctx.route('**/*'");
  });
});
