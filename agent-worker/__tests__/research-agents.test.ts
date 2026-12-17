import { describe, it, expect, vi, afterEach } from 'vitest';

const KEYS = ['SUBAGENT_MODEL', 'CASELAW_SUBAGENT_MODEL', 'ESCALATION_MODEL'];
const saved = KEYS.map((k) => [k, process.env[k]] as const);

async function load(env: Record<string, string> = {}) {
  vi.resetModules();
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  return await import('../src/research-agents.js');
}

afterEach(() => {
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

type AgentDef = { model?: string; tools?: string[]; maxTurns?: number };

describe('buildResearchAgents model tiers', () => {
  it('puts simple researchers on subagentModel, case-law on caselawSubagentModel', async () => {
    const { buildResearchAgents } = await load();
    const agents = buildResearchAgents({ courtListenerEnabled: true, indianKanoonEnabled: false, indiaCodeEnabled: false }) as Record<string, AgentDef>;
    expect(agents['case-file-researcher'].model).toBe('haiku');
    expect(agents['web-researcher'].model).toBe('haiku');
    expect(agents['case-law-researcher'].model).toBe('sonnet');
  });
  it('defines deep-researcher on the escalation model with the union of research tools', async () => {
    const { buildResearchAgents } = await load();
    const agents = buildResearchAgents({ courtListenerEnabled: true, indianKanoonEnabled: false, indiaCodeEnabled: false }) as Record<string, AgentDef>;
    const deep = agents['deep-researcher'];
    expect(deep.model).toBe('opus');
    expect(deep.tools).toEqual(
      expect.arrayContaining(['mcp__councilgpt__fetch_file_content', 'WebSearch', 'WebFetch']),
    );
    expect(deep.tools!.some((t) => t.startsWith('mcp__courtlistener'))).toBe(true);
  });
  it('omits CourtListener pieces when disabled', async () => {
    const { buildResearchAgents } = await load();
    const agents = buildResearchAgents({ courtListenerEnabled: false, indianKanoonEnabled: false, indiaCodeEnabled: false }) as Record<string, AgentDef>;
    expect(agents['case-law-researcher']).toBeUndefined();
    expect(agents['deep-researcher'].tools!.some((t) => t.startsWith('mcp__courtlistener'))).toBe(false);
  });
  it('ESCALATION_MODEL="" disables deep-researcher and its guidance', async () => {
    const { buildResearchAgents, buildDelegationGuidance } = await load({ ESCALATION_MODEL: '' });
    expect((buildResearchAgents({ courtListenerEnabled: true, indianKanoonEnabled: false, indiaCodeEnabled: false }) as Record<string, AgentDef>)['deep-researcher']).toBeUndefined();
    expect(buildDelegationGuidance({ courtListenerEnabled: true, indianKanoonEnabled: false, indiaCodeEnabled: false })).not.toContain('deep-researcher');
  });
  it('mentions deep-researcher escalation rules in guidance when enabled', async () => {
    const { buildDelegationGuidance } = await load();
    const guidance = buildDelegationGuidance({ courtListenerEnabled: true, indianKanoonEnabled: false, indiaCodeEnabled: false });
    expect(guidance).toContain('deep-researcher');
    expect(guidance).toContain('ESCALATION ONLY');
  });

  it('adds case-law-researcher-in on caselawSubagentModel when Indian Kanoon is enabled', async () => {
    const { buildResearchAgents } = await load();
    const agents = buildResearchAgents({ courtListenerEnabled: false, indianKanoonEnabled: true, indiaCodeEnabled: false }) as Record<string, AgentDef>;
    expect(agents['case-law-researcher-in'].model).toBe('sonnet');
    expect(agents['deep-researcher'].tools!.some((t) => t.startsWith('mcp__indiankanoon'))).toBe(true);
  });
  it('omits Indian Kanoon pieces when disabled', async () => {
    const { buildResearchAgents, buildDelegationGuidance } = await load();
    const agents = buildResearchAgents({ courtListenerEnabled: true, indianKanoonEnabled: false, indiaCodeEnabled: false }) as Record<string, AgentDef>;
    expect(agents['case-law-researcher-in']).toBeUndefined();
    expect(agents['deep-researcher'].tools!.some((t) => t.startsWith('mcp__indiankanoon'))).toBe(false);
    expect(buildDelegationGuidance({ courtListenerEnabled: true, indianKanoonEnabled: false, indiaCodeEnabled: false })).not.toContain('case-law-researcher-in');
  });
  it('mentions case-law-researcher-in in guidance when enabled', async () => {
    const { buildDelegationGuidance } = await load();
    const guidance = buildDelegationGuidance({ courtListenerEnabled: false, indianKanoonEnabled: true, indiaCodeEnabled: false });
    expect(guidance).toContain('case-law-researcher-in');
  });

  it('adds India Code tools to case-law-researcher-in only when indiaCodeEnabled is true', async () => {
    const { buildResearchAgents } = await load();
    const withIndiaCode = buildResearchAgents({ courtListenerEnabled: false, indianKanoonEnabled: true, indiaCodeEnabled: true }) as Record<string, AgentDef>;
    expect(withIndiaCode['case-law-researcher-in'].tools!.some((t) => t.startsWith('mcp__indiacode'))).toBe(true);
    expect(withIndiaCode['case-law-researcher-in'].prompt).toContain('verify_indian_statute_section');

    const withoutIndiaCode = buildResearchAgents({ courtListenerEnabled: false, indianKanoonEnabled: true, indiaCodeEnabled: false }) as Record<string, AgentDef>;
    expect(withoutIndiaCode['case-law-researcher-in'].tools!.some((t) => t.startsWith('mcp__indiacode'))).toBe(false);
    expect(withoutIndiaCode['case-law-researcher-in'].prompt).not.toContain('verify_indian_statute_section');
  });
  it('India Code tools reach deep-researcher only when both Indian Kanoon and India Code are enabled', async () => {
    const { buildResearchAgents } = await load();
    const both = buildResearchAgents({ courtListenerEnabled: false, indianKanoonEnabled: true, indiaCodeEnabled: true }) as Record<string, AgentDef>;
    expect(both['deep-researcher'].tools!.some((t) => t.startsWith('mcp__indiacode'))).toBe(true);

    const ikOnly = buildResearchAgents({ courtListenerEnabled: false, indianKanoonEnabled: true, indiaCodeEnabled: false }) as Record<string, AgentDef>;
    expect(ikOnly['deep-researcher'].tools!.some((t) => t.startsWith('mcp__indiacode'))).toBe(false);
  });
  it('mentions India Code cross-verification in delegation guidance only when enabled', async () => {
    const { buildDelegationGuidance } = await load();
    expect(buildDelegationGuidance({ courtListenerEnabled: false, indianKanoonEnabled: true, indiaCodeEnabled: true })).toContain('India Code');
    expect(buildDelegationGuidance({ courtListenerEnabled: false, indianKanoonEnabled: true, indiaCodeEnabled: false })).not.toContain('India Code');
  });
});
