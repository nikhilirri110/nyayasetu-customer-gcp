// Smoke test for Gemini Live on Vertex: text in, audio out, one tool round trip.
// Usage: GOOGLE_APPLICATION_CREDENTIALS=../.secrets/gcp-lisa-voice.json npx tsx scripts/smoke.ts [te-IN]
import { GeminiLiveProvider } from '../src/gemini.js';
import { config } from '../src/config.js';

const lang = process.argv[2];
const p = new GeminiLiveProvider();
let audioBytes = 0;
let said = '';
let toolSeen = false;
const started = Date.now();

const done = (code: number) => { p.close(); console.log(`audio bytes ${audioBytes}, ${((Date.now() - started) / 1000).toFixed(1)} s`); process.exit(code); };
setTimeout(() => { console.log('timeout'); done(1); }, 60_000);

await p.connect({
  systemInstruction: 'You are Lisa, a legal assistant. Keep replies to one short sentence. When asked the time, call get_time.',
  tools: [{ name: 'get_time', description: 'Returns the current time.', parameters: { type: 'object', properties: {} } }],
  voice: config.voiceName,
  languageCode: lang,
  languageHints: ['en-US', 'te-IN'],
  triggerTokens: config.triggerTokens,
  targetTokens: config.targetTokens,
}, (e) => {
  switch (e.type) {
    case 'ready':
      console.log(`ready (${config.liveModel} @ ${config.gcpLocation})`);
      p.sendText(lang === 'te-IN' ? 'Please greet me in Telugu, then tell me what time it is.' : 'Hello Lisa, what time is it?');
      break;
    case 'audio': audioBytes += e.pcm24k.length; break;
    case 'output_transcript': said += e.text; break;
    case 'tool_call':
      toolSeen = true;
      console.log('tool_call', e.calls.map((c) => c.name).join(','));
      p.sendToolResults(e.calls.map((c) => ({ id: c.id, name: c.name, response: { status: 'ok', retryable: false, message: `It is ${new Date().toTimeString().slice(0, 5)}.` } })));
      break;
    case 'usage': console.log('usage', JSON.stringify(e.usage)); break;
    case 'turn_complete':
      console.log('said:', said.trim());
      if (toolSeen && audioBytes > 0) done(0);
      break;
    case 'error': console.log('error', e.message); break;
    case 'closed': console.log('closed', e.code, e.reason); done(e.code === 1000 ? 0 : 1); break;
  }
});
