// What this engine actually runs, and where, for the firm's Model governance
// page. Facts from the running configuration, never from the firm record, so
// the page cannot claim a region or a model the deployment does not use.
import { config } from './config.js';
import { COUNTRY } from './country.js';
import { PROVIDER, openRouterAvailable } from './llm.js';

export type Region = 'US' | 'IN' | 'GLOBAL';

export interface ClaudeRun { provider: string; region: Region; where: string; retention: string }

export function claudeRun(): ClaudeRun {
  if (PROVIDER === 'bedrock') {
    const r = process.env.AWS_REGION || '';
    const region: Region = /^ap-south-/.test(r) ? 'IN' : 'US';
    return { provider: 'bedrock', region, where: `AWS Bedrock, ${r} (${region === 'IN' ? 'India' : 'United States'})`, retention: 'AWS Bedrock: prompts and outputs are not stored or used for training' };
  }
  if (PROVIDER === 'anthropic') {
    // The API routes globally unless the workspace's default inference geography
    // is "us" (Anthropic Console, Data residency). Set ANTHROPIC_INFERENCE_GEO=us
    // only after that workspace setting is in place.
    const us = (process.env.ANTHROPIC_INFERENCE_GEO || '').toLowerCase() === 'us';
    return {
      provider: 'anthropic', region: us ? 'US' : 'GLOBAL',
      where: us ? 'Anthropic API, US-only inference' : 'Anthropic API, global routing (not pinned to one country)',
      retention: 'Anthropic commercial terms: no training on customer data; standard retention up to 30 days',
    };
  }
  if (PROVIDER === 'gemini') {
    const loc = process.env.GEMINI_LOCATION || 'asia-south1';
    const region: Region = /^asia-south/.test(loc) ? 'IN' : loc === 'global' ? 'GLOBAL' : 'US';
    return {
      provider: 'gemini', region,
      where: loc === 'global' ? 'Google Vertex AI, global endpoint' : `Google Vertex AI, ${loc}`,
      retention: 'Google Cloud: prompts and outputs are not used to train models; Vertex AI data governance applies',
    };
  }
  if (PROVIDER === 'openrouter') {
    // Every request is pinned to US zero-data-retention endpoints by the relay (workflow/or-relay.ts).
    return { provider: 'openrouter', region: 'US', where: 'OpenRouter, US zero-data-retention endpoints only (AWS Bedrock us-east-1, Google Vertex US)', retention: 'Zero data retention: the serving provider does not store prompts or outputs' };
  }
  return { provider: 'subscription', region: 'US', where: 'Claude Code subscription (local development only)', retention: 'Subscription terms' };
}

const ROLE_LABEL: Record<string, string> = {
  planner: 'Planning and accuracy checks', drafting: 'Drafting', council: 'The Council chair', review: 'Document review',
  chat: 'Matter chat and answers', fast: 'Quick classification', reader: 'Reading scanned pages',
};

export function deployment() {
  const claude = claudeRun();
  const byModel = new Map<string, string[]>();
  for (const [role, id] of Object.entries(config.models)) {
    if (role === 'councilAlt' || !id || id.startsWith('openrouter:')) continue;
    byModel.set(id, [...(byModel.get(id) || []), ROLE_LABEL[role] || role]);
  }
  const openrouter = openRouterAvailable();
  return {
    country: COUNTRY.code,
    claude: { ...claude, models: [...byModel].map(([id, roles]) => ({ id, roles })) },
    reviewer: { model: config.models.councilAlt.replace(/^openrouter:/, ''), running: !!config.models.councilAlt && (PROVIDER === 'gemini' || openrouter), region: claude.region },
    decisions: { model: process.env.MODEL_DECISIONS || 'typesafe/jev-1.13', running: openrouter, region: 'US' as Region },
  };
}
