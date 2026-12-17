// A small in-memory stand-in for the PocketBase admin client, for route and
// server tests. Filters understand =, !=, <, <=, >, >=, ~ (array contains or
// substring), &&, || and parentheses, with quoted strings, numbers and
// true/false. Dates compare as strings, as PocketBase stores them. create and
// update take an object or FormData (files are kept by name; "field+" appends,
// "field-" removes).
type Row = Record<string, any> & { id: string };

const stamp = () => new Date().toISOString().replace('T', ' ');

function split(s: string, op: string): string[] {
  const parts: string[] = [];
  let depth = 0, inStr = false, cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"' && s[i - 1] !== '\\') inStr = !inStr;
    if (!inStr && ch === '(') depth++;
    if (!inStr && ch === ')') depth--;
    if (!inStr && depth === 0 && s.startsWith(op, i)) { parts.push(cur); cur = ''; i += op.length - 1; continue; }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

function wrapped(f: string): boolean {
  if (!f.startsWith('(') || !f.endsWith(')')) return false;
  let depth = 0, inStr = false;
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '"' && f[i - 1] !== '\\') inStr = !inStr;
    if (inStr) continue;
    if (f[i] === '(') depth++;
    if (f[i] === ')') depth--;
    if (depth === 0 && i < f.length - 1) return false;
  }
  return true;
}

export function matches(row: Row, filter: string): boolean {
  const f = filter.trim();
  if (!f) return true;
  if (wrapped(f)) return matches(row, f.slice(1, -1));
  const ors = split(f, '||');
  if (ors.length > 1) return ors.some((p) => matches(row, p));
  const ands = split(f, '&&');
  if (ands.length > 1) return ands.every((p) => matches(row, p));
  const m = f.match(/^([\w.]+)\s*(!=|<=|>=|=|<|>|~)\s*(.+)$/);
  if (!m) throw new Error(`fake-pb cannot read filter: ${f}`);
  const raw = m[3].trim();
  const want: unknown = raw.startsWith('"') ? JSON.parse(raw) : raw === 'true' ? true : raw === 'false' ? false : Number(raw);
  const have = row[m[1]];
  // Like PocketBase's LIKE on a JSON column: an array of objects matches on its text.
  if (m[2] === '~') return Array.isArray(have) ? have.includes(want) || have.some((x) => x && typeof x === 'object' && JSON.stringify(x).includes(String(want))) : String(have ?? '').includes(String(want));
  if (typeof want === 'boolean') return m[2] === '=' ? !!have === want : !!have !== want;
  const v = typeof want === 'number' ? Number(have ?? 0) : String(have ?? '');
  switch (m[2]) {
    case '=': return v === want;
    case '!=': return v !== want;
    case '<': return v < (want as any);
    case '<=': return v <= (want as any);
    case '>': return v > (want as any);
    default: return v >= (want as any);
  }
}

function plain(input: any, existing: Row | null): Record<string, any> {
  const out: Record<string, any> = {};
  const entries: [string, any][] = typeof FormData !== 'undefined' && input instanceof FormData ? [...input.entries()] : Object.entries(input);
  const seen = new Set<string>();
  for (const [k, v] of entries) {
    const value = typeof Blob !== 'undefined' && v instanceof Blob ? (v as File).name || 'blob' : v;
    // A key repeated in a form is a list (several files on a multi-file field).
    if (!k.endsWith('+') && !k.endsWith('-') && seen.has(k)) { out[k] = [...(Array.isArray(out[k]) ? out[k] : [out[k]]), value]; continue; }
    seen.add(k);
    if (k.endsWith('-')) {
      // "field-": remove these values (PocketBase's way to drop some files of a multi-file field).
      const key = k.slice(0, -1);
      const drop = new Set(Array.isArray(value) ? value : [value]);
      const cur = out[key] ?? existing?.[key];
      out[key] = (Array.isArray(cur) ? cur : cur ? [cur] : []).filter((x: any) => !drop.has(x));
    } else if (k.endsWith('+')) {
      const key = k.slice(0, -1);
      const cur = out[key] ?? existing?.[key];
      out[key] = typeof value === 'number' ? Number(cur || 0) + value : [...(Array.isArray(cur) ? cur : cur ? [cur] : []), value];
    } else out[k] = value;
  }
  return JSON.parse(JSON.stringify(out));
}

export function fakePb(seed: Record<string, Row[]> = {}) {
  const data: Record<string, Row[]> = {};
  const blobs: Record<string, Blob[]> = {};
  for (const [k, v] of Object.entries(seed)) data[k] = v.map((r) => ({ created: stamp(), updated: stamp(), ...r }));
  const rows = (name: string) => (data[name] ||= []);
  let n = 0;
  const notFound = () => Object.assign(new Error('not found'), { status: 404 });
  const keepBlobs = (name: string, id: string, input: any) => {
    if (typeof FormData === 'undefined' || !(input instanceof FormData)) return;
    for (const [, v] of input.entries()) if (v instanceof Blob) (blobs[`${name}/${id}`] ||= []).push(v);
  };
  const pb: any = {
    data,
    blobs,
    filter: (expr: string, params: Record<string, unknown>) => expr.replace(/\{:(\w+)\}/g, (_, k) => JSON.stringify(params[k])),
    collection: (name: string) => ({
      getFullList: async (o: any = {}) => rows(name).filter((r) => matches(r, o.filter || '')).map((r) => ({ ...r })),
      getList: async (_p: number, per: number, o: any = {}) => {
        let list = rows(name).filter((r) => matches(r, o.filter || ''));
        if (o.sort) { const k = String(o.sort).replace(/^-/, ''); list = [...list].sort((a, b) => String(a[k]).localeCompare(String(b[k])) * (String(o.sort).startsWith('-') ? -1 : 1)); }
        return { items: list.slice(0, per).map((r) => ({ ...r })) };
      },
      getFirstListItem: async (filter: string) => {
        const r = rows(name).find((x) => matches(x, filter));
        if (!r) throw notFound();
        return { ...r };
      },
      getOne: async (id: string) => {
        const r = rows(name).find((x) => x.id === id);
        if (!r) throw notFound();
        return { ...r };
      },
      create: async (input: any) => {
        const id = `new${String(++n).padStart(12, '0')}`;
        const r = { id, created: stamp(), updated: stamp(), ...plain(input, null) };
        rows(name).push(r);
        keepBlobs(name, id, input);
        return { ...r };
      },
      update: async (id: string, input: any) => {
        const r = rows(name).find((x) => x.id === id);
        if (!r) throw notFound();
        Object.assign(r, plain(input, r), { updated: stamp() });
        keepBlobs(name, id, input);
        return { ...r };
      },
      delete: async (id: string) => {
        const i = rows(name).findIndex((x) => x.id === id);
        if (i < 0) throw notFound();
        rows(name).splice(i, 1);
        return true;
      },
    }),
  };
  return pb;
}
