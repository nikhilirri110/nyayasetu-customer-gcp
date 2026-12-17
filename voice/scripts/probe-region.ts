// Does Gemini Live open a session in a given Vertex location? Prints ready or the error.
//   VOICE_GCP_LOCATION=asia-south1 npx tsx scripts/probe-region.ts
import { GeminiLiveProvider } from '../src/gemini.js';
import { config } from '../src/config.js';

const p = new GeminiLiveProvider();
const done = (msg: string) => { console.log(`${config.gcpLocation} ${config.liveModel}: ${msg}`); p.close(); process.exit(0); };
setTimeout(() => done('timeout'), 20_000);
await p.connect({ systemInstruction: 'Say ok.', tools: [], voice: config.voiceName, languageCode: 'en-IN', languageHints: [], triggerTokens: config.triggerTokens, targetTokens: config.targetTokens } as any, (e: any) => {
  if (e.type === 'ready') done('ready');
  if (e.type === 'error') done(`error ${e.message}`);
  if (e.type === 'closed') done(`closed ${e.code} ${e.reason}`);
}).catch((err: any) => done(`failed ${err?.message || err}`));
