// The India site says "case" where the US site says "matter" (lib/os/country.ts
// terms()). A hard-coded "matter" in what a person reads would show on the
// India site too, so this scans the OS screens' JSX: text between tags, the
// readable attributes (labels, titles, placeholders) and strings or templates
// placed straight into JSX. Identifiers, routes and field names are not JSX
// text, so they are not flagged. Write {terms().matter} instead.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from '@babel/parser';

const ROOT = join(__dirname, '..');
const DIRS = ['components/os', 'app/(os)'];
const READABLE_ATTRS = new Set(['aria-label', 'title', 'placeholder', 'alt', 'label', 'hint', 'body', 'meta', 'lede', 'description', 'heading']);
// A noun "matter", not an idiom ("no matter what") or part of an identifier.
const NOUN = /(?<![\w\-/.@#$:])matters?(?![\w\-/@=~(.])/i;
const IDIOM = /\bno matter\b|\bsubject matter\b|\bwhat matters\b/i;

/** file:line: text that is allowed to say "matter" (none today). */
const ALLOW = new Set<string>([]);

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (p.endsWith('.tsx')) out.push(p);
  }
  return out;
}

type Node = { type: string; [k: string]: any };

/** Visits every node with its parent and whether it is placed straight into JSX (through ?: and && only). */
function walk(node: unknown, visit: (n: Node, parent: Node | null, inJsx: boolean) => void, parent: Node | null = null, inJsx = false) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) walk(n, visit, parent, inJsx); return; }
  const n = node as Node;
  if (typeof n.type !== 'string') return;
  visit(n, parent, inJsx);
  for (const [k, v] of Object.entries(n)) {
    if (k === 'loc' || k === 'start' || k === 'end' || k === 'extra' || !v || typeof v !== 'object') continue;
    const passes = n.type === 'JSXExpressionContainer'
      || (inJsx && n.type === 'ConditionalExpression' && k !== 'test')
      || (inJsx && n.type === 'LogicalExpression' && k === 'right');
    walk(v, visit, n, passes);
  }
}

function hardCoded(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  const ast = parse(src, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  const hits: string[] = [];
  const flag = (n: Node, text: string) => {
    if (!NOUN.test(text) || IDIOM.test(text)) return;
    const at = `${relative(ROOT, file)}:${n.loc.start.line}`;
    if (!ALLOW.has(at)) hits.push(`${at}: ${text.trim().replace(/\s+/g, ' ').slice(0, 100)}`);
  };
  walk(ast.program, (n, parent, inJsx) => {
    if (n.type === 'JSXText') flag(n, n.value);
    else if (n.type === 'JSXAttribute' && n.value?.type === 'StringLiteral' && READABLE_ATTRS.has(n.name?.name)) flag(n.value, n.value.value);
    else if (inJsx && n.type === 'StringLiteral' && parent?.type !== 'JSXAttribute') flag(n, n.value);
    else if (inJsx && n.type === 'TemplateLiteral') flag(n, n.quasis.map((q: Node) => q.value.cooked).join(' '));
  });
  return hits;
}

describe('no hard-coded "matter" on the OS screens', () => {
  it('JSX text, readable attributes and JSX strings use terms()', () => {
    const hits = DIRS.flatMap((d) => files(join(ROOT, d))).flatMap(hardCoded);
    expect(hits).toEqual([]);
  });

  it('catches what it is meant to catch, and leaves identifiers alone', () => {
    const probe = (code: string) => {
      const ast = parse(code, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
      const out: string[] = [];
      walk(ast.program, (n, _parent, inJsx) => {
        if (n.type === 'JSXText' && NOUN.test(n.value) && !IDIOM.test(n.value)) out.push(n.value.trim());
        if (n.type === 'JSXAttribute' && n.value?.type === 'StringLiteral' && READABLE_ATTRS.has(n.name?.name) && NOUN.test(n.value.value)) out.push(n.value.value);
        if (inJsx && n.type === 'StringLiteral' && NOUN.test(n.value)) out.push(n.value);
      });
      return out;
    };
    expect(probe('const a = <p>Open matter</p>;')).toEqual(['Open matter']);
    expect(probe('const a = <input placeholder="Search matters" />;')).toEqual(['Search matters']);
    expect(probe("const a = <p>{x ? 'Matter' : null}</p>;")).toEqual(['Matter']);
    expect(probe('const a = <Link href="/matters/new">New {terms().matter}</Link>;')).toEqual([]);
    expect(probe("const a = <p data-k=\"matter\">{m.matter_id} {useLiveList('matters')} {x === 'matter' && 'Ok'}</p>;")).toEqual([]);
    expect(probe('const a = <p>No matter what</p>;')).toEqual([]);
  });
});
