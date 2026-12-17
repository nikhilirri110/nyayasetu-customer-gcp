// The voice image copies only the lib/os files the gateway imports. A new
// import that is not copied crashes the container at start (2026-10-19).
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');

function voiceImports(): string[] {
  const dir = join(root, 'voice/src');
  const found = new Set<string>();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.ts')) continue;
    const src = readFileSync(join(dir, f), 'utf8');
    for (const m of src.matchAll(/from '(?:\.\.\/)+lib\/os\/([a-z0-9/-]+)(?:\.js)?'/g)) found.add(`lib/os/${m[1]}.ts`);
  }
  return [...found].sort();
}

describe('voice Dockerfile', () => {
  it('copies every lib/os file the gateway imports', () => {
    const docker = readFileSync(join(root, 'voice/Dockerfile'), 'utf8');
    const copied = docker.split('\n').filter((l) => l.startsWith('COPY lib/os/')).join(' ');
    const missing = voiceImports().filter((f) => !copied.includes(f));
    expect(missing).toEqual([]);
  });
});
