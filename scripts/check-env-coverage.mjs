#!/usr/bin/env node
// CI and pre-push: every variable docker-compose.prod.yml reads must be listed
// in deploy/env.schema (so a new one cannot reach a server unannounced), and
// every listed one must still be read (so the list does not rot).
import { readFileSync } from 'node:fs';

const compose = readFileSync('docker-compose.prod.yml', 'utf8');
const schema = readFileSync('deploy/env.schema', 'utf8');
const used = new Set([...compose.matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]));
const listed = new Set(schema.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/)[0]));

const unlisted = [...used].filter((v) => !listed.has(v)).sort();
const unused = [...listed].filter((v) => !used.has(v)).sort();
for (const v of unlisted) console.error(`not in deploy/env.schema: ${v} (add a row saying which site needs it)`);
for (const v of unused) console.error(`listed but not read by docker-compose.prod.yml: ${v}`);
if (unlisted.length || unused.length) process.exit(1);
console.log(`env schema covers all ${used.size} variables in docker-compose.prod.yml`);
