/**
 * Selects the LLM backend for the Claude Agent SDK by setting the environment
 * variables it reads at request time. Call applyProviderEnv() ONCE at startup,
 * before any query() call.
 *
 * Vertex (default): no markup, billed through GCP, auths via the Cloud Run
 * service account's Application Default Credentials (grant it roles/aiplatform.user).
 * Switching to the native Anthropic API is a single env change: LLM_PROVIDER=anthropic.
 *
 * Docs: https://code.claude.com/docs/en/google-vertex-ai
 */
import { config } from './config.js';

export function applyProviderEnv(): void {
  if (config.llmProvider === 'subscription') {
    // Use the ambient Claude Code subscription login (~/.claude/.credentials.json).
    // Clear all other auth so the SDK's bundled binary falls back to OAuth.
    delete process.env.CLAUDE_CODE_USE_VERTEX;
    delete process.env.ANTHROPIC_VERTEX_PROJECT_ID;
    delete process.env.CLOUD_ML_REGION;
    delete process.env.ANTHROPIC_API_KEY;
    console.log(`[provider] Claude Code subscription (OAuth) — model=${config.orchestratorModel}`);
    return;
  }
  if (config.llmProvider === 'vertex') {
    process.env.CLAUDE_CODE_USE_VERTEX = '1';
    process.env.ANTHROPIC_VERTEX_PROJECT_ID = config.vertexProjectId;
    process.env.CLOUD_ML_REGION = config.vertexRegion;
    // Ensure we don't accidentally fall back to the Anthropic API.
    delete process.env.ANTHROPIC_API_KEY;
    console.log(
      `[provider] Vertex AI — project=${config.vertexProjectId} region=${config.vertexRegion} model=${config.orchestratorModel}`,
    );
  } else if (config.llmProvider === 'sharedllm') {
    // Optional passthrough to a SharedLLM / Ola-compatible gateway. SharedLLM
    // exposes an Anthropic-compatible endpoint at /anthropic/v1/messages, so we
    // configure the SDK as if it were the native Anthropic API but with a custom
    // base URL and the SharedLLM key. Model names are whatever the gateway exposes
    // and are controlled via ORCHESTRATOR_MODEL / SUBAGENT_MODEL / etc.
    delete process.env.CLAUDE_CODE_USE_VERTEX;
    delete process.env.ANTHROPIC_VERTEX_PROJECT_ID;
    delete process.env.CLOUD_ML_REGION;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    delete process.env.ANTHROPIC_SMALL_FAST_MODEL;
    process.env.ANTHROPIC_API_KEY = config.sharedllmApiKey;
    process.env.ANTHROPIC_BASE_URL = `${config.sharedllmBaseUrl}/anthropic`;
    console.log(`[provider] SharedLLM gateway — base=${config.sharedllmBaseUrl}/anthropic model=${config.orchestratorModel}`);
  } else {
    // Native Anthropic API (api.anthropic.com): x-api-key auth. Let the SDK use
    // its default cheap small/fast model (Haiku) for auxiliary calls instead of
    // forcing the orchestrator model — meaningfully lower token cost. Prompt
    // caching is automatic in @anthropic-ai/claude-agent-sdk.
    delete process.env.CLAUDE_CODE_USE_VERTEX;
    delete process.env.ANTHROPIC_VERTEX_PROJECT_ID;
    delete process.env.CLOUD_ML_REGION;
    delete process.env.ANTHROPIC_BASE_URL;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    delete process.env.ANTHROPIC_SMALL_FAST_MODEL;
    process.env.ANTHROPIC_API_KEY = config.anthropicApiKey;
    console.log(`[provider] Anthropic API — model=${config.orchestratorModel}`);
  }
}
