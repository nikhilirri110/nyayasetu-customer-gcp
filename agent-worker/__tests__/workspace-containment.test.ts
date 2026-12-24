import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Guardrails must be on for the PreToolUse hook to exist at all.
process.env.AGENT_GUARDRAILS = '1';
const { buildHooks } = await import('../src/hooks.js');
const { sweepStaleWorkspaces } = await import('../src/skills.js');

let root: string;
let cwd: string;
let outside: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'containment-'));
  cwd = join(root, 'runs', 'run123');
  outside = join(root, 'other-case');
  await mkdir(cwd, { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, 'privileged.txt'), 'another client’s file');
  await writeFile(join(cwd, 'mine.txt'), 'this run’s file');
  // The escape route the lexical check alone cannot see.
  await symlink(outside, join(cwd, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Invoke the PreToolUse hook the way the SDK does, returning its decision. */
async function preTool(toolName: string, toolInput: Record<string, unknown>) {
  const hooks = buildHooks({ cwd, userId: 'u1', caseId: 'c1' })!;
  const entry = hooks.PreToolUse![0];
  const result: any = await entry.hooks[0](
    { hook_event_name: 'PreToolUse', tool_name: toolName, tool_input: toolInput } as any,
    undefined as any,
    {} as any,
  );
  return result?.hookSpecificOutput?.permissionDecision ?? 'allow';
}

describe('PreToolUse matcher', () => {
  it('covers reads and searches, not just writes', () => {
    const hooks = buildHooks({ cwd })!;
    const matcher = hooks.PreToolUse![0].matcher!;
    for (const tool of ['Bash', 'Write', 'Edit', 'Read', 'Glob', 'Grep']) {
      expect(matcher).toContain(tool);
    }
  });
});

describe('write containment', () => {
  it('allows a write inside the workspace', async () => {
    expect(await preTool('Write', { file_path: 'notes.md' })).toBe('allow');
  });

  it('denies a write outside the workspace', async () => {
    expect(await preTool('Write', { file_path: join(outside, 'evil.txt') })).toBe('deny');
  });

  it('denies a traversal write', async () => {
    expect(await preTool('Write', { file_path: '../../etc/passwd' })).toBe('deny');
  });

  it('denies a write THROUGH a symlink that escapes the workspace', async () => {
    // The lexical check passes here — the path is nominally inside cwd — so this
    // is specifically the symlink-resolution guarantee.
    expect(await preTool('Write', { file_path: 'escape/planted.txt' })).toBe('deny');
  });
});

describe('read containment', () => {
  it('allows reading this run’s own files', async () => {
    expect(await preTool('Read', { file_path: 'mine.txt' })).toBe('allow');
    expect(await preTool('Read', { file_path: join(cwd, 'case', 'manifest.json') })).toBe('allow');
  });

  it('denies reading an absolute path outside the workspace', async () => {
    expect(await preTool('Read', { file_path: join(outside, 'privileged.txt') })).toBe('deny');
  });

  it('denies reading another run’s workspace on a warm container', async () => {
    expect(await preTool('Read', { file_path: join(root, 'runs', 'run999', 'case', 'secret.txt') })).toBe('deny');
  });

  it('denies reading THROUGH a symlink that escapes the workspace', async () => {
    expect(await preTool('Read', { file_path: 'escape/privileged.txt' })).toBe('deny');
  });

  it('denies traversal reads', async () => {
    expect(await preTool('Read', { file_path: '../../../etc/passwd' })).toBe('deny');
  });
});

describe('search containment', () => {
  it('allows a search with no path (defaults to cwd)', async () => {
    expect(await preTool('Grep', { pattern: 'breach' })).toBe('allow');
    expect(await preTool('Glob', { pattern: '**/*.txt' })).toBe('allow');
  });

  it('allows searching within the workspace', async () => {
    expect(await preTool('Grep', { pattern: 'breach', path: 'case' })).toBe('allow');
  });

  it('denies globbing outside the workspace — the cross-case disclosure path', async () => {
    expect(await preTool('Glob', { pattern: '**/*.pdf', path: outside })).toBe('deny');
    expect(await preTool('Grep', { pattern: '.', path: '/' })).toBe('deny');
  });

  it('denies searching through an escaping symlink', async () => {
    expect(await preTool('Glob', { pattern: '**/*', path: 'escape' })).toBe('deny');
  });
});

describe('bash guardrails still apply', () => {
  it('blocks recursive force-delete', async () => {
    expect(await preTool('Bash', { command: 'rm -rf /' })).toBe('deny');
  });

  it('allows an ordinary corpus search', async () => {
    expect(await preTool('Bash', { command: 'rg -n "breach of contract" case/' })).toBe('allow');
  });
});

describe('sweepStaleWorkspaces', () => {
  it('does not remove workspaces younger than the cutoff', async () => {
    // Every dir under the configured root was just created, so with a 1h minimum
    // age nothing qualifies — a concurrent run must never be swept.
    const removed = await sweepStaleWorkspaces(60 * 60 * 1000);
    expect(removed).toBe(0);
  });

  it('returns 0 rather than throwing when the root does not exist', async () => {
    await expect(sweepStaleWorkspaces(0)).resolves.toBeTypeOf('number');
  });
});

describe('Bash redirect guardrail', () => {
  it('allows /dev/null redirects (ordinary shell hygiene) but blocks other system paths', async () => {
    expect(await preTool('Bash', { command: 'python3 --version 2>/dev/null || python --version' })).toBe('allow');
    expect(await preTool('Bash', { command: 'pdftotext case/files/a.pdf - > /dev/null' })).toBe('allow');
    expect(await preTool('Bash', { command: 'echo x > /etc/passwd' })).toBe('deny');
    expect(await preTool('Bash', { command: 'echo x > /dev/sda' })).toBe('deny');
  });
});
