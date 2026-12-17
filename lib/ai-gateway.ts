import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';

/**
 * Shared LLM provider for the app's lightweight server-side AI routes (prompt
 * refine, suggested questions, intake card extraction, case summary, doc
 * review/extract, title generation, structure conversion).
 *
 * Provider is OpenAI (api.openai.com) — SOC2-compliant, no data shared with
 * third-party gateways. The Claude assistant agent runs separately via the
 * Anthropic Agent SDK in agent-worker/. Gemini is used only for audio
 * transcription (app/api/intake/transcribe).
 *
 * Model is overridable via AI_MODEL (e.g. bump to gpt-5-mini). We force the
 * `.chat()` (Chat Completions) path for broad model + structured-output support.
 */
const apiKey = process.env.OPENAI_API_KEY || '';

/**
 * Default model for the lightweight AI routes. Override with AI_MODEL.
 * gpt-5.6-luna ($0.20/$1.20 per 1M tok, $0.02 cached input) is cheaper than the
 * gpt-5.4-mini it replaced ($0.75/$4.50) and carries a 1.05M context window.
 *
 * It is a reasoning model that only accepts the DEFAULT temperature (1) — the
 * routes below still pass temperature 0.1–0.2, which @ai-sdk/openai strips
 * (with a warning) for gpt-5.x reasoning models. Those values are kept so that
 * pointing AI_MODEL back at a non-reasoning model restores deterministic
 * extraction; never send temperature to gpt-5.6-luna by hand-rolling a fetch.
 */
export const AI_MODEL = process.env.AI_MODEL || 'gpt-5.6-luna';

const provider = createOpenAI({ apiKey });

/** A chat-completions language model from OpenAI. */
export function gatewayModel(modelId: string = AI_MODEL): LanguageModel {
  return provider.chat(modelId) as unknown as LanguageModel;
}
