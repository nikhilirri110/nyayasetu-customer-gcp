import { db } from '../src/pb.js';
const pb = await db();
const f = await pb.collection('firms').getFirstListItem('slug = "ashford-keane"');
const s = f.settings || {};
s.model_policy = { ...s.model_policy,
  provider: 'Anthropic Claude via the firm’s Claude subscription (local deployment) · Independent Council reviewer: OpenAI GPT-6 Sol via OpenRouter (US Azure endpoint, zero data retention, no fallback) · Calibrated decision checks: TypeSafe Jev via OpenRouter (ZDR)',
  allowed_models: ['claude-sonnet-5', 'claude-opus-5-5', 'openrouter:openai/gpt-6-sol', 'openrouter:typesafe/jev-1.13'],
};
await pb.collection('firms').update(f.id, { settings: s });
const ev = await pb.collection('evaluations').getFullList();
console.log('evaluations', ev.map((e: any) => e.name));
process.exit(0);
