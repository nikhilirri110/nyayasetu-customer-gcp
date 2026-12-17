// Voice gateway configuration. Loads voice/.env (git-ignored) without a dependency.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const env = (k: string, d: string) => (process.env[k]?.trim() ? process.env[k]!.trim() : d);

export const config = {
  port: Number(env('VOICE_PORT', '8790')),
  /** Shared with the app (VOICE_SECRET) to verify session tickets. */
  secret: env('VOICE_SECRET', 'local-dev-voice-secret'),
  /** Browser origins allowed to open the socket. */
  allowedOrigins: env('VOICE_ALLOWED_ORIGINS', 'http://localhost:3000,http://127.0.0.1:3000').split(',').map((s) => s.trim()),

  gcpProject: env('VOICE_GCP_PROJECT', 'lisa-councilgpt'),
  gcpLocation: env('VOICE_GCP_LOCATION', 'us-central1'),
  gcpKeyFile: env('GOOGLE_APPLICATION_CREDENTIALS', ''),
  liveModel: env('VOICE_LIVE_MODEL', 'gemini-3.8-live'),
  voiceName: env('VOICE_NAME', 'Aoede'),

  // Cost controls. Live has no context caching: every turn re-bills the
  // context up to the window, so the window stays small.
  triggerTokens: Number(env('VOICE_TRIGGER_TOKENS', '12000')),
  targetTokens: Number(env('VOICE_TARGET_TOKENS', '6000')),
  maxSessionMs: Number(env('VOICE_MAX_SESSION_MIN', '20')) * 60_000,
  idleMs: Number(env('VOICE_IDLE_SEC', '120')) * 1000,
  /** Largest tool result (characters) passed back to the voice model. */
  maxToolChars: Number(env('VOICE_MAX_TOOL_CHARS', '2400')),

  // Phone line (/voice/phone). The app runs every tool and holds the call's state.
  appUrl: env('PHONE_APP_URL', 'http://127.0.0.1:3000').replace(/\/+$/, ''),
  phoneMaxCallMs: Number(env('PHONE_MAX_CALL_MIN', '30')) * 60_000,
  phoneTriggerTokens: Number(env('PHONE_TRIGGER_TOKENS', '6000')),
  phoneTargetTokens: Number(env('PHONE_TARGET_TOKENS', '3000')),
  /** USD per million tokens, for metering against the firm's AI budget. Check current Vertex Live pricing. */
  phoneInputUsdPerM: Number(env('PHONE_LIVE_INPUT_USD_PER_M', '3')),
  phoneOutputUsdPerM: Number(env('PHONE_LIVE_OUTPUT_USD_PER_M', '12')),
};
