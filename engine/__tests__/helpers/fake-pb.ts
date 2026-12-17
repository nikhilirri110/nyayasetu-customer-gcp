// A small in-memory stand-in for the PocketBase client: enough for the engine
// code under test. Filters understand `field = "value"`, `!=`, `&&`, `||` and
// parentheses, and `<`, `<=`, `>`, `>=` against a quoted value when the row has
// the field (compared as strings); any other comparison counts as true.
type Row = Record<string, any> & { id: string };

function matches(row: Row, filter: string): boolean {
  const f = filter.trim();
  if (!f) return true;
  const split = (s: string, op: string) => {
    const parts: string[] = [];
    let depth = 0, inStr = false, cur = '';
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"') inStr = !inStr;
      if (!inStr && ch === '(') depth++;
      if (!inStr && ch === ')') depth--;
      if (!inStr && depth === 0 && s.startsWith(op, i)) { parts.push(cur); cur = ''; i += op.length - 1; continue; }
      cur += ch;
    }
    parts.push(cur);
    return parts;
  };
  const ors = split(f, '||');
  if (ors.length > 1) return ors.some((p) => matches(row, p));
  const ands = split(f, '&&');
  if (ands.length > 1) return ands.every((p) => matches(row, p));
  if (f.startsWith('(') && f.endsWith(')')) return matches(row, f.slice(1, -1));
  const m = f.match(/^([\w.]+)\s*(!?=|<=?|>=?)\s*"((?:[^"\\]|\\.)*)"$/);
  if (!m) return true;
  const v = String(row[m[1]] ?? '');
  switch (m[2]) {
    case '=': return v === m[3];
    case '!=': return v !== m[3];
    default:
      if (row[m[1]] === undefined || row[m[1]] === null || row[m[1]] === '') return true;
      return m[2] === '<' ? v < m[3] : m[2] === '<=' ? v <= m[3] : m[2] === '>' ? v > m[3] : v >= m[3];
  }
}

export function fakePb(seed: Record<string, Row[]> = {}) {
  const data: Record<string, Row[]> = {};
  for (const [k, v] of Object.entries(seed)) data[k] = v.map((r) => ({ ...r }));
  const rows = (name: string) => (data[name] ||= []);
  let n = 0;
  const pb: any = {
    data,
    filter: (expr: string, params: Record<string, unknown>) => expr.replace(/\{:(\w+)\}/g, (_, k) => JSON.stringify(params[k])),
    send: async () => ({}),
    collection: (name: string) => ({
      getFullList: async (o: any = {}) => rows(name).filter((r) => matches(r, o.filter || '')).map((r) => ({ ...r })),
      getList: async (_p: number, per: number, o: any = {}) => ({ items: rows(name).filter((r) => matches(r, o.filter || '')).slice(0, per).map((r) => ({ ...r })) }),
      getOne: async (id: string) => {
        const r = rows(name).find((x) => x.id === id);
        if (!r) throw Object.assign(new Error('not found'), { status: 404 });
        return { ...r };
      },
      update: async (id: string, patch: Record<string, unknown>) => {
        const r = rows(name).find((x) => x.id === id);
        if (!r) throw Object.assign(new Error('not found'), { status: 404 });
        Object.assign(r, JSON.parse(JSON.stringify(patch)));
        return { ...r };
      },
      delete: async (id: string) => {
        const i = rows(name).findIndex((x) => x.id === id);
        if (i < 0) throw Object.assign(new Error('not found'), { status: 404 });
        rows(name).splice(i, 1);
        return true;
      },
      create: async (rec: Record<string, unknown>) => {
        const r = { id: `new${++n}`, ...JSON.parse(JSON.stringify(rec)) };
        rows(name).push(r);
        return { ...r };
      },
    }),
  };
  return pb;
}
