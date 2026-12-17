import { describe, it, expect, vi, afterEach } from 'vitest';

const KEYS = ['SUBAGENT_MODEL', 'CASELAW_SUBAGENT_MODEL', 'COMPACTION_MODEL', 'ESCALATION_MODEL', 'CITATION_VERIFIER_MODEL'];
const saved = KEYS.map((k) => [k, process.env[k]] as const);

async function loadConfig(env: Record<string, string> = {}) {
  vi.resetModules();
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  const { config } = await import('../src/config.js');
  return config;
}

afterEach(() => {
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('model tier config', () => {
  it('defaults to the haiku/sonnet/opus ladder when unset', async () => {
    const config = await loadConfig();
    expect(config.subagentModel).toBe('haiku');
    expect(config.caselawSubagentModel).toBe('sonnet');
    expect(config.compactionModel).toBe('haiku');
    expect(config.escalationModel).toBe('opus');
    // Citation grounding needs real reading-comprehension judgment (does this
    // source support this claim?), not mechanical summarization — sonnet, not haiku.
    expect(config.citationVerifierModel).toBe('sonnet');
  });
  it('respects explicit overrides (full ids and aliases)', async () => {
    const config = await loadConfig({
      SUBAGENT_MODEL: 'claude-haiku-4-5-20251001',
      CASELAW_SUBAGENT_MODEL: 'inherit',
      COMPACTION_MODEL: 'sonnet',
      ESCALATION_MODEL: 'claude-opus-4-8',
      CITATION_VERIFIER_MODEL: 'inherit',
    });
    expect(config.subagentModel).toBe('claude-haiku-4-5-20251001');
    expect(config.caselawSubagentModel).toBe('inherit');
    expect(config.compactionModel).toBe('sonnet');
    expect(config.escalationModel).toBe('claude-opus-4-8');
    expect(config.citationVerifierModel).toBe('inherit');
  });
  it('treats empty as unset, except ESCALATION_MODEL="" which disables', async () => {
    const config = await loadConfig({
      SUBAGENT_MODEL: '',
      CASELAW_SUBAGENT_MODEL: ' ',
      COMPACTION_MODEL: '',
      ESCALATION_MODEL: '',
      CITATION_VERIFIER_MODEL: '',
    });
    expect(config.subagentModel).toBe('haiku');
    expect(config.caselawSubagentModel).toBe('sonnet');
    expect(config.compactionModel).toBe('haiku');
    expect(config.escalationModel).toBe('');
    expect(config.citationVerifierModel).toBe('sonnet');
  });
});
