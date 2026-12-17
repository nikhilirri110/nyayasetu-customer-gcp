// Probe: can we add silent context mid-session on gemini-3.8-live?
// Sends a clientContent turn with turnComplete=false after setup, checks the
// model stays silent, then asks a question that needs that context.
import WebSocket from 'ws';
import { GoogleAuth } from 'google-auth-library';
import { config } from '../src/config.js';

const auth = new GoogleAuth({ keyFile: config.gcpKeyFile || undefined, scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
const token = (await (await auth.getClient()).getAccessToken()).token;
const ws = new WebSocket(`wss://${config.gcpLocation}-aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent`, { headers: { Authorization: `Bearer ${token}` } });
const variant = process.argv[2] || 'client'; // client | realtime
let phase = 0, said = '', audio = 0;
const t = setTimeout(() => { console.log('timeout; said:', said); process.exit(1); }, 40_000);

ws.on('open', () => ws.send(JSON.stringify({ setup: {
  model: `projects/${config.gcpProject}/locations/${config.gcpLocation}/publishers/google/models/${config.liveModel}`,
  generationConfig: { responseModalities: ['AUDIO'] },
  systemInstruction: { parts: [{ text: 'You are Lisa. Messages starting with [screen] are silent status updates about the app screen: never reply to them. Answer questions in one short sentence.' }] },
  outputAudioTranscription: {},
} })));
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString());
  if (m.setupComplete) {
    const ctx = '[screen] Page: New matter, step 2 of 5 (People). Filled: client Northwind Robotics, matter number 26-0931.';
    if (variant === 'client') ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: ctx }] }], turnComplete: false } }));
    else ws.send(JSON.stringify({ realtimeInput: { text: ctx } }));
    console.log(`sent context via ${variant}`);
    setTimeout(() => {
      console.log(`after 5 s: audio ${audio} bytes, said "${said}" (want silence)`);
      phase = 1; said = '';
      ws.send(JSON.stringify({ realtimeInput: { text: 'Which step am I on and what is the matter number?' } }));
    }, 5000);
  }
  if (m.serverContent?.modelTurn?.parts) for (const p of m.serverContent.modelTurn.parts) if (p.inlineData) audio += p.inlineData.data.length;
  if (m.serverContent?.outputTranscription?.text) said += m.serverContent.outputTranscription.text;
  if (m.serverContent?.turnComplete && phase === 1) { console.log('answer:', said.trim()); clearTimeout(t); ws.close(); process.exit(0); }
  if (m.error) console.log('error', JSON.stringify(m.error));
});
ws.on('close', (c, r) => { console.log('closed', c, r.toString()); process.exit(1); });
