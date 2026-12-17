// A small streaming zip writer for exports (engine/src/workflow/exit.ts).
// Entries are written one at a time straight to a file, so a whole firm can be
// exported with only one document in memory (PocketBase files are 50 MB at
// most). Text is deflated; documents are stored as they are (PDF, DOCX and
// images are already compressed). ZIP64 is used when the archive passes 4 GB
// or 65,535 entries, so very large firms still open in every unzip tool.
import { deflateRawSync } from 'node:zlib';
import * as zlib from 'node:zlib';
import { open, type FileHandle } from 'node:fs/promises';

const U32 = 0xffffffff;
const U16 = 0xffff;

let table: Uint32Array | null = null;
export function crc32(buf: Uint8Array): number {
  const native = (zlib as any).crc32 as ((b: Uint8Array) => number) | undefined;
  if (typeof native === 'function') return native(buf) >>> 0;
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d: Date): { time: number; date: number } {
  const y = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** One path segment safe on Windows, macOS and Linux. */
export function safeName(s: string, max = 120): string {
  const clean = String(s || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '');
  if (!clean) return 'untitled';
  if (clean.length <= max) return clean;
  const dot = clean.lastIndexOf('.');
  const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : '';
  return clean.slice(0, max - ext.length).trim() + ext;
}

export interface ZipSink { write(buf: Buffer): Promise<void>; close(): Promise<void> }

export async function fileSink(path: string): Promise<ZipSink> {
  const fh: FileHandle = await open(path, 'w');
  return {
    async write(buf) { let off = 0; while (off < buf.length) { const { bytesWritten } = await fh.write(buf, off, buf.length - off); off += bytesWritten; } },
    async close() { await fh.close(); },
  };
}

/** Collects everything in memory: tests and small archives only. */
export function memorySink(): ZipSink & { buffer(): Buffer } {
  const parts: Buffer[] = [];
  return { async write(b) { parts.push(Buffer.from(b)); }, async close() {}, buffer: () => Buffer.concat(parts) };
}

interface Entry { name: Buffer; crc: number; csize: number; usize: number; method: number; offset: number; time: number; date: number }

const TEXT = /\.(json|md|txt|csv|html?|xml)$/i;

export class ZipWriter {
  private entries: Entry[] = [];
  private offset = 0;
  private names = new Set<string>();
  private done = false;

  constructor(private sink: ZipSink, private opts: { forceZip64?: boolean } = {}) {}

  get bytes() { return this.offset; }
  get count() { return this.entries.length; }

  /** A path not used yet in this archive (adds " (2)", " (3)"... before the extension). */
  unique(path: string): string {
    let p = path.replace(/^\/+/, '');
    if (this.names.has(p.toLowerCase())) {
      const dot = p.lastIndexOf('.');
      const slash = p.lastIndexOf('/');
      const [stem, ext] = dot > slash + 1 ? [p.slice(0, dot), p.slice(dot)] : [p, ''];
      let n = 2;
      while (this.names.has(`${stem} (${n})${ext}`.toLowerCase())) n++;
      p = `${stem} (${n})${ext}`;
    }
    this.names.add(p.toLowerCase());
    return p;
  }

  /** Add one file. Returns the path actually used (deduplicated). */
  async add(path: string, data: Buffer | string, when = new Date()): Promise<string> {
    if (this.done) throw new Error('zip already finished');
    const used = this.unique(path);
    const raw = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    let body = raw;
    let method = 0;
    if (TEXT.test(used) && raw.length > 64) {
      const z = deflateRawSync(raw, { level: 6 });
      if (z.length < raw.length) { body = z; method = 8; }
    }
    const name = Buffer.from(used, 'utf8');
    const { time, date } = dosTime(when);
    const e: Entry = { name, crc: crc32(raw), csize: body.length, usize: raw.length, method, offset: this.offset, time, date };
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x0800, 6); // UTF-8 names
    h.writeUInt16LE(method, 8);
    h.writeUInt16LE(time, 10);
    h.writeUInt16LE(date, 12);
    h.writeUInt32LE(e.crc, 14);
    h.writeUInt32LE(e.csize, 18);
    h.writeUInt32LE(e.usize, 22);
    h.writeUInt16LE(name.length, 26);
    h.writeUInt16LE(0, 28);
    await this.put(h);
    await this.put(name);
    await this.put(body);
    this.entries.push(e);
    return used;
  }

  private async put(b: Buffer) { await this.sink.write(b); this.offset += b.length; }

  async finish(): Promise<number> {
    if (this.done) return this.offset;
    this.done = true;
    const cdStart = this.offset;
    for (const e of this.entries) {
      const big = e.offset >= U32 || !!this.opts.forceZip64;
      const extra = big ? Buffer.alloc(12) : Buffer.alloc(0);
      if (big) { extra.writeUInt16LE(0x0001, 0); extra.writeUInt16LE(8, 2); extra.writeBigUInt64LE(BigInt(e.offset), 4); }
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0);
      c.writeUInt16LE((3 << 8) | 45, 4); // made by: Unix, 4.5
      c.writeUInt16LE(big ? 45 : 20, 6);
      c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(e.method, 10);
      c.writeUInt16LE(e.time, 12);
      c.writeUInt16LE(e.date, 14);
      c.writeUInt32LE(e.crc, 16);
      c.writeUInt32LE(e.csize, 20);
      c.writeUInt32LE(e.usize, 24);
      c.writeUInt16LE(e.name.length, 28);
      c.writeUInt16LE(extra.length, 30);
      c.writeUInt16LE(0, 32);
      c.writeUInt16LE(0, 34);
      c.writeUInt16LE(0, 36);
      c.writeUInt32LE((0o100644 << 16) >>> 0, 38);
      c.writeUInt32LE(big ? U32 : e.offset, 42);
      await this.put(c);
      await this.put(e.name);
      if (extra.length) await this.put(extra);
    }
    const cdSize = this.offset - cdStart;
    const n = this.entries.length;
    const zip64 = !!this.opts.forceZip64 || n >= U16 || cdStart >= U32 || cdSize >= U32;
    if (zip64) {
      const at = this.offset;
      const r = Buffer.alloc(56);
      r.writeUInt32LE(0x06064b50, 0);
      r.writeBigUInt64LE(44n, 4);
      r.writeUInt16LE(45, 12);
      r.writeUInt16LE(45, 14);
      r.writeUInt32LE(0, 16);
      r.writeUInt32LE(0, 20);
      r.writeBigUInt64LE(BigInt(n), 24);
      r.writeBigUInt64LE(BigInt(n), 32);
      r.writeBigUInt64LE(BigInt(cdSize), 40);
      r.writeBigUInt64LE(BigInt(cdStart), 48);
      await this.put(r);
      const l = Buffer.alloc(20);
      l.writeUInt32LE(0x07064b50, 0);
      l.writeUInt32LE(0, 4);
      l.writeBigUInt64LE(BigInt(at), 8);
      l.writeUInt32LE(1, 16);
      await this.put(l);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(zip64 ? U16 : n, 8);
    end.writeUInt16LE(zip64 ? U16 : n, 10);
    end.writeUInt32LE(zip64 ? U32 : cdSize, 12);
    end.writeUInt32LE(zip64 ? U32 : cdStart, 16);
    end.writeUInt16LE(0, 20);
    await this.put(end);
    await this.sink.close();
    return this.offset;
  }
}
