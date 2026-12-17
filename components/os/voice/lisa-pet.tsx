'use client';
// The Nyaya Setu pet: a floating orb (bottom right) that opens into a live voice
// conversation with Nyaya Setu. Gemini Live is only the voice; every action runs
// here as the signed-in lawyer, and every legal answer comes from the engine
// through ask_lisa. Nothing is approved, sent or deleted by voice.
import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import { AudioLines, FileUp, Info, ListMusic, Maximize2, Mic, MicOff, Minimize2, PhoneOff, Send, Trash2, X } from 'lucide-react';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useListening } from '@/components/os/listening/listening-provider';
import { useLiveRecord, useUser } from '@/lib/os/hooks';
import { osApi, pb } from '@/lib/os/pb';
import { isSourceFile } from '@/lib/os/file-types';
import type { FirmRecord, MatterRecord, SourceRecord, WorkProductRecord } from '@/lib/os/types';
import { VOICE_LANGUAGES, isPlaceholder, voiceLanguagesFor, type VoiceLanguage } from '@/lib/os/voice-tools';
import { useCountry } from '@/components/os/country';
import { useShellData } from '@/components/os/shell/shell-data';
import { cn } from '@/lib/utils';
import { useLisaVoice, type ToolReply, type VoiceStatus } from './use-lisa-voice';
import { useVoiceBridge, waitForForm } from './voice-bridge';
import { VoiceOrb, type VoiceOrbState } from '@/components/assistant-ui/elements/voice';
import { CORNER_ORIGIN, CORNER_POS, useCorner, useCornerDrag } from './corner-drag';
import { AgentGlow } from './agent-glow';
import { VoiceConversation, type VoiceMode, type VoiceTurn } from '@/components/assistant-ui/elements/voice-conversation';
import { Suggestions } from '@/components/assistant-ui/elements/suggestions';
import { field, ghostButton, inkButton } from '@/components/assistant-ui/elements/surfaces';
import { terms } from '@/lib/os/country';

const PAGE_PATH: Record<string, string> = {
  today: '/today', matters: '/matters', approvals: '/approvals', library: '/library', settings: '/settings', admin: '/admin',
};
const STATUS_LABEL: Record<VoiceStatus, string> = {
  idle: 'Tap to talk', connecting: 'Connecting', listening: 'Listening', thinking: 'Working', speaking: 'Speaking', ended: 'Conversation ended', error: 'Not connected',
};
const LANG_KEY = 'cgpt.voice.lang';
const suggestions = () => [`Open a new ${terms().matter}`, 'What needs my approval?', `Where do my ${terms().matters} stand?`];
const ok = (message: string): ToolReply => ({ status: 'ok', message });
const fail = (message: string, retryable = false): ToolReply => ({ status: 'error', message, retryable });
const isReply = (x: MatterRecord | ToolReply): x is ToolReply => !('firm' in x);
const tail = (t: string, n: number) => (t.length > n ? '…' + t.slice(t.length - n).replace(/^\S*\s/, '') : t);

function pageName(path: string): string {
  if (path.startsWith('/matters/new')) return 'New matter';
  if (/^\/matters\/[a-z0-9]+/.test(path)) return 'Matter';
  const seg = path.split('/')[1] || 'today';
  return seg === 'work' ? 'Work product' : seg.charAt(0).toUpperCase() + seg.slice(1);
}

/** Match what the lawyer said to one of their matters: id, number, or words of the name/client. */
function findMatter(matters: MatterRecord[], ref: string): MatterRecord | { ambiguous: MatterRecord[] } | null {
  const key = ref.trim().toLowerCase();
  if (!key) return null;
  const exact = matters.find((m) => m.id === ref.trim() || m.number.toLowerCase() === key);
  if (exact) return exact;
  const words = key.replace(/\b(the|matter|deal|case|archived?)\b/g, ' ').split(/\W+/).filter((w) => w.length > 2);
  const scored = matters
    .map((m) => ({ m, s: words.filter((w) => `${m.name} ${m.number} ${m.expand?.client?.name || ''}`.toLowerCase().includes(w)).length }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[0].s === scored[1].s) return { ambiguous: scored.slice(0, 4).map((x) => x.m) };
  return scored[0].m;
}

async function uploadToMatter(matterId: string, files: File[]) {
  const fd = new FormData();
  for (const f of files) fd.append('files', f, f.name);
  fd.append('folder', 'uploads');
  fd.append('origin', 'upload');
  const res = await fetch(`/api/os/matters/${matterId}/sources`, { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Upload failed (${res.status})`);
}

export function LisaPet() {
  const me = useUser();
  const { record: firm } = useLiveRecord<FirmRecord>('firms', me?.firm);
  const enabled = firm?.settings?.model_policy?.voice_agent === true;
  if (!me || !enabled) return null;
  return <Pet userId={me.id} />;
}

/** Recap of the last conversation, kept in this browser tab only, so a new session can pick up naturally. */
const RECAP_KEY = 'cgpt.voice.recap';
const RECAP_TTL_MS = 2 * 60 * 60 * 1000;

function Pet({ userId }: { userId: string }) {
  const router = useRouter();
  const pathname = usePathname() || '/today';
  const { matters, pending, matterById } = useShellData();
  const bridge = useVoiceBridge();
  const reduce = useReducedMotion();
  const [open, setOpen] = React.useState(false);
  const [mini, setMini] = React.useState(false);
  const [lang, setLang] = React.useState<VoiceLanguage>('auto');
  const country = useCountry();
  const [ask, setAsk] = React.useState<{ purpose: string; matter?: MatterRecord } | null>(null);
  const [picked, setPicked] = React.useState<{ names: string[]; state: 'sending' | 'done' | 'failed'; error?: string } | null>(null);
  const [typed, setTyped] = React.useState('');
  const [intakeOpen, setIntakeOpen] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  // Listening mode owns the microphone and Nyaya Setu stays silent: the orb steps aside.
  const listening = useListening();
  const listeningOn = !!listening && listening.phase !== 'idle';
  const [orbMenu, setOrbMenu] = React.useState(false);
  const listeningRef = React.useRef(listeningOn);
  listeningRef.current = listeningOn;
  const pathRef = React.useRef(pathname);
  pathRef.current = pathname;

  React.useEffect(() => { try { const v = localStorage.getItem(LANG_KEY) as VoiceLanguage | null; if (v && voiceLanguagesFor(country.code).includes(v)) setLang(v); } catch { /* private mode */ } }, []);
  // Stay clear of the intake panel on the new-matter page.
  React.useEffect(() => {
    const read = () => setIntakeOpen(document.body.hasAttribute('data-intake-open'));
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.body, { attributes: true, attributeFilter: ['data-intake-open'] });
    return () => mo.disconnect();
  }, []);

  const currentMatter = React.useMemo(() => {
    const m = pathname.match(/^\/matters\/([a-z0-9]{15})/);
    return m ? matterById(m[1]) : undefined;
  }, [pathname, matterById]);

  const resolve = React.useCallback(async (ref?: string): Promise<MatterRecord | ToolReply> => {
    if (!ref) return currentMatter || fail('Which matter? Ask the lawyer.');
    const hit = findMatter(matters, ref);
    if (hit && 'ambiguous' in hit) return fail(`More than one matter matches: ${hit.ambiguous.map((m) => `${m.name} (${m.number})`).join('; ')}. Ask which one.`);
    if (hit) return hit;
    // Not in the live list yet (a matter opened seconds ago, or realtime dropped): ask PocketBase directly.
    const lo = bridge.lastOpened.current;
    const ids = lo && ref.trim().length >= 3 && (ref.trim() === lo.id || lo.name.toLowerCase().includes(ref.trim().toLowerCase()) || ref.toLowerCase().includes(lo.name.toLowerCase())) ? [lo.id] : [];
    try {
      // Archived matters are not in the live list: "the archived Harbor matter" is found here.
      const key = ref.replace(/\barchived?\b/gi, ' ').replace(/\s+/g, ' ').trim();
      const found = ids.length
        ? [await pb().collection('matters').getOne<MatterRecord>(ids[0], { expand: 'client' })]
        : (await pb().collection('matters').getList<MatterRecord>(1, 5, { filter: pb().filter('status != "closed" && (number = {:k} || name ~ {:k} || client.name ~ {:k})', { k: key }), expand: 'client', sort: '-created' })).items;
      if (found.length === 1) return found[0];
      if (found.length > 1) return fail(`More than one matter matches: ${found.slice(0, 4).map((m) => `${m.name} (${m.number})`).join('; ')}. Ask which one.`);
    } catch { /* not found or no access */ }
    return fail(`No matter of yours matches "${ref}". Ask the lawyer for the matter name or number.`);
  }, [matters, currentMatter, bridge]);

  const voiceRef = React.useRef<ReturnType<typeof useLisaVoice> | null>(null);
  // Confirmation gate for the new-matter form. Speech mishears names and
  // numbers, so after Nyaya Setu enters anything on a step it must finish a turn
  // (the read-back and "Is that all correct?") and the lawyer must reply after
  // it before the form moves on. Same for the final read-back before opening.
  const gate = React.useRef({ filled: false, pending: false, readbackAt: 0 });
  const onTurnComplete = React.useCallback(() => {
    const g = gate.current;
    if (g.pending) { g.readbackAt = Date.now(); g.pending = false; }
  }, []);
  const confirmedByLawyer = () => {
    const g = gate.current;
    return g.readbackAt > 0 && (voiceRef.current?.lastUserAt() ?? 0) > g.readbackAt;
  };
  const resetGate = (reviewing = false) => { gate.current = { filled: reviewing, pending: reviewing, readbackAt: 0 }; };

  const runTool = React.useCallback(async (name: string, a: Record<string, any>): Promise<ToolReply> => {
    switch (name) {
      case 'navigate': {
        if (a.page === 'matter') {
          const m = await resolve(a.matter || bridge.lastOpened.current?.id);
          if (isReply(m)) return m;
          const here = pathRef.current.startsWith(`/matters/${m.id}`) && (!a.tab || new URLSearchParams(window.location.search).get('tab') === a.tab);
          if (!here) router.push(`/matters/${m.id}${a.tab ? `?tab=${a.tab}` : ''}`);
          return ok(`${here ? 'Already showing' : 'Opened'} ${m.name}${a.tab ? `, ${a.tab} tab` : ''}.`);
        }
        const path = PAGE_PATH[a.page];
        if (!path) return fail(`Unknown page ${a.page}.`);
        router.push(path);
        return ok(`Opened ${a.page.replace('_', ' ')}.`);
      }
      case 'open_document': {
        const m = await resolve(a.matter);
        if (isReply(m)) return m;
        const kind = a.kind === 'document' || a.kind === 'work_product' ? a.kind : 'any';
        const words = String(a.name || '').toLowerCase().replace(/\b(the|a|an|document|file|draft|pdf|doc|copy|of|for|my)\b/g, ' ').split(/\W+/).filter((w) => w.length > 1);
        const score = (t: string) => words.filter((w) => t.toLowerCase().includes(w)).length;
        const filter = pb().filter('matter = {:m}', { m: m.id });
        const [docs, work] = await Promise.all([
          kind === 'work_product' ? [] : pb().collection('sources').getFullList<SourceRecord>({ filter, fields: 'id,title,filename,created', sort: '-created' }).catch(() => [] as SourceRecord[]),
          kind === 'document' ? [] : pb().collection('work_products').getFullList<WorkProductRecord>({ filter: `${filter} && status != "superseded"`, fields: 'id,title,created', sort: '-created' }).catch(() => [] as WorkProductRecord[]),
        ]);
        const all = [
          ...work.map((w) => ({ id: w.id, title: w.title, work: true, s: score(w.title) })),
          ...docs.map((d) => ({ id: d.id, title: d.title || d.filename, work: false, s: Math.max(score(d.title || ''), score(d.filename || '')) })),
        ];
        if (!all.length) return fail(`${m.name} has no ${kind === 'work_product' ? 'work products' : kind === 'document' ? 'documents' : 'documents or work products'} yet.`);
        // No name: the newest thing Nyaya Setu prepared, else the newest document.
        const ranked = words.length ? all.filter((x) => x.s > 0).sort((x, y) => y.s - x.s) : all;
        if (!ranked.length) return fail(`Nothing on ${m.name} matches "${a.name}". Some of its files: ${all.slice(0, 5).map((x) => x.title).join('; ')}. Ask which one.`);
        if (words.length && ranked.length > 1 && ranked[0].s === ranked[1].s && ranked[0].s < words.length) {
          return fail(`More than one matches: ${ranked.slice(0, 4).map((x) => x.title).join('; ')}. Ask which one.`);
        }
        const hit = ranked[0];
        router.push(hit.work ? `/work/${hit.id}` : `/matters/${m.id}?tab=documents&doc=${hit.id}`);
        return ok(`Opened ${hit.work ? 'the work product' : 'the document'} "${hit.title}" on screen.`);
      }
      case 'open_new_matter': {
        if (!pathRef.current.startsWith('/matters/new')) router.push('/matters/new');
        const form = await waitForForm(bridge);
        return form ? ok('The new matter form is open on the first step.') : fail('The new matter form did not open. Only partners, associates and admins can open matters.');
      }
      case 'fill_new_matter': {
        if (!pathRef.current.startsWith('/matters/new')) router.push('/matters/new');
        const form = await waitForForm(bridge);
        if (!form) return fail('The new matter form is not open.');
        const given = Array.isArray(a.fields) ? a.fields.filter((f: any) => f && typeof f.field === 'string' && typeof f.value === 'string') : [];
        // The live model sometimes fills a field with a placeholder (seen: client = "client_name")
        // when it heard noise rather than an answer. Never put those on the lawyer's form.
        const fields = given.filter((f: { field: string; value: string }) => !isPlaceholder(f.field, f.value));
        const skipped = given.filter((f: { field: string; value: string }) => isPlaceholder(f.field, f.value)).map((f: { field: string }) => f.field);
        if (!fields.length) return fail(skipped.length ? `Nothing filled: ${skipped.join(', ')} had no real value. Ask the lawyer for it.` : 'No fields given.');
        // Any change (a correction or a refinement) reopens the check: Nyaya Setu reads back what changed.
        gate.current = { filled: true, pending: true, readbackAt: 0 };
        const skip = skipped.length ? ` Not filled (no real value given): ${skipped.join(', ')}; ask the lawyer for it.` : '';
        return ok(`${form.fill(fields)}${skip} Read these back to the lawyer and ask if they are correct before moving on.`);
      }
      case 'new_matter_step': {
        // Speech gets names and numbers wrong: nothing moves on until the lawyer confirmed this step.
        if ((a.action === 'next' || a.action === 'review') && gate.current.filled && (a.confirmed !== true || !confirmedByLawyer())) {
          return fail('Not confirmed yet. Read back what was entered on this step, spelling names and numbers, ask "Is that all correct?", then stop and wait for the lawyer to answer. Call again with confirmed true only after they say yes.');
        }
        const form = bridge.form.current;
        if (!form) return fail('The new matter form is not open.');
        const out = form.step(a.action);
        const reviewing = a.action === 'review' && /review page is open/i.test(out);
        // The lawyer's yes to the read-back covers opening it (one question, then open): keep that confirmation for submit.
        if (reviewing && a.confirmed === true && confirmedByLawyer()) gate.current = { filled: true, pending: false, readbackAt: gate.current.readbackAt };
        else if (a.action !== 'status') resetGate(reviewing);
        return ok(out);
      }
      case 'submit_new_matter': {
        // Asked again after the matter opened and the form closed: say so first. Failing here (or asking
        // for another read-back) is what made Nyaya Setu loop on "the matter is being created".
        if (!bridge.form.current && bridge.lastOpened.current) {
          return ok(`${bridge.lastOpened.current.name} is already open. To show it, call navigate with page "matter". Do not call submit_new_matter again.`);
        }
        if (a.confirmed !== true || !confirmedByLawyer()) {
          return fail('Not confirmed yet. Read back client, matter name, number, responsible partner, documents and objective, ask the lawyer to confirm, and wait for their yes.');
        }
        const form = bridge.form.current;
        if (!form) return fail('The new matter form is not open.');
        try {
          return ok(await form.submit());
        } catch (e: any) { return fail(e?.message || 'Could not open the matter.'); }
      }
      case 'request_documents': {
        let target: MatterRecord | undefined;
        if (!pathRef.current.startsWith('/matters/new')) {
          const m = await resolve(a.matter);
          if (isReply(m)) return m;
          target = m;
        }
        setPicked(null);
        setMini(false);
        setAsk({ purpose: String(a.purpose || 'Add documents').slice(0, 160), matter: target });
        return ok('A file picker is showing in the Nyaya Setu panel. Ask the lawyer to choose the files. You will get a note when they arrive.');
      }
      case 'match_matter':
      case 'list_matters':
      case 'get_matter':
      case 'list_issues':
      case 'build_graph':
      case 'schedule_call':
      case 'call_when_ready':
      case 'ask_lisa':
      case 'my_calendar':
      case 'next_hearing':
      case 'my_tasks':
      case 'get_brief':
      case 'add_hearing_note':
      case 'my_email': {
        const args = { ...a };
        const global = name === 'match_matter' || name === 'list_matters' || name === 'my_calendar' || name === 'my_tasks' || name === 'get_brief' || name === 'my_email';
        if (!args.matter && currentMatter && !global) args.matter = currentMatter.id;
        const r = await osApi<ToolReply>('/voice/tool', { method: 'POST', json: { name, args } });
        // Show Nyaya Setu working: a matter question streams into the matter's Nyaya Setu tab.
        if (name === 'ask_lisa' && args.matter && r.status !== 'error' && !r.open) {
          const m = await resolve(String(args.matter));
          if (!isReply(m) && !(pathRef.current.startsWith(`/matters/${m.id}`) && new URLSearchParams(window.location.search).get('tab') === 'lisa')) {
            router.push(`/matters/${m.id}?tab=lisa`);
            return { ...r, message: `${r.message} The matter's Nyaya Setu tab is now open on screen so the lawyer can watch its work.` };
          }
        }
        // The server can ask to show a page, e.g. Settings, Mail and calendar when the mailbox is not connected yet.
        if (r.open && r.open.startsWith('/')) router.push(r.open);
        return r;
      }
      case 'browse_web': {
        if (a.confirmed !== true) return fail('Read the job back in one sentence and get a clear yes first.');
        const m = a.matter ? await resolve(String(a.matter)) : currentMatter || null;
        if (m && isReply(m)) return m;
        try {
          const r = await osApi<{ task: string }>('/browser/tasks', { method: 'POST', json: { goal: String(a.goal || ''), url: String(a.url || ''), matter: m?.id || '', source: 'voice' } });
          router.push(m ? `/matters/${m.id}?tab=browser&task=${r.task}` : `/browser?task=${r.task}`);
          return ok(`Nyaya Setu has started in ${m ? "the matter's own browser. Its Browser tab" : 'its browser. The Browser page'} is open so the lawyer can watch.` + ' It will stop and ask before submitting, paying or sending anything, and when a site wants a password or a CAPTCHA. Tell them in one or two sentences.');
        } catch (e: any) {
          return fail(e?.message || 'Nyaya Setu could not start its browser.');
        }
      }
      case 'start_objective': {
        if (a.confirmed !== true) return fail('Read the objective back and get a clear yes first.');
        const m = await resolve(a.matter);
        if (isReply(m)) return m;
        await osApi(`/matters/${m.id}/objective`, { method: 'POST', json: { objective: String(a.objective || '') } });
        router.push(`/matters/${m.id}?tab=plan`);
        return ok(`Nyaya Setu is planning "${String(a.objective).slice(0, 120)}" on ${m.name}. The plan needs the lawyer's approval on the Plan tab.`);
      }
      case 'pending_approvals': {
        if (!pending.length) return ok('Nothing is waiting for approval.');
        const rows = pending.slice(0, 5).map((p) => `${p.title} (${matterById(p.matter)?.name || 'a matter'})`);
        return ok(`${pending.length} waiting: ${rows.join('; ')}. Approving happens on the Approvals page.`);
      }
      case 'end_conversation':
        setTimeout(() => { void voiceRef.current?.stop(); setOpen(false); }, 2500);
        return ok('Ending the conversation.');
      default:
        return fail(`Unknown tool ${name}.`);
    }
  }, [bridge, currentMatter, matterById, pending, resolve, router]);

  const voice = useLisaVoice(runTool, onTurnComplete, `cgpt.voice.lines.${userId}`);
  voiceRef.current = voice;

  // Pages (the new-matter wizard) can speak to the live session.
  React.useEffect(() => {
    bridge.noteSink.current = voice.live ? voice.note : null;
    return () => { bridge.noteSink.current = null; };
  }, [bridge, voice.live, voice.note]);

  // Session clock for the minimized status pill.
  const [elapsed, setElapsed] = React.useState<string | undefined>(undefined);
  React.useEffect(() => {
    if (!voice.live) { setElapsed(undefined); return; }
    const t0 = Date.now();
    const tick = () => { const s = Math.floor((Date.now() - t0) / 1000); setElapsed(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [voice.live]);

  // Screen awareness: one compact line of what the lawyer sees, sent silently
  // when it changes. Text, not screenshots: precise and a fraction of the tokens.
  const screenRef = React.useRef({ pathname, currentMatter, pending: pending.length, ask, picked });
  screenRef.current = { pathname, currentMatter, pending: pending.length, ask, picked };
  React.useEffect(() => {
    if (!voice.live) return;
    let last = '';
    const tick = () => {
      const sc = screenRef.current;
      const tab = new URLSearchParams(window.location.search).get('tab');
      const parts: string[] = [];
      if (sc.pathname.startsWith('/matters/new')) parts.push(bridge.form.current?.snapshot() || 'New matter form is loading.');
      else if (sc.currentMatter) parts.push(`Matter ${sc.currentMatter.name} (${sc.currentMatter.number}), ${tab || 'overview'} tab. Nyaya Setu state: ${sc.currentMatter.lisa_state || 'idle'}.`);
      else parts.push(`Page: ${pageName(sc.pathname)}.`);
      if (sc.pending) parts.push(`${sc.pending} approval(s) waiting.`);
      if (sc.ask) parts.push(sc.picked ? `File picker: ${sc.picked.state} ${sc.picked.names.length} file(s).` : `File picker open, waiting for the lawyer to choose files for: ${sc.ask.purpose}.`);
      const line = parts.join(' ');
      if (line !== last) { last = line; voice.context(line); }
    };
    tick();
    const t = setInterval(tick, 1500);
    return () => clearInterval(t);
  }, [voice.live, voice.context, bridge]);

  React.useEffect(() => {
    const said = voice.lines.filter((l) => (l.role === 'user' || l.role === 'lisa') && l.text.trim()).slice(-8);
    if (!said.length) return;
    const text = said.map((l) => `${l.role === 'user' ? 'Lawyer' : 'Nyaya Setu'}: ${l.text.trim().slice(0, 300)}`).join('\n');
    try { sessionStorage.setItem(RECAP_KEY, JSON.stringify({ user: userId, at: Date.now(), page: pageName(pathRef.current), text })); } catch { /* private mode */ }
  }, [voice.lines, userId]);

  const begin = React.useCallback((language: VoiceLanguage = lang) => {
    if (listeningRef.current) { toast.message('Nyaya Setu is listening to a conversation. Stop listening to talk to it.'); return; }
    setOpen(true);
    setMini(false);
    setAsk(null);
    setPicked(null);
    let history: string | undefined;
    try {
      const r = JSON.parse(sessionStorage.getItem(RECAP_KEY) || 'null');
      if (r && r.user === userId && Date.now() - r.at < RECAP_TTL_MS && r.text) {
        const mins = Math.max(1, Math.round((Date.now() - r.at) / 60000));
        history = `About ${mins} minute(s) ago, on the ${r.page} page:\n${r.text}`;
      }
    } catch { /* ignore */ }
    void voice.start(language, pageName(pathRef.current), history);
  }, [lang, voice, userId]);

  // A new language takes a fresh session (Gemini Live fixes it at the start); the recap carries the thread over.
  const changeLanguage = React.useCallback(async (v: VoiceLanguage) => {
    setLang(v);
    try { localStorage.setItem(LANG_KEY, v); } catch { /* ignore */ }
    if (voice.live) { await voice.stop(); begin(v); }
  }, [voice, begin]);

  const close = React.useCallback(() => {
    void voice.stop();
    setOpen(false);
  }, [voice]);
  React.useEffect(() => { if (listeningOn && open) close(); }, [listeningOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const listen = () => {
    setOrbMenu(false);
    const m = /^\/matters\/([a-z0-9]+)/i.exec(pathname || '');
    void listening?.start(m && m[1] !== 'new' ? { matter: m[1] } : {});
  };

  // The Nyaya Setu command's microphone starts the same session as the orb.
  const beginRef = React.useRef(begin);
  beginRef.current = begin;
  React.useEffect(() => {
    bridge.registerVoice(() => beginRef.current());
    return () => bridge.registerVoice(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Alt+L toggles; Esc closes.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'l') { e.preventDefault(); if (open) close(); else begin(); }
      if (e.altKey && e.key.toLowerCase() === 'm' && open) { e.preventDefault(); setMini((v) => !v); }
      // Esc closes an open popover or menu first, not the conversation.
      if (e.key === 'Escape' && open && !document.querySelector('[data-radix-popper-content-wrapper]')) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, begin, close]);

  const onFiles = async (list: FileList | null) => {
    const files = Array.from(list || []).filter((f) => isSourceFile(f.name) || f.type.startsWith('audio/'));
    if (!files.length) { toast.error('Those files cannot be added', { description: 'Use PDF, Word, email, text or image files.' }); return; }
    const names = files.map((f) => f.name);
    setPicked({ names, state: 'sending' });
    try {
      const form = bridge.form.current;
      if (!ask?.matter && form) {
        const summary = form.addFiles(files);
        voice.note(`The lawyer added ${files.length} file(s) to the new matter: ${names.join(', ')}. ${summary}`);
      } else if (ask?.matter) {
        await uploadToMatter(ask.matter.id, files);
        voice.note(`The lawyer added ${files.length} file(s) to ${ask.matter.name}: ${names.join(', ')}. Nyaya Setu will index them and report what changed.`);
      } else {
        throw new Error('Open the new matter form or a matter first.');
      }
      setPicked({ names, state: 'done' });
      setTimeout(() => setAsk(null), 1800);
    } catch (e: any) {
      setPicked({ names, state: 'failed', error: e?.message });
      voice.note(`Adding the files failed: ${e?.message || 'unknown error'}.`);
    }
  };

  const orbState: VoiceOrbState = voice.status === 'error' ? 'muted'
    : voice.status === 'idle' || voice.status === 'ended' ? 'idle'
      : voice.muted && voice.status === 'listening' ? 'muted' : (voice.status as VoiceOrbState);
  const level = voice.status === 'speaking' ? voice.outLevel : voice.micLevel;
  const convMode: VoiceMode = voice.status === 'connecting' ? 'connecting' : voice.status === 'thinking' ? 'thinking' : voice.status === 'speaking' ? 'speaking' : 'listening';
  const ended = voice.status === 'ended' || voice.status === 'error';
  const turns: VoiceTurn[] = voice.lines.filter((l) => l.role !== 'tool').map((l) => ({ id: String(l.id), role: l.role === 'user' ? 'user' : l.role === 'divider' ? 'divider' : 'assistant', text: l.text }));
  // Minimized view: the latest line as a short live caption (its tail while it streams).
  const last = voice.lines.filter((l) => (l.role === 'user' || l.role === 'lisa') && l.text.trim()).at(-1);
  const caption: { who: string; text: string } | null = ended
    ? { who: 'Nyaya Setu', text: STATUS_LABEL[voice.status] }
    : voice.status === 'connecting' ? { who: 'Nyaya Setu', text: 'Connecting' }
      : last ? { who: last.role === 'user' ? 'You' : voice.status === 'thinking' ? `Nyaya Setu, ${voice.activity || 'working'}` : 'Nyaya Setu', text: tail(last.text.trim(), 180) }
        : voice.activity ? { who: 'Nyaya Setu', text: voice.activity } : null;
  const { corner, setCorner } = useCorner();
  const dLaunch = useCornerDrag(corner, setCorner);
  const dPanel = useCornerDrag(corner, setCorner);
  const dMini = useCornerDrag(corner, setCorner);
  const panelDrag = useDragControls();
  // Right-hand corners step aside for the intake panel on the new-matter page.
  const right = cn(CORNER_POS[corner], intakeOpen && corner.endsWith('r') && 'sm:right-[424px]');
  const origin = CORNER_ORIGIN[corner];
  const dragProps = { drag: true, dragMomentum: false, dragElastic: 0.08 } as const;

  return (
    <>
      <AgentGlow
        active={open && (voice.live || voice.status === 'connecting')}
        state={voice.status === 'speaking' ? 'speaking' : voice.status === 'listening' ? 'listening' : 'working'}
      />
      <AnimatePresence initial={false}>
        {!open && !listeningOn && (
          <motion.button
            key="orb"
            data-lisa-voice=""
            type="button"
            ref={(el: HTMLButtonElement | null) => { dLaunch.ref.current = el; }}
            {...dragProps}
            style={dLaunch.style}
            onDragStart={dLaunch.onDragStart}
            onDragEnd={dLaunch.onDragEnd}
            onClick={() => { if (!dLaunch.wasDrag()) begin(); }}
            onContextMenu={(e) => { if (!listening) return; e.preventDefault(); setOrbMenu(true); }}
            initial={reduce ? false : { opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className={cn('pointer-events-auto fixed z-[100] grid size-12 cursor-grab touch-none place-items-center rounded-full active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary', right)}
            aria-label="Talk to Nyaya Setu (Alt+L). Drag to move. Right-click or long-press for more."
            title="Talk to Nyaya Setu (Alt+L). Right-click or long-press to listen to a conversation. Drag to any corner."
          >
            {/* The same blue orb as the live session, slowly alive until a session starts. */}
            <VoiceOrb state="ready" variant="blue" className="pointer-events-none -m-6 size-24" />
          </motion.button>
        )}
      </AnimatePresence>
      {listening && !open && !listeningOn && (
        <Popover open={orbMenu} onOpenChange={setOrbMenu}>
          <PopoverAnchor asChild><span aria-hidden className={cn('pointer-events-none fixed z-[99] size-12', right)} /></PopoverAnchor>
          <PopoverContent side={corner.startsWith('t') ? 'bottom' : 'top'} align={corner.endsWith('r') ? 'end' : 'start'} className="w-56 p-1">
            <button type="button" onClick={() => { setOrbMenu(false); begin(); }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-muted">
              <Mic className="size-4 text-muted-foreground" />Talk to Nyaya Setu
            </button>
            <button type="button" onClick={listen} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-muted">
              <AudioLines className="size-4 text-primary" />Listen to a conversation
            </button>
            <div className="my-1 h-px bg-border" role="separator" />
            <button type="button" onClick={() => { setOrbMenu(false); router.push('/conversations'); }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-muted">
              <ListMusic className="size-4 text-muted-foreground" />Recordings
            </button>
            <button type="button" onClick={() => { setOrbMenu(false); router.push('/conversations/trash'); }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-muted">
              <Trash2 className="size-4 text-muted-foreground" />Recently discarded
            </button>
          </PopoverContent>
        </Popover>
      )}

      <AnimatePresence>
        {open && !mini && (
          <motion.section
            key="panel"
            data-lisa-voice=""
            role="dialog"
            aria-label="Nyaya Setu voice"
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.4, y: 40 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.5, y: 40 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            ref={(el: HTMLElement | null) => { dPanel.ref.current = el; }}
            {...dragProps}
            dragListener={false}
            dragControls={panelDrag}
            onDragStart={dPanel.onDragStart}
            onDragEnd={dPanel.onDragEnd}
            style={{ ...dPanel.style, transformOrigin: origin }}
            className={cn('pointer-events-auto fixed z-[100] flex max-h-[calc(100dvh-32px)] w-[min(360px,calc(100vw-32px))] flex-col overflow-y-auto rounded-[28px] border border-border/60 bg-background elev-3 dark:bg-popover', right)}
          >
            <header
              className="flex cursor-grab touch-none items-center gap-1 px-4 pt-3 active:cursor-grabbing"
              title="Drag to move Nyaya Setu to another corner"
              onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('button,select,input,a')) panelDrag.start(e); }}
            >
              <p className="flex-1 font-serif text-lg leading-none">Nyaya Setu</p>
              <LanguagePicker value={lang} disabled={voice.status === 'connecting'} onChange={changeLanguage} />
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className={cn(ghostButton, 'size-8')} aria-label="About Nyaya Setu voice" title="About Nyaya Setu voice"><Info className="size-4" /></button>
                </PopoverTrigger>
                <PopoverContent side="top" align="end" className="w-[260px] text-xs leading-relaxed">
                  Speech is handled by Gemini Live in a Google US region, with no training on firm data. Answers come from Nyaya Setu and your {terms().matter} record. Nyaya Setu never approves, sends or deletes by voice.
                  <p className="mt-2 text-muted-foreground">Alt+L starts or ends a conversation. Alt+M minimizes. Drag Nyaya Setu to any corner.</p>
                </PopoverContent>
              </Popover>
              <button type="button" onClick={() => setMini(true)} className={cn(ghostButton, 'size-8')} aria-label="Minimize to the orb, keep talking (Alt+M)" title="Minimize to the orb, keep talking (Alt+M)"><Minimize2 className="size-4" /></button>
              <button type="button" onClick={close} className={cn(ghostButton, 'size-8')} aria-label="Close Nyaya Setu voice"><X className="size-4" /></button>
            </header>

            <VoiceConversation
              className="max-w-none rounded-none border-0 bg-transparent pt-1 dark:bg-transparent"
              mode={convMode}
              amplitude={0}
              transcript={turns}
              assistantLabel="lisa"
              caption={ended ? STATUS_LABEL[voice.status] : voice.activity || undefined}
              muted={voice.muted}
              onToggleMute={voice.live ? () => voice.setMuted(!voice.muted) : undefined}
              onEnd={voice.live || voice.status === 'connecting' ? close : undefined}
              orb={<VoiceOrb state={orbState} level={level} variant="blue" className="pointer-events-none -m-12 size-64" />}
            >
              {voice.error && <p className="w-full rounded-xl bg-blocked-soft px-3 py-2 text-xs text-blocked">{voice.error}</p>}
              {ended && (
                <button type="button" onClick={() => begin()} className={cn(inkButton, 'rounded-full px-4 py-1.5 text-sm font-medium')}>
                  {voice.status === 'error' ? 'Try again' : 'Talk again'}
                </button>
              )}

              <AnimatePresence>
                {ask && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="w-full overflow-hidden">
                    <div
                      className="rounded-2xl border border-dashed border-primary/40 bg-accent-soft/50 p-3"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => { e.preventDefault(); void onFiles(e.dataTransfer.files); }}
                    >
                      <p className="text-sm font-medium">{ask.purpose}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{ask.matter ? `Adds to ${ask.matter.name}` : 'Nyaya Setu reads them and fills the form'}. PDF, Word, email, text or images.</p>
                      {picked ? (
                        <p className={cn('mt-2 text-xs', picked.state === 'failed' ? 'text-blocked' : 'text-muted-foreground')}>
                          {picked.state === 'sending' ? 'Adding ' : picked.state === 'done' ? 'Added ' : `Not added: ${picked.error}. `}
                          {picked.names.slice(0, 3).join(', ')}{picked.names.length > 3 ? ` and ${picked.names.length - 3} more` : ''}
                        </p>
                      ) : (
                        <div className="mt-2 flex gap-2">
                          <button type="button" onClick={() => fileRef.current?.click()} className={cn(inkButton, 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium')}>
                            <FileUp className="size-3.5" /> Choose files
                          </button>
                          <button type="button" onClick={() => { setAsk(null); voice.note('The lawyer dismissed the file picker.'); }} className={cn(ghostButton, 'px-3 py-1.5 text-xs')}>Not now</button>
                        </div>
                      )}
                      <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {voice.live && !turns.some((t, i) => t.role !== 'divider' && i > turns.findLastIndex((x) => x.role === 'divider')) && !ask && (
                <Suggestions
                  suggestions={suggestions()}
                  selectedSuggestion={null}
                  cycle={0}
                  onSuggestion={(text) => voice.say(text)}
                  className="justify-center"
                />
              )}

              <form
                className={cn(field, 'flex w-full items-center rounded-full pl-3.5')}
                onSubmit={(e) => { e.preventDefault(); const t = typed.trim(); if (t && voice.live) { voice.say(t); setTyped(''); } }}
              >
                <input value={typed} onChange={(e) => setTyped(e.target.value)} disabled={!voice.live} placeholder="Or type to Nyaya Setu" className="min-w-0 flex-1 bg-transparent py-2 text-[13px] outline-none placeholder:text-foreground/35 disabled:opacity-50" aria-label="Type a message to Nyaya Setu" />
                <button type="submit" disabled={!voice.live || !typed.trim()} className={cn(ghostButton, 'size-8 disabled:opacity-30')} aria-label="Send"><Send className="size-3.5" /></button>
              </form>
            </VoiceConversation>
          </motion.section>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && mini && (
          <motion.div
            key="mini"
            data-lisa-voice=""
            role="dialog"
            aria-label="Nyaya Setu voice, minimized"
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            ref={(el: HTMLDivElement | null) => { dMini.ref.current = el; }}
            {...dragProps}
            onDragStart={dMini.onDragStart}
            onDragEnd={dMini.onDragEnd}
            style={{ ...dMini.style, transformOrigin: origin }}
            className={cn('pointer-events-none fixed z-[100] flex w-[min(300px,calc(100vw-32px))] gap-2',
              corner.startsWith('t') ? 'flex-col-reverse' : 'flex-col',
              corner.endsWith('r') ? 'items-end' : 'items-start', right)}
          >
            {/* Live caption: small, translucent, and click-through so the page stays usable. */}
            <AnimatePresence mode="popLayout">
              {caption && (
                <motion.div
                  key="caption"
                  initial={{ opacity: 0, y: corner.startsWith('t') ? -6 : 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  aria-live="polite"
                  className="max-w-full rounded-2xl border border-border/50 bg-background/80 px-3 py-2 elev-2 backdrop-blur-md dark:bg-popover/80"
                >
                  <p className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
                    <span className={cn('size-1.5 rounded-full', voice.status === 'speaking' ? 'bg-primary' : voice.status === 'listening' ? 'bg-foreground/40' : 'animate-pulse bg-run')} />
                    {caption.who}
                    {elapsed && <span className="ml-auto tabular-nums normal-case tracking-normal">{elapsed}</span>}
                  </p>
                  <p className="mt-0.5 line-clamp-3 text-[13px] leading-snug text-foreground/90">{caption.text}</p>
                </motion.div>
              )}
            </AnimatePresence>
            <div className={cn('pointer-events-auto flex cursor-grab touch-none items-center gap-1 active:cursor-grabbing', corner.endsWith('r') && 'flex-row-reverse')}>
              <button type="button" onClick={() => { if (!dMini.wasDrag()) setMini(false); }} className="grid size-12 place-items-center rounded-full" aria-label="Expand Nyaya Setu voice" title="Expand">
                <VoiceOrb state={orbState} level={level} variant="blue" className="pointer-events-none -m-6 size-24" />
              </button>
              <div className={cn('flex items-center gap-0.5 rounded-full border border-border/50 bg-background/80 p-0.5 elev-2 backdrop-blur-md dark:bg-popover/80', corner.endsWith('r') && 'flex-row-reverse')}>
                {voice.live && (
                  <button type="button" onClick={() => { if (!dMini.wasDrag()) voice.setMuted(!voice.muted); }} className={cn(ghostButton, 'size-8', voice.muted && 'bg-blocked-soft text-blocked ring-1 ring-blocked/40 hover:bg-blocked-soft')} aria-label={voice.muted ? 'Unmute microphone' : 'Mute microphone'} title={voice.muted ? 'Unmute' : 'Mute'}>
                    {voice.muted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
                  </button>
                )}
                <button type="button" onClick={() => { if (!dMini.wasDrag()) setMini(false); }} className={cn(ghostButton, 'size-8')} aria-label="Expand Nyaya Setu voice" title="Expand"><Maximize2 className="size-3.5" /></button>
                <button type="button" onClick={() => { if (!dMini.wasDrag()) close(); }} className="grid size-8 place-items-center rounded-full bg-blocked text-white hover:opacity-90" aria-label="End conversation" title="End"><PhoneOff className="size-3.5" /></button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function LanguagePicker({ value, onChange, disabled }: { value: VoiceLanguage; onChange: (v: VoiceLanguage) => void; disabled?: boolean }) {
  const country = useCountry();
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as VoiceLanguage)}
      className="h-8 rounded-full border border-foreground/[0.1] bg-background/60 px-2.5 text-xs outline-none disabled:opacity-60"
      aria-label="Voice language"
      title={disabled ? 'Connecting' : 'Voice language. Changing it mid-conversation restarts Nyaya Setu in that language.'}
    >
      {voiceLanguagesFor(country.code).map((k) => <option key={k} value={k}>{VOICE_LANGUAGES[k].label}</option>)}
    </select>
  );
}
