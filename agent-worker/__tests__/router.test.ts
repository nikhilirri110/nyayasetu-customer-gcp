import { describe, it, expect } from 'vitest';
import { classifyIntent, routeRun, normalizeMode, describeRouting } from '../src/router.js';
import { config } from '../src/config.js';

describe('classifyIntent', () => {
  it('detects drafting requests', () => {
    expect(classifyIntent('Draft a motion to dismiss for lack of personal jurisdiction')).toBe('draft');
    expect(classifyIntent('Please prepare an NDA between Acme and Beta Corp')).toBe('draft');
    expect(classifyIntent('write a demand letter for the unpaid invoice')).toBe('draft');
    expect(classifyIntent('turn this into a .docx')).toBe('draft');
  });

  it('detects review requests', () => {
    expect(classifyIntent('Review this contract and flag the risks', { hasAttachments: true })).toBe('review');
    expect(classifyIntent('redline the attached lease against our playbook')).toBe('review');
  });

  it('detects research requests', () => {
    expect(classifyIntent('What is the standard of review for a Rule 12(b)(6) motion in the Ninth Circuit?')).toBe(
      'research',
    );
    expect(classifyIntent('find me cases on qualified immunity for excessive force')).toBe('research');
    expect(classifyIntent('Is a non-compete enforceable in California?')).toBe('research');
  });

  it('falls back to chat for simple questions', () => {
    expect(classifyIntent('thanks!')).toBe('chat');
    expect(classifyIntent('what files are in the vault?')).toBe('chat');
  });

  it('classifies the CURRENT message, not the transcript', () => {
    const prompt =
      'Earlier in this conversation:\n\nUser: draft a motion to dismiss\n\nAssistant: done\n\n---\n\nCurrent user message:\nthanks, that is all';
    expect(classifyIntent(prompt)).toBe('chat');
  });

  it('treats an approved-plan execution as drafting', () => {
    expect(classifyIntent('anything', { executePlan: true })).toBe('draft');
  });
});

describe('routeRun', () => {
  it('standard chat → sonnet at medium effort', () => {
    const d = routeRun({ prompt: 'what files are in the vault?', mode: 'standard' });
    expect(d.model).toBe(config.modelStandard);
    expect(d.effort).toBe('medium');
    expect(d.intent).toBe('chat');
  });

  it('standard draft → opus at high effort with escalation allowed', () => {
    const d = routeRun({ prompt: 'Draft a motion for summary judgment', mode: 'standard' });
    expect(d.model).toBe(config.modelDrafting);
    expect(d.effort).toBe('high');
    expect(d.allowEscalation).toBe(true);
  });

  it('quick mode never uses opus and disables escalation', () => {
    const d = routeRun({ prompt: 'Draft a motion for summary judgment', mode: 'quick' });
    expect(d.model).toBe(config.modelStandard);
    expect(d.allowEscalation).toBe(false);
    expect(d.effort).toBe('medium');
  });

  it('deep mode → opus xhigh with a larger turn budget', () => {
    const d = routeRun({ prompt: 'What do courts say about anticipatory repudiation?', mode: 'deep' });
    expect(d.model).toBe(config.modelDrafting);
    expect(d.effort).toBe('xhigh');
    expect(d.maxTurns).toBe(config.agentMaxTurnsDeep);
  });

  it('plan-first turns stay on the standard model', () => {
    const d = routeRun({ prompt: 'Draft a brief', mode: 'deep', planFirst: true });
    expect(d.model).toBe(config.modelStandard);
    expect(d.allowEscalation).toBe(false);
  });

  it('honors an explicit claude model override', () => {
    const d = routeRun({ prompt: 'hi', mode: 'standard', explicitModel: 'claude-fable-5-1' });
    expect(d.model).toBe('claude-fable-5-1');
    expect(d.tier).toBe('frontier');
  });

  it('ignores a non-claude explicit override', () => {
    const d = routeRun({ prompt: 'hi', mode: 'standard', explicitModel: 'gpt-5' });
    expect(d.model).toBe(config.modelStandard);
  });

  it('keeps the previous higher-tier model for cache continuity within the same mode', () => {
    const d = routeRun({
      prompt: 'thanks, looks good',
      mode: 'standard',
      previousModel: config.modelDrafting,
      previousMode: 'standard',
    });
    expect(d.model).toBe(config.modelDrafting);
    expect(d.reason).toMatch(/cache continuity/);
  });

  it('does NOT stick when the user changed mode', () => {
    const d = routeRun({
      prompt: 'thanks, looks good',
      mode: 'quick',
      previousModel: config.modelDrafting,
      previousMode: 'standard',
    });
    expect(d.model).toBe(config.modelStandard);
  });

  it('defaults unknown modes to standard', () => {
    expect(normalizeMode('turbo')).toBe('standard');
    expect(normalizeMode(undefined)).toBe('standard');
    expect(normalizeMode('DEEP')).toBe('deep');
  });

  it('describes the decision for the UI', () => {
    expect(describeRouting({ model: 'claude-opus-5', effort: 'high' })).toBe('Opus 5 · high effort');
    expect(describeRouting({ model: 'claude-sonnet-5' })).toBe('Sonnet 5');
  });
});

describe('classifyIntent follow-ups', () => {
  it('treats reformatting follow-ups as chat even when they mention an "answer"', () => {
    expect(classifyIntent('Thanks. Now give me the same answer as 3 bullet points a client could read.')).toBe('chat');
    expect(classifyIntent('shorter please')).toBe('chat');
  });
  it('still drafts when a verb and a document noun are present', () => {
    expect(classifyIntent('Prepare an answer to the complaint with affirmative defenses')).toBe('draft');
  });
});

describe('classifyIntent legal standards', () => {
  it('treats questions about a legal standard as research', () => {
    expect(classifyIntent('What is the standard for a preliminary injunction in federal court? Short answer.')).toBe('research');
    expect(classifyIntent('What is the test for personal jurisdiction over an out-of-state defendant?')).toBe('research');
  });
});
