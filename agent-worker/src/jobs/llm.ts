/**
 * LLM providers for background jobs (intake summaries, review-cell extraction,
 * audio transcription). These mirror the app's lightweight-route setup —
 * OpenAI chat models for text/structured output, Gemini for transcription —
 * and are entirely separate from the Claude Agent SDK the assistant uses.
 */
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';
import { config } from '../config.js';

export function jobModel(modelId: string = config.jobAiModel): LanguageModel {
  if (!config.openaiApiKey) throw new Error('OPENAI_API_KEY is not configured on the worker');
  return createOpenAI({ apiKey: config.openaiApiKey }).chat(modelId) as unknown as LanguageModel;
}

export function transcriptionModel(): LanguageModel {
  if (!config.geminiApiKey) throw new Error('GEMINI_API_KEY is not configured on the worker');
  return createGoogleGenerativeAI({ apiKey: config.geminiApiKey })(config.transcribeModel) as unknown as LanguageModel;
}

// USD per 1M tokens for the job utility models. Assistant-run (Claude) pricing
// lives in pricing.ts / the editable global record; these cheap models get a
// local map. Unknown model → cost 0 (never blocks a run over a price gap).
const JOB_PRICING: Record<string, { input: number; output: number }> = {
  // Luna's list price; prompts over 272K input tokens bill at 2x input / 1.5x
  // output, which this flat estimate ignores (it under-reports those runs).
  'gpt-5.6-luna': { input: 0.2, output: 1.2 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
  'gpt-5.4-nano': { input: 0.2, output: 1.25 },
  'gemini-3.5-flash': { input: 0.3, output: 2.5 },
};

export type JobUsage = {
  inputTokens?: number;
  outputTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
};

export function estimateJobCost(modelId: string, usage: JobUsage | undefined): number {
  if (!usage) return 0;
  const price = JOB_PRICING[modelId];
  if (!price) return 0;
  const input = usage.inputTokens ?? usage.promptTokens ?? 0;
  const output = usage.outputTokens ?? usage.completionTokens ?? 0;
  return (input * price.input + output * price.output) / 1_000_000;
}
