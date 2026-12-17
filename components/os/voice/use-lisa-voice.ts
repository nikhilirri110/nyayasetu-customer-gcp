'use client';
// One Nyaya Setu voice session in the browser: ticket, socket to the voice gateway,
// microphone, speaker, transcript and tool dispatch.
import * as React from 'react';
import { osApi } from '@/lib/os/pb';
import { terms } from '@/lib/os/country';
import type { VoiceLanguage } from '@/lib/os/voice-tools';
import { MicStream, SpeechPlayer } from './audio';

export type VoiceStatus = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'error';
export interface Line { id: number; role: 'user' | 'lisa' | 'tool' | 'divider'; text: string }
/** open: a page the app should show the lawyer (for example the connect screen when a mailbox is not connected). */
export type ToolReply = { status: 'ok' | 'error'; message: string; retryable?: boolean; open?: string };
export type ToolRunner = (name: string, args: Record<string, any>) => Promise<ToolReply>;

const TOOL_LABEL: Record<string, string> = {
  get match_matter() { return `Checking your ${terms().matters}`; }, navigate: 'Opening the page', open_document: 'Opening the document', get open_new_matter() { return `Opening a new ${terms().matter}`; }, fill_new_matter: 'Filling the form', new_matter_step: 'Moving through the form',
  get submit_new_matter() { return `Opening the ${terms().matter}`; }, request_documents: 'Asking for documents', get list_matters() { return `Checking your ${terms().matters}`; }, get get_matter() { return `Reading the ${terms().matter}`; },
  list_issues: 'Reading the issues', ask_lisa: 'Asking Nyaya Setu', build_graph: 'Building the knowledge graph', schedule_call: 'Booking the call', call_when_ready: 'Booking the call back', browse_web: "Opening Nyaya Setu's browser", start_objective: 'Giving Nyaya Setu the objective', pending_approvals: 'Checking approvals', end_conversation: 'Ending',
};

/** The transcript survives closing and reopening Nyaya Setu (this browser tab only, two hours), so the lawyer can scroll back. */
const LINES_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_LINES = 120;
function loadLines(key?: string): Line[] {
  if (!key) return [];
  try {
    const r = JSON.parse(sessionStorage.getItem(key) || 'null');
    return r && Date.now() - r.at < LINES_TTL_MS && Array.isArray(r.lines) ? r.lines : [];
  } catch { return []; }
}

/** The gateway URL from the app: absolute (ws:// or wss://), or a path on this site such as
 *  /voice/ws, which works on localhost and behind a tunnel or proxy alike (wss on https pages). */
export function socketUrl(url: string): string {
  if (/^wss?:\/\//i.test(url)) return url;
  const u = new URL(url, window.location.href);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.toString();
}

export function useLisaVoice(runTool: ToolRunner, onTurnComplete?: () => void, storeKey?: string) {
  const [status, setStatus] = React.useState<VoiceStatus>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const [lines, setLines] = React.useState<Line[]>([]);
  // Restored after mount (sessionStorage is not available while rendering on the server).
  React.useEffect(() => {
    const saved = loadLines(storeKey);
    if (!saved.length) return;
    seq.current = Math.max(seq.current, ...saved.map((l) => l.id));
    setLines((prev) => (prev.length ? prev : saved));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeKey]);
  React.useEffect(() => {
    if (!storeKey || !lines.length) return;
    try { sessionStorage.setItem(storeKey, JSON.stringify({ at: Date.now(), lines: lines.slice(-MAX_LINES) })); } catch { /* private mode or full */ }
  }, [lines, storeKey]);
  /** Tool calls still open: the waiting tone plays only while there are some. */
  const openCalls = React.useRef(new Set<string>());
  const settleTone = React.useCallback(() => { player.current?.setWaiting(openCalls.current.size > 0); }, []);
  const [activity, setActivity] = React.useState<string | null>(null);
  const [muted, setMutedState] = React.useState(false);
  /** Mirrors the lawyer: speech gets a spoken reply, typing gets a text reply. */
  const [replyMode, setReplyMode] = React.useState<'voice' | 'text'>('voice');
  const ws = React.useRef<WebSocket | null>(null);
  const mic = React.useRef<MicStream | null>(null);
  const player = React.useRef<SpeechPlayer | null>(null);
  const seq = React.useRef(0);
  const runner = React.useRef(runTool);
  runner.current = runTool;
  const turnDone = React.useRef(onTurnComplete);
  turnDone.current = onTurnComplete;
  const statusRef = React.useRef(status);
  statusRef.current = status;

  // A turn boundary (turn complete or a tool call) starts a new line.
  const sealed = React.useRef(false);
  /** When the lawyer last said or typed something (confirmation checks use it). */
  const lastUserAt = React.useRef(0);
  const append = React.useCallback((role: Line['role'], text: string) => {
    if (role === 'user') lastUserAt.current = Date.now();
    const brk = sealed.current;
    sealed.current = false;
    setLines((prev) => {
      const last = prev[prev.length - 1];
      if (!brk && last && last.role === role && role !== 'tool') return [...prev.slice(0, -1), { ...last, text: last.text + text }];
      return [...prev.slice(-MAX_LINES), { id: ++seq.current, role, text: role === 'tool' ? text : text.trimStart() }];
    });
  }, []);

  const teardown = React.useCallback(async () => {
    const s = ws.current;
    ws.current = null;
    try { s?.close(1000); } catch { /* ignore */ }
    await mic.current?.stop();
    mic.current = null;
    openCalls.current.clear();
    await player.current?.close();
    player.current = null;
    setActivity(null);
  }, []);

  const send = React.useCallback((obj: unknown) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(obj));
  }, []);

  const stop = React.useCallback(async () => {
    send({ type: 'end' });
    await teardown();
    setStatus('ended');
  }, [send, teardown]);

  const start = React.useCallback(async (language: VoiceLanguage, page: string, history?: string) => {
    if (ws.current) return;
    setError(null);
    // Keep the earlier conversation on screen; a divider marks where this one starts.
    setLines((prev) => {
      const kept = prev.filter((l) => l.role !== 'divider' || prev.indexOf(l) < prev.length - 1);
      if (!kept.length) return kept;
      const at = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return [...kept.slice(-MAX_LINES), { id: ++seq.current, role: 'divider', text: `New conversation, ${at}` }];
    });
    sealed.current = true;
    setMutedState(false); // every session starts with the microphone on
    setStatus('connecting');
    // Audio must be unlocked inside the click that opened the pet.
    const sp = new SpeechPlayer();
    player.current = sp;
    await sp.resume();
    try {
      const { url, ticket } = await osApi<{ url: string; ticket: string }>('/voice/session', { method: 'POST', json: { language, page } });
      const sock = new WebSocket(`${socketUrl(url)}?t=${encodeURIComponent(ticket)}`);
      sock.binaryType = 'arraybuffer';
      ws.current = sock;
      sock.onmessage = async (ev) => {
        if (ev.data instanceof ArrayBuffer) {
          player.current?.play(ev.data);
          if (statusRef.current !== 'speaking') setStatus('speaking');
          return;
        }
        let m: any;
        try { m = JSON.parse(String(ev.data)); } catch { return; }
        switch (m.type) {
          case 'ready': {
            setStatus('listening');
            if (history) send({ type: 'history', text: history });
            if (!mic.current) {
              const ms = new MicStream();
              mic.current = ms;
              try {
                await ms.start((frame) => { if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(frame); });
              } catch (err: any) {
                // No microphone: keep the session for typing; Nyaya Setu still answers aloud.
                mic.current = null;
                setError(err?.name === 'NotAllowedError' ? 'Microphone blocked. Allow it in the site settings, or type to Nyaya Setu below.' : 'No microphone. Type to Nyaya Setu below.');
              }
            }
            break;
          }
          case 'transcript': {
            // Drop the model's non-speech markers, e.g. "<no speech>" and "{pause}".
            const text = String(m.text || '').replace(/<[^<>]{1,24}>|\{[a-z _-]{1,24}\}/gi, '');
            if (text.trim() || /\s/.test(text)) append(m.role === 'user' ? 'user' : 'lisa', text);
            break;
          }
          // The lawyer spoke over Nyaya Setu: its turn ends here, so a read-back it started counts as said
          // (otherwise a "yes" over the read-back would never confirm and it would read it back forever).
          case 'interrupted': player.current?.flush(); turnDone.current?.(); sealed.current = true; setStatus('listening'); break;
          case 'turn_complete':
            turnDone.current?.(); sealed.current = true;
            // "Let me check" ends a turn while the tool still runs: keep showing the work.
            if (openCalls.current.size) break;
            setActivity(null); if (!player.current?.speaking) setStatus('listening');
            break;
          case 'reconnecting': setActivity('Reconnecting'); break;
          case 'tool_cancel': {
            // The model gave up on these calls: their answers would go nowhere.
            for (const id of m.ids || []) openCalls.current.delete(String(id));
            settleTone();
            if (!openCalls.current.size) { setActivity(null); if (statusRef.current === 'thinking') setStatus('listening'); }
            break;
          }
          case 'mode': setReplyMode(m.mode === 'text' ? 'text' : 'voice'); break;
          case 'tool_call': {
            setStatus('thinking');
            setActivity(TOOL_LABEL[m.name] || 'Working');
            const callId = String(m.id);
            openCalls.current.add(callId);
            settleTone();
            let res: ToolReply;
            try { res = await runner.current(m.name, m.args || {}); } catch (err: any) {
              res = { status: 'error', message: err?.message || 'That did not work.', retryable: true };
            }
            const stillOpen = openCalls.current.delete(callId);
            settleTone();
            if (!openCalls.current.size) { setActivity(null); if (statusRef.current === 'thinking') setStatus('listening'); }
            if (!stillOpen) break; // cancelled or the session moved on
            // Names and outcome only (never arguments or results): enough to debug the flow.
            if (process.env.NODE_ENV !== 'production' || (window as any).__lisaDebug) console.info('[lisa-voice] tool', m.name, m.args?.action || '', res.status);
            if (m.name !== 'end_conversation') append('tool', TOOL_LABEL[m.name] || m.name);
            sealed.current = true;
            send({ type: 'tool_result', id: m.id, name: m.name, response: res });
            break;
          }
          case 'ended':
            await teardown();
            setStatus('ended');
            if (m.reason === 'idle') setError('Ended after a quiet spell.');
            if (m.reason === 'time_limit') setError('Voice sessions end after 20 minutes. Start a new one any time.');
            break;
          case 'error': openCalls.current.clear(); settleTone(); setError(m.message || 'Voice error'); break;
        }
      };
      sock.onclose = (ev) => {
        if (ws.current !== sock) return;
        void teardown();
        if (ev.code === 1000) { setStatus('ended'); return; }
        setError('The voice connection closed.');
        setStatus('error');
      };
      sock.onerror = () => { setError(`Could not reach Nyaya Setu voice at ${socketUrl(url).replace(/\?.*$/, '')}. Is the voice service running?`); };
    } catch (err: any) {
      await teardown();
      setError(err?.message || 'Could not start Nyaya Setu voice.');
      setStatus('error');
    }
  }, [append, send, settleTone, teardown]);

  const note = React.useCallback((text: string) => send({ type: 'note', text }), [send]);
  /** Silent screen state: Nyaya Setu knows it, but it does not make it speak. */
  const context = React.useCallback((text: string) => send({ type: 'context', text }), [send]);

  // Keep the status honest while Nyaya Setu talks.
  React.useEffect(() => {
    if (status !== 'speaking') return;
    const t = setInterval(() => { if (!player.current?.speaking) setStatus('listening'); }, 250);
    return () => clearInterval(t);
  }, [status]);

  React.useEffect(() => () => { void teardown(); }, [teardown]);

  return {
    status, error, lines, activity, muted, replyMode,
    start, stop,
    setMuted: (v: boolean) => { if (mic.current) mic.current.muted = v; setMutedState(v); },
    note,
    context,
    say: (text: string) => { sealed.current = true; append('user', text); sealed.current = true; setStatus('thinking'); send({ type: 'text', text }); },
    image: (base64Jpeg: string) => send({ type: 'image', data: base64Jpeg }),
    lastUserAt: () => lastUserAt.current,
    micLevel: () => mic.current?.level ?? 0,
    outLevel: () => player.current?.level ?? 0,
    live: status === 'listening' || status === 'thinking' || status === 'speaking',
  };
}
