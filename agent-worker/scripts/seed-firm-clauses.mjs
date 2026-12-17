/**
 * Seed the clause bank from the platform's built-in clause library.
 *
 * The repo has always held good, generic wording — 58 clauses in the agent's
 * clause-library skill, 27 more in the app bundle — but as files on disk it
 * could only ever be generic: nobody can edit it, nobody can approve it, and it
 * cannot record the one thing a negotiator actually needs — which side a clause
 * favours and what to fall back to.
 *
 * This script lifts those clauses into `firm_clauses`, where they become data:
 * searchable by the agent, editable in the admin console, and forkable per firm.
 * Each clause and its VARIANTS become separate rows joined by a fallback ladder,
 * because "mutual indemnification, falling back to unilateral" is exactly the
 * shape of a real negotiation and exactly what a flat library cannot express.
 *
 *   # platform defaults, visible to every firm on the deployment
 *   PB_URL=... PB_ADMIN_EMAIL=... PB_ADMIN_PASSWORD=... node scripts/seed-firm-clauses.mjs
 *
 *   # a private starter library for one firm, which they can then edit freely
 *   ... node scripts/seed-firm-clauses.mjs --org <orgId>
 *
 * Idempotent: a clause with the same title and owner is updated, not duplicated.
 * Embeddings are generated when OPENAI_API_KEY is set, so seeded clauses are
 * semantically searchable immediately; without it they are still found by
 * keyword.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { argv } from 'node:process';
import PocketBase from 'pocketbase';

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Two clause libraries exist in this repo, and they are not the same size.
 *
 *   agent-worker/skills/clause-library/clauses/*.md   58 clauses, richer,
 *       already written for the agent to read, with variants called out.
 *   lib/clause-library/clauses/*.ts                   27 clauses, the older
 *       TypeScript library the app bundles.
 *
 * The markdown one is the better source, so it is preferred and the TypeScript
 * one is the fallback for a checkout without the skills directory.
 */
const SKILL_CLAUSE_DIR = join(HERE, '..', 'skills', 'clause-library', 'clauses');
const TS_CLAUSE_DIR = join(HERE, '..', '..', 'lib', 'clause-library', 'clauses');

const PB_URL = process.env.PB_URL || process.env.POCKETBASE_URL || 'https://staging.us.councilgpt.com';
const EMAIL = process.env.PB_ADMIN_EMAIL || process.env.POCKETBASE_ADMIN_EMAIL;
const PASSWORD = process.env.PB_ADMIN_PASSWORD || process.env.POCKETBASE_ADMIN_PASSWORD;
const OPENAI_KEY = process.env.OPENAI_API_KEY || '';

const orgFlagIndex = process.argv.indexOf('--org');
const ORG_ID = orgFlagIndex > -1 ? process.argv[orgFlagIndex + 1] : '';

/** True when this file was executed directly, rather than imported for its parser. */
const RUN_DIRECTLY = argv[1] && import.meta.url === pathToFileURL(argv[1]).href;

/**
 * Parse the skill's markdown clause library.
 *
 * Shape, per clause:
 *
 *   ## <Clause name>
 *   - **id:** `slug`
 *   - **category:** indemnification
 *   - **description:** one line
 *   - **tags:** a, b, c
 *   **Text**
 *   <body>
 *   **Variant — <name>**
 *   <variant body>
 *
 * A variant becomes its own row joined to the parent by a fallback ladder,
 * because "mutual indemnification, falling back to unilateral" is the shape of
 * a real negotiation and exactly what a flat list cannot express.
 */
export function parseMarkdownClauses(source) {
  const out = [];
  // Split on H2, keeping each clause with its heading. The file's H1 preamble
  // has no '## ' so it falls away naturally.
  const sections = source.split(/\n(?=## )/).filter((part) => part.startsWith('## '));

  for (const section of sections) {
    const lines = section.split(/\r?\n/);
    const name = lines[0].replace(/^##\s+/, '').trim();
    if (!name) continue;

    const meta = {};
    for (const line of lines) {
      const m = line.match(/^-\s+\*\*([a-z]+):\*\*\s*(.*)$/i);
      if (m) meta[m[1].toLowerCase()] = m[2].replace(/^`|`$/g, '').trim();
    }

    const textIdx = lines.findIndex((l) => /^\*\*Text\*\*\s*$/.test(l.trim()));
    if (textIdx === -1) continue;

    const variants = [];
    const body = [];
    let current = body;
    for (let i = textIdx + 1; i < lines.length; i++) {
      const variant = lines[i].match(/^\*\*Variant\s*[—-]\s*(.+?)\*\*\s*$/);
      if (variant) {
        current = [];
        variants.push({ name: variant[1].trim(), lines: current });
        continue;
      }
      current.push(lines[i]);
    }

    const clean = (arr) => arr.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const text = clean(body);
    if (!text) continue;

    out.push({
      name,
      category: meta.category || '',
      description: meta.description || '',
      tags: (meta.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
      text,
      variants: variants.map((v) => ({ name: v.name, text: clean(v.lines) })).filter((v) => v.text),
    });
  }
  return out;
}

/**
 * Fallback: parse the clause arrays out of the TypeScript sources.
 *
 * Importing them would mean compiling app TypeScript with path aliases from
 * inside the worker package, for a one-off script. The array literal between
 * the outermost brackets is valid JavaScript on its own — no types inside it —
 * so it evaluates directly.
 */
function parseTypeScriptClauses(source, file) {
  const start = source.indexOf('[');
  const end = source.lastIndexOf(']');
  if (start === -1 || end === -1) {
    console.warn(`! ${file}: no array literal found, skipped`);
    return [];
  }
  try {
    const parsed = new Function(`return (${source.slice(start, end + 1)});`)();
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn(`! ${file}: could not evaluate (${err.message}), skipped`);
    return [];
  }
}

async function loadClauses() {
  // Prefer the skill's markdown library — twice the size, and already written
  // for the agent to read.
  try {
    const files = (await readdir(SKILL_CLAUSE_DIR)).filter(
      (f) => f.endsWith('.md') && f.toUpperCase() !== 'INDEX.MD',
    );
    const clauses = [];
    for (const file of files) {
      clauses.push(...parseMarkdownClauses(await readFile(join(SKILL_CLAUSE_DIR, file), 'utf8')));
    }
    if (clauses.length) {
      console.log(`Read ${clauses.length} clauses from the skill library (markdown).`);
      return clauses;
    }
    console.warn('! skill clause library parsed to nothing; falling back to the TypeScript library');
  } catch (err) {
    console.warn(`! skill clause library unavailable (${err.message}); using the TypeScript library`);
  }

  const files = (await readdir(TS_CLAUSE_DIR)).filter((f) => f.endsWith('.ts'));
  const clauses = [];
  for (const file of files) {
    clauses.push(...parseTypeScriptClauses(await readFile(join(TS_CLAUSE_DIR, file), 'utf8'), file));
  }
  console.log(`Read ${clauses.length} clauses from the TypeScript library.`);
  return clauses;
}

/**
 * Which side of the table a clause sits on.
 *
 * Inferred from wording rather than asked for, because the built-in library was
 * never annotated and hand-labelling every clause in a migration script would
 * be guesswork dressed as data. The inference is deliberately conservative:
 * anything it is not confident about comes out 'balanced', which is the honest
 * default and the one a lawyer will correct fastest if it is wrong.
 */
function inferPosition(clause) {
  const text = `${clause.name} ${clause.description} ${clause.text}`.toLowerCase();
  if (/\bmutual\b|\beach party\b|\bboth parties\b/.test(text)) return 'balanced';
  if (/\bsole\b|\bunlimited\b|\bwithout limitation\b|\bany and all\b/.test(text)) return 'favorable';
  if (/\bnotwithstanding\b.*\blimit/.test(text) || /\bcap(ped)?\b|\bexcluding\b/.test(text)) return 'concessive';
  return 'balanced';
}

const EMBED_ENDPOINT = 'https://api.openai.com/v1/embeddings';
const EMBEDDING_DIMS = 512;
const EMBEDDING_MODEL = 'text-embedding-3-small';

/** Same int8/base64 packing as lib/retrieval/quantize.ts — keep them identical. */
function packEmbedding(vec) {
  const src = Float32Array.from(vec);
  let sum = 0;
  for (let i = 0; i < src.length; i++) sum += src[i] * src[i];
  const norm = Math.sqrt(sum);
  if (norm > 0) for (let i = 0; i < src.length; i++) src[i] /= norm;

  let maxAbs = 0;
  for (let i = 0; i < src.length; i++) maxAbs = Math.max(maxAbs, Math.abs(src[i]));
  const scale = maxAbs > 0 ? maxAbs / 127 : 1;
  const q = new Int8Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const v = Math.round(src[i] / scale);
    q[i] = v > 127 ? 127 : v < -127 ? -127 : v;
  }
  return {
    embedding: Buffer.from(q.buffer, q.byteOffset, q.byteLength).toString('base64'),
    dims: src.length,
    scale,
  };
}

async function embed(texts) {
  if (!OPENAI_KEY) return null;
  const out = [];
  for (let i = 0; i < texts.length; i += 96) {
    const res = await fetch(EMBED_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: EMBEDDING_MODEL,
        input: texts.slice(i, i + 96).map((t) => t.slice(0, 8000)),
        dimensions: EMBEDDING_DIMS,
      }),
    });
    if (!res.ok) {
      console.warn(`! embedding request failed (${res.status}); seeding without vectors`);
      return null;
    }
    const body = await res.json();
    const ordered = [];
    for (const item of body.data) ordered[item.index] = item.embedding;
    out.push(...ordered.map(packEmbedding));
  }
  return out;
}

async function main() {
  const pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection('_superusers').authWithPassword(EMAIL, PASSWORD);
  console.log(`Authenticated as superuser on ${PB_URL}`);
  console.log(ORG_ID ? `Seeding a private library for org ${ORG_ID}` : 'Seeding PLATFORM DEFAULT clauses (org = "")');

  const source = await loadClauses();
  if (!source.length) {
    console.error('No clauses found — check lib/clause-library/clauses/.');
    process.exit(1);
  }

  // Flatten variants into their own rows, keeping the parent's title as the head
  // of the fallback ladder.
  const rows = [];
  for (const clause of source) {
    const tags = Array.isArray(clause.tags) ? clause.tags : [];
    const variantTitles = (clause.variants ?? []).map((v) => v.name);
    rows.push({
      title: clause.name,
      category: clause.category ?? '',
      jurisdiction: '',
      position: inferPosition(clause),
      body: clause.text ?? '',
      guidance: clause.description ?? '',
      tags,
      fallbacks: variantTitles,
    });
    for (const variant of clause.variants ?? []) {
      rows.push({
        title: variant.name,
        category: clause.category ?? '',
        jurisdiction: '',
        position: 'fallback',
        body: variant.text ?? '',
        guidance: `Fallback from "${clause.name}". ${clause.description ?? ''}`.trim(),
        tags,
        fallbacks: [],
      });
    }
  }

  const vectors = await embed(rows.map((r) => `${r.title}\n${r.guidance}\n${r.body}`));
  if (!vectors) console.log('(no OPENAI_API_KEY — clauses will be keyword-searchable only)');

  const ownerFilter = ORG_ID ? `org = "${ORG_ID}"` : 'org = ""';
  let created = 0;
  let updated = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const vector = vectors?.[i];
    const payload = {
      ...(ORG_ID ? { org: ORG_ID } : {}),
      title: row.title,
      category: row.category,
      jurisdiction: row.jurisdiction,
      position: row.position,
      body: row.body,
      guidance: row.guidance,
      tags: row.tags,
      // Fallback ladders are stored as TITLES here rather than ids: the ids do
      // not exist until the rows are written, and titles are what the tool
      // renders anyway.
      fallbacks: row.fallbacks,
      // Seeded wording is well-drafted but generic, so it ships APPROVED and
      // usable. A firm that wants to vet it can unapprove or fork any row.
      approved: true,
      usage_count: 0,
      ...(vector
        ? { embedding: vector.embedding, embedding_dims: vector.dims, embedding_scale: vector.scale }
        : {}),
    };

    const escaped = row.title.replace(/"/g, '\\"');
    const existing = await pb
      .collection('firm_clauses')
      .getFirstListItem(`${ownerFilter} && title = "${escaped}"`)
      .catch(() => null);

    if (existing) {
      await pb.collection('firm_clauses').update(existing.id, payload);
      updated++;
    } else {
      await pb.collection('firm_clauses').create(payload);
      created++;
    }
  }

  console.log(`\nClause bank seeded: ${created} created, ${updated} updated (${rows.length} total).`);
}

if (RUN_DIRECTLY) {
  if (!EMAIL || !PASSWORD) {
    console.error('Set PB_ADMIN_EMAIL and PB_ADMIN_PASSWORD (PocketBase superuser).');
    process.exit(1);
  }
  main().catch((err) => {
    console.error(err?.response ?? err);
    process.exit(1);
  });
}
