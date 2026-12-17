// (server-only) Listening mode and conversational intake: the conversation
// record (the `conversations` collection, mode listening|interactive), its
// recorded pieces and diarized transcript, processing (the engine's
// conversation_process job) and filing to a matter. Every piece of audio and
// every transcript is kept (pilot): filing copies them to the matter as
// sources (origin "listening"); discarding only marks the record.
//
// Who may act: the lawyer who started it, and, once it is on a matter, that
// matter's team (not walled, matter not deleted). Others get a 404.
import { assertAiAllowed } from './license-server';
import { adminPb, audit, HttpError, teamMatter } from './server';
import { queueJob } from './jobs';
import { joinAudio, transcribeDiarized, transcribeWhere, TranscribeUnavailable, type DiarizedSegment } from './transcribe';
import { meterUsage } from './platform-usage';
import { normaliseCaseNumber, normalisePhone, openMatter, OpenMatterBody } from './matter-open';
import { COURT_FROM_TEXT, gapWrite, writeGapToRecords } from './gap-fields';
import { PROCESSING_STALE_MS, PROGRESS_PCT, progressAt, RESTORE_EXPIRED_TEXT, restoreState, shownName } from './conversation-stuck';
import { intakeContext } from '@/app/api/os/intake/_shared';
import type { ConversationAudio, ConversationGap, ConversationRecord, ConversationSegment, ConversationSpeaker, MatterRecord, SpeakerRole, UserRecord } from './types';
import { terms } from '@/lib/os/country';

export const PIECE_SECONDS = 15;
/** One consistent pass over the whole recording on Stop, up to this long; longer keeps the live pieces' labels. */
export const FINAL_PASS_MAX_SECONDS = 30 * 60;
const ID = /^[a-z0-9]{1,30}$/;

// ── Access ─────────────────────────────────────────────────────────────────

export async function loadConversation(user: Pick<UserRecord, 'id' | 'firm'>, id: string): Promise<ConversationRecord> {
  if (!ID.test(id)) throw new HttpError(404, 'Conversation not found');
  const pb = await adminPb();
  const c = await pb.collection('conversations').getOne<ConversationRecord>(id).catch(() => null);
  if (!c || c.firm !== user.firm || !c.mode) throw new HttpError(404, 'Conversation not found');
  if (c.matter) {
    // On a matter: its team decides (the starter too, only while on the team).
    await teamMatter(user, c.matter).catch(() => { throw new HttpError(404, 'Conversation not found'); });
  } else if (c.started_by !== user.id) {
    throw new HttpError(404, 'Conversation not found');
  }
  return c;
}

/** Start a conversation, optionally inside a matter (then it is filed there). */
export async function createConversation(user: UserRecord, b: { mode: 'listening' | 'interactive'; matter?: string }) {
  await assertAiAllowed(user.firm);
  let matter: MatterRecord | null = null;
  if (b.matter) {
    matter = await teamMatter(user, b.matter);
    // The audio is transcribed by a model: a client that does not permit AI is never recorded for Nyaya Setu.
    if ((matter as any).client_ai_policy?.ai_permitted === 'no') throw new HttpError(403, `The client does not permit AI on this ${terms().matter}, so Nyaya Setu cannot listen to it.`);
  }
  const pb = await adminPb();
  const rec = await pb.collection('conversations').create<ConversationRecord>({
    firm: user.firm, matter: matter?.id || '', started_by: user.id, mode: b.mode, status: 'recording',
    languages: [], segments: [], speakers: [], summary: '', extraction: null, match: null, gaps: [], audio: [], error: '',
  });
  await audit({ firm: user.firm, matter: matter?.id, actor: user, type: 'conversation.started', summary: `${user.name} started ${b.mode === 'listening' ? 'listening mode' : 'a conversation with Nyaya Setu'}${matter ? ` on ${matter.name}` : ''}`, resourceType: 'conversation', resourceId: rec.id });
  return rec;
}

// ── Recording ──────────────────────────────────────────────────────────────

// One upload at a time per conversation: segments are read, extended and written back.
const locks = new Map<string, Promise<unknown>>();
export async function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  locks.set(key, run);
  try { return await run; } finally { if (locks.get(key) === run) locks.delete(key); }
}

/** Where piece `seq` starts: the length of every earlier piece (a missing one counts as a full piece). */
export function pieceOffset(audio: ConversationAudio[], seq: number): number {
  let t = 0;
  for (let s = 0; s < seq; s++) {
    const a = audio.find((x) => x.seq === s);
    t += a ? Number(a.seconds) || 0 : PIECE_SECONDS;
  }
  return Math.round(t * 100) / 100;
}

/** New turns into the transcript, in time order, numbered from 0. */
export function mergeSegments(existing: ConversationSegment[], added: DiarizedSegment[]): ConversationSegment[] {
  const all = [...existing.map(({ i: _i, ...s }) => s), ...added.map((s) => ({ ...s, role: '' as const }))];
  all.sort((a, b) => a.start - b.start || a.end - b.end);
  return all.map((s, i) => ({ i, speaker: s.speaker, role: (s as any).role || '', start: s.start, end: s.end, text: s.text, lang: s.lang }));
}

/** Names Nyaya Setu should spell right: the matter's client and name, and the firm's people. */
async function vocabulary(c: ConversationRecord): Promise<string> {
  const pb = await adminPb();
  const people = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: c.firm }), fields: 'name', batch: 200 }).catch(() => []);
  const parts = people.map((u: any) => u.name);
  if (c.matter) {
    const m = await pb.collection('matters').getOne<any>(c.matter, { fields: 'name,client', expand: 'client' }).catch(() => null);
    if (m) parts.unshift(m.name, m.expand?.client?.name || '');
  }
  return parts.filter(Boolean).join(', ');
}

/** A live piece's whole transcription budget (attempts included, see transcribe.ts PIECE_ATTEMPT_MS). */
export const PIECE_TIMEOUT_MS = 90_000;

/** Work that runs after the response (the route passes Next's after()); by default it just runs. */
export type Background = (fn: () => Promise<void>) => void;
const runNow: Background = (fn) => { void fn().catch(() => {}); };

const withoutError = ({ error: _e, ...a }: ConversationAudio): ConversationAudio => a;

/** A piece that failed: worth one more try unless transcription is not set up here at all. */
const retryable = (err: unknown) => !(err instanceof TranscribeUnavailable) || /try again/i.test(String((err as Error).message));

/**
 * Keep a recorded piece and add its turns to the transcript. A piece already
 * received (same seq) is not added twice. If transcription fails the audio is
 * still kept, the piece is tried once more in the background (the response
 * does not wait), and the final pass on Stop transcribes it in any case.
 */
export async function addAudio(user: UserRecord, id: string, file: File, opts: { seq: number; final?: boolean; seconds?: number }, background: Background = runNow) {
  await assertAiAllowed(user.firm);
  return serial(id, async () => {
    const c = await loadConversation(user, id);
    if (c.started_by !== user.id) throw new HttpError(403, 'Only the person recording can add audio');
    if (c.status !== 'recording') throw new HttpError(409, 'This conversation has stopped recording');
    const audio = [...(c.audio || [])];
    const dup = audio.find((a) => a.seq === opts.seq);
    if (dup && !dup.error) return { segments_added: 0, segments: [] as ConversationSegment[], duplicate: true };

    const pb = await adminPb();
    let fileName = dup?.file || '';
    if (!dup) {
      const form = new FormData();
      form.append('files+', file, file.name || `piece-${opts.seq}.m4a`);
      const before = new Set(c.files || []);
      const up = await pb.collection('conversations').update<ConversationRecord>(c.id, form);
      fileName = (up.files || []).find((f) => !before.has(f)) || '';
    }
    const offset = pieceOffset(audio, opts.seq);
    const name = file.name || 'piece.m4a';
    const prompt = await vocabulary(c);
    const recent = (c.segments || []).filter((s) => s.start < offset).slice(-6).map((s) => ({ speaker: s.speaker, text: s.text }));
    let added: DiarizedSegment[] = [];
    let seconds = Number(opts.seconds) || 0;
    let error = '';
    let again = false;
    try {
      const t = await transcribeDiarized(file, name, { prompt, offset, context: recent, timeoutMs: PIECE_TIMEOUT_MS, piece: true });
      added = t.segments;
      seconds = seconds || t.duration;
      await meterUsage(user.firm, 'transcribe_seconds', t.duration);
    } catch (err: any) {
      error = String(err?.message || 'Transcription failed').slice(0, 300);
      if (!(err instanceof TranscribeUnavailable)) console.warn('[conversation] piece transcription failed:', error);
      again = retryable(err);
    }
    const entry: ConversationAudio = { file: fileName, seconds: Math.round((seconds || PIECE_SECONDS) * 100) / 100, seq: opts.seq, ...(error ? { error } : {}) };
    const nextAudio = [...audio.filter((a) => a.seq !== opts.seq), entry].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const segments = mergeSegments(c.segments || [], added);
    const languages = [...new Set([...(c.languages || []), ...added.map((s) => s.lang)].filter(Boolean))];
    await pb.collection('conversations').update(c.id, { audio: nextAudio, segments, languages });
    if (again) background(async () => { await retryPiece(user, c.id, file, name, opts.seq, { prompt, offset, context: recent }); });
    const fresh = new Set(added.map((s) => `${s.start}|${s.text}`));
    return { segments_added: added.length, segments: segments.filter((s) => fresh.has(`${s.start}|${s.text}`)), ...(error ? { error, retrying: again } : {}), ...(opts.final ? { final: true } : {}) };
  });
}

/**
 * One more try for a live piece whose transcription failed, right after the
 * upload answered. Its turns are merged and its error cleared while the
 * conversation is still recording; once Stop is pressed the final pass reads
 * the whole recording instead (and retries failed pieces itself).
 */
export async function retryPiece(user: Pick<UserRecord, 'firm'>, id: string, file: Blob, name: string, seq: number, o: { prompt: string; offset: number; context: { speaker: string; text: string }[] }) {
  let t;
  try {
    t = await transcribeDiarized(file, name, { prompt: o.prompt, offset: o.offset, context: o.context, timeoutMs: PIECE_TIMEOUT_MS, piece: true });
    await meterUsage(user.firm, 'transcribe_seconds', t.duration);
  } catch (err: any) {
    console.warn('[conversation] piece retry failed:', String(err?.message || err).slice(0, 200));
    return false;
  }
  return serial(id, async () => {
    const pb = await adminPb();
    const c = await pb.collection('conversations').getOne<ConversationRecord>(id);
    const entry = (c.audio || []).find((a) => a.seq === seq);
    // Already fixed (the phone sent it again), or Stop came first: nothing to do.
    if (c.status !== 'recording' || !entry?.error) return false;
    // Its length stays as recorded: later pieces were placed on the clock with it.
    const audio = (c.audio || []).map((a) => (a.seq === seq ? withoutError(a) : a));
    const languages = [...new Set([...(c.languages || []), ...t.segments.map((s) => s.lang)].filter(Boolean))];
    await pb.collection('conversations').update(id, { audio, segments: mergeSegments(c.segments || [], t.segments), languages });
    return true;
  });
}

// ── Processing ─────────────────────────────────────────────────────────────

async function pieceBytes(c: ConversationRecord, file: string): Promise<Buffer> {
  const pb = await adminPb();
  const token = await pb.files.getToken();
  const res = await fetch(pb.files.getURL(c as any, file, { token }));
  if (!res.ok) throw new Error(`Could not read ${file} (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** The recorded pieces in order, as one Opus file when there is more than one. */
async function wholeRecording(c: ConversationRecord): Promise<{ data: Buffer; name: string } | null> {
  const pieces = (c.audio || []).filter((a) => a.file).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  if (!pieces.length) return null;
  const bytes = await Promise.all(pieces.map(async (p) => ({ data: await pieceBytes(c, p.file), name: p.file })));
  if (bytes.length === 1) return bytes[0];
  return { data: await joinAudio(bytes), name: 'conversation.ogg' };
}

/** Pieces whose live transcription failed, transcribed again in parallel and merged into the transcript. */
async function retryFailedPieces(c: ConversationRecord) {
  const audio = c.audio || [];
  const failed = audio.filter((a) => a.error && a.file);
  const results = await Promise.all(failed.map(async (a) => {
    const data = await pieceBytes(c, a.file);
    const t = await transcribeDiarized(new Blob([new Uint8Array(data)]), a.file, { prompt: await vocabulary(c), offset: pieceOffset(audio, a.seq ?? 0), timeoutMs: PIECE_TIMEOUT_MS, piece: true });
    await meterUsage(c.firm, 'transcribe_seconds', t.duration);
    return { seq: a.seq, segments: t.segments };
  }).map((p) => p.catch(() => null)));
  const ok = results.filter((r): r is { seq: number | undefined; segments: DiarizedSegment[] } => !!r && r.segments.length > 0);
  if (!ok.length) return;
  const pb = await adminPb();
  const fresh = await pb.collection('conversations').getOne<ConversationRecord>(c.id);
  const fixed = new Set(ok.map((r) => r.seq));
  await pb.collection('conversations').update(c.id, {
    segments: mergeSegments(fresh.segments || [], ok.flatMap((r) => r.segments)),
    audio: (fresh.audio || []).map((a) => (fixed.has(a.seq) ? withoutError(a) : a)),
  });
}

/** Seconds of audio recorded so far (for the progress estimate). */
export const recordedSeconds = (c: Pick<ConversationRecord, 'audio'>) => (c.audio || []).reduce((n, a) => n + (Number(a.seconds) || 0), 0);

/**
 * On Stop: one pass over the whole recording so a voice keeps one letter from
 * start to end (pieces are transcribed separately while recording), then the
 * engine job. If the pass fails, the live transcript is used, with the pieces
 * that failed live transcribed again. After a pass that worked, no piece
 * carries an error any more: the transcript has its words.
 */
async function finalize(user: UserRecord, id: string) {
  const pb = await adminPb();
  let c = await pb.collection('conversations').getOne<ConversationRecord>(id);
  const seconds = recordedSeconds(c);
  const failedPieces = (c.audio || []).some((a) => a.error);
  let passed = false;
  if ((c.audio || []).length && (seconds <= FINAL_PASS_MAX_SECONDS || !(c.segments || []).length)) {
    try {
      const whole = await wholeRecording(c);
      if (whole) {
        const t = await transcribeDiarized(new Blob([new Uint8Array(whole.data)]), whole.name, { prompt: await vocabulary(c), timeoutMs: 5 * 60_000 });
        await meterUsage(c.firm, 'transcribe_seconds', t.duration);
        if (t.segments.length) {
          await pb.collection('conversations').update(id, { segments: mergeSegments([], t.segments), languages: t.languages, audio: (c.audio || []).map(withoutError) });
          passed = true;
        }
      }
    } catch (err: any) {
      const msg = String(err?.message || err).slice(0, 200);
      if (failedPieces || !(c.segments || []).length) console.warn('[conversation] final pass failed, using the live transcript:', msg);
    }
  }
  // The live transcript has holes where a piece failed: those pieces, all at once.
  if (!passed && failedPieces) await retryFailedPieces(c).catch((e: any) => console.warn('[conversation] failed pieces not recovered:', String(e?.message || e).slice(0, 200)));
  c = await pb.collection('conversations').getOne<ConversationRecord>(id);
  if (!(c.segments || []).length) {
    await pb.collection('conversations').update(id, { status: 'failed', error: 'Nyaya Setu did not hear any speech in this recording. The audio is kept.', progress: progressAt('failed', seconds, new Date(), c.progress?.pct ?? 0) });
    return;
  }
  const { input } = await intakeContext(user, pb);
  await queueJob(user, 'conversation_process', { ref: id, matter: c.matter || undefined, input });
  await audit({ firm: c.firm, matter: c.matter || undefined, actor: user, type: 'conversation.processing', summary: `Nyaya Setu is working through a ${Math.max(1, Math.round(seconds / 60))} min conversation (transcribed ${transcribeWhere()})`, resourceType: 'conversation', resourceId: id });
}

/** Stop and process: status processing now, the transcript pass and the engine job in the background. */
export async function processConversation(user: UserRecord, id: string, run: (p: Promise<void>) => void = (p) => { void p; }) {
  const c = await loadConversation(user, id);
  const stale = c.status === 'processing' && Date.now() - Date.parse(String(c.updated).replace(' ', 'T')) > PROCESSING_STALE_MS;
  if (c.status === 'processing' && !stale) return { status: 'processing' as const };
  if (!['recording', 'ready', 'failed'].includes(c.status) && !stale) throw new HttpError(409, c.status === 'filed' ? 'This conversation is already filed' : 'This conversation was discarded');
  if (!(c.audio || []).length && !(c.segments || []).length) throw new HttpError(400, 'Nothing was recorded');
  const pb = await adminPb();
  const seconds = recordedSeconds(c);
  // The final pass starts now: the phone and web show "Transcribing" with the time left.
  await pb.collection('conversations').update(c.id, { status: 'processing', error: '', progress: progressAt('transcribing', seconds) });
  run(finalize(user, c.id).catch(async (err: any) => {
    console.warn('[conversation] processing could not start:', String(err?.message || err).slice(0, 200));
    await pb.collection('conversations').update(c.id, { status: 'failed', error: 'Nyaya Setu could not start working on this conversation. Try again.', progress: progressAt('failed', seconds, new Date(), PROGRESS_PCT.transcribing) }).catch(() => {});
  }));
  return { status: 'processing' as const };
}

// ── After processing: relabel, answer, file, discard ───────────────────────

export const SPEAKER_NAME_MAX = 80;

/**
 * The lawyer sets a speaker's role and/or name (an empty name clears it). The
 * speaker is marked `edited`: Nyaya Setu keeps the role and name as set from then on
 * (a voice renamed while recording has no role yet; Nyaya Setu fills that in).
 */
export function relabel(c: Pick<ConversationRecord, 'speakers' | 'segments'>, speaker: string, change: { role?: SpeakerRole; name?: string }) {
  const speakers: ConversationSpeaker[] = [...(c.speakers || [])];
  const at = speakers.findIndex((s) => s.label === speaker);
  if (at < 0 && !(c.segments || []).some((s) => s.speaker === speaker)) throw new HttpError(400, 'Unknown speaker');
  if (!change.role && change.name === undefined) throw new HttpError(400, 'Give a role or a name');
  const next: ConversationSpeaker = at < 0 ? { label: speaker, confidence: 0 } : { ...speakers[at] };
  if (change.role) {
    next.role = change.role;
    next.confidence = 1;
  }
  if (change.name !== undefined) {
    const name = change.name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SPEAKER_NAME_MAX);
    if (name) {
      next.name = name;
      next.name_confidence = 1;
    } else {
      delete next.name;
      delete next.name_confidence;
    }
  }
  next.edited = true;
  if (at < 0) speakers.push(next);
  else speakers[at] = next;
  const segments = change.role ? (c.segments || []).map((s) => (s.speaker === speaker ? { ...s, role: change.role! } : s)) : (c.segments || []);
  return { speakers, segments };
}

export { COURT_FROM_TEXT };

/**
 * The advocate answered a gap (typed or said). The gap is marked answered with
 * their words as the quote; the answer goes into the extraction and, once the
 * conversation is on a matter, onto the matter or its client.
 */
export async function answerGap(user: UserRecord, c: ConversationRecord, gapId: string, answer: string) {
  const gaps: ConversationGap[] = [...(c.gaps || [])];
  const at = gaps.findIndex((g) => g.id === gapId);
  if (at < 0) throw new HttpError(400, 'Unknown question');
  const text = answer.trim().slice(0, 2000);
  if (!text) throw new HttpError(400, 'Give the answer');
  const w = gapWrite(gaps[at].field, text, { quote: text, source: 'advocate', sourceName: 'You', question: gaps[at].question });
  if (typeof w === 'string') throw new HttpError(400, w);
  const g = { ...gaps[at], answered: true, answer: w.value, quote: text, source: 'advocate' };
  gaps[at] = g;
  const pb = await adminPb();
  if (c.status === 'filed' && c.matter) {
    // The advocate's own answer is the office's word: it may correct what the matter had.
    const m = await teamMatter(user, c.matter);
    await writeGapToRecords(pb, w, { matter: m.id, client: m.client || undefined }, false);
  }
  await pb.collection('conversations').update(c.id, { gaps, extraction: w.extraction({ ...(c.extraction || {}) }) });
  await audit({ firm: c.firm, matter: c.matter || undefined, actor: user, type: 'conversation.gap_answered', summary: `${user.name} answered: ${g.question.slice(0, 160)}`, resourceType: 'conversation', resourceId: c.id, detail: { field: g.field } });
  return g;
}

/** Questions the filed matter now answers itself: marked answered from the record, so they stop asking. */
export function reconcileGaps(gaps: ConversationGap[], known: Record<string, string>): ConversationGap[] {
  return gaps.map((g) => {
    if (g.answered) return g;
    const v = String(known[g.field] || '').trim();
    return v ? { ...g, answered: true, answer: v, quote: '', source: 'matter' } : g;
  });
}

/** What a matter and its client already hold, by gap field. */
async function knownOnMatter(matterId: string, extra: Record<string, unknown> = {}): Promise<Record<string, string>> {
  const pb = await adminPb();
  const m = await pb.collection('matters').getOne<any>(matterId, { fields: 'id,name,number,client,court_code,case_numbers,cnr,matter_type' }).catch(() => null);
  if (!m) return {};
  const cl = m.client ? await pb.collection('clients').getOne<any>(m.client, { fields: 'id,name,phone,email' }).catch(() => null) : null;
  const out: Record<string, string> = {
    client_name: cl?.name || '', client_phone: cl?.phone || '', client_email: cl?.email || '', matter_name: m.name || '', matter_number: m.number || '',
    court: m.court_code ? ({ TSHC: 'Telangana High Court', APHC: 'Andhra Pradesh High Court', other: `Recorded on the ${terms().matter}` } as Record<string, string>)[m.court_code] || '' : '',
    case_numbers: Array.isArray(m.case_numbers) ? m.case_numbers.join(', ') : '', cnr: m.cnr || '',
  };
  // What the advocate typed on the new-matter form counts as known too.
  for (const [k, v] of Object.entries(extra)) {
    const t = Array.isArray(v) ? v.join(', ') : String(v ?? '').trim();
    if (t && !out[k]) out[k] = t;
  }
  if (!out.case_type && m.matter_type) out.case_type = m.matter_type;
  return out;
}

/** The transcript as a text document: summary, speakers, then the turns with times and roles. */
export function transcriptDocument(c: Pick<ConversationRecord, 'segments' | 'speakers' | 'summary' | 'created' | 'languages'>): string {
  const sp = new Map((c.speakers || []).map((s) => [s.label, s]));
  const ts = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
  const who = (label: string) => {
    const s = sp.get(label);
    const name = shownName(s);
    if (!s?.role) return name ? `${name} [${label}]` : `Speaker ${label}`;
    return `${s.role[0].toUpperCase()}${s.role.slice(1)}${name ? ` (${name})` : ''} [${label}]`;
  };
  return [
    `Conversation recorded ${String(c.created || '').slice(0, 16).replace('T', ' ')} UTC${c.languages?.length ? `, languages: ${c.languages.join(', ')}` : ''}`,
    ...(c.summary ? ['', 'Summary', c.summary] : []),
    '', 'Transcript (machine transcription; check names and numbers against the audio)',
    ...(c.segments || []).map((s) => `[${ts(s.start)}] ${who(s.speaker)}: ${s.text}`),
  ].join('\n');
}

const stamp = (iso: string) => String(iso || new Date().toISOString()).slice(0, 16).replace(/[T ]/, ' ').replace(':', '');

/** Copy the transcript and the audio onto the matter as sources (origin "listening"). */
async function addSources(user: UserRecord, c: ConversationRecord, matter: MatterRecord) {
  const pb = await adminPb();
  const base = `Conversation ${stamp(c.created)}`;
  const common = { matter: matter.id, folder: 'conversations', kind: 'correspondence', origin: 'listening', trust: 'untrusted', version: '1', version_no: '1', received_at: new Date(String(c.created || Date.now()).replace(' ', 'T')).toISOString(), uploaded_by: user.id };
  const text = new FormData();
  for (const [k, v] of Object.entries({ ...common, title: base, filename: `${base}.txt`, status: 'queued', summary: (c.summary || '').slice(0, 3900) })) text.append(k, v);
  text.append('file', new Blob([transcriptDocument(c)], { type: 'text/plain' }), `${base}.txt`);
  const transcript = await pb.collection('sources').create(text);
  let audioSource = '';
  try {
    const whole = await wholeRecording(c);
    if (whole) {
      const ext = (whole.name.match(/\.[a-z0-9]{1,5}$/i)?.[0] || '.ogg').toLowerCase();
      const form = new FormData();
      // The audio is kept as it is; Nyaya Setu reads the transcript source.
      for (const [k, v] of Object.entries({ ...common, title: `${base} (audio)`, filename: `${base}${ext}`, status: 'indexed', mime: ext === '.ogg' ? 'audio/ogg' : 'audio/mp4', size: String(whole.data.length) })) form.append(k, v);
      form.append('file', new Blob([new Uint8Array(whole.data)]), `${base}${ext}`);
      audioSource = (await pb.collection('sources').create(form)).id;
    }
  } catch (err: any) {
    // The pieces stay on the conversation record either way.
    console.warn('[conversation] audio source not created:', String(err?.message || err).slice(0, 200));
  }
  return { transcript: transcript.id, audio: audioSource };
}

/** What the conversation says that the matter and its client lack: case numbers, court, client phone and language. */
async function enrichMatter(matter: MatterRecord, x: Record<string, any>) {
  const pb = await adminPb();
  const patch: Record<string, unknown> = {};
  const have = new Set(((matter as any).case_numbers || []) as string[]);
  const add = ((x.case_numbers || []) as string[]).map((n) => normaliseCaseNumber(n)).filter((n) => n && !have.has(n));
  if (add.length) patch.case_numbers = [...have, ...add];
  if (!(matter as any).court_code && ['TSHC', 'APHC', 'other'].includes(x.court_code)) patch.court_code = x.court_code;
  if (!(matter as any).cnr && /^[A-Z]{4}\d{12}$/.test(String(x.cnr || ''))) patch.cnr = x.cnr;
  if (Object.keys(patch).length) await pb.collection('matters').update(matter.id, patch);
  if (matter.client) {
    const client = await pb.collection('clients').getOne<any>(matter.client, { fields: 'phone,language' }).catch(() => null);
    const cp: Record<string, unknown> = {};
    if (client && !client.phone && normalisePhone(x.client_phone || '')) cp.phone = normalisePhone(x.client_phone);
    if (client && !client.language && ['te', 'hi', 'en'].includes(x.client_language)) cp.language = x.client_language;
    if (Object.keys(cp).length) await pb.collection('clients').update(matter.client, cp);
  }
}

/** Find the firm's person by id or by name ("Asha Rao"), for fields Nyaya Setu filled with names. */
function personId(people: { id: string; name: string }[], v: string): string | undefined {
  const t = v.trim().toLowerCase();
  return people.find((p) => p.id === v.trim())?.id || people.find((p) => p.name.trim().toLowerCase() === t)?.id;
}
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : String(v ?? '').split(/;\s*/)).map((s) => s.trim()).filter(Boolean);

/**
 * The flat `fields` of {action: 'file', target: 'new'} (intake field names plus
 * court_code, case_numbers, client_phone, client_language) as openMatter input.
 */
export async function newMatterInput(user: UserRecord, fields: Record<string, unknown>) {
  const pb = await adminPb();
  const [people, clients] = await Promise.all([
    pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: user.firm }), fields: 'id,name', batch: 500 }),
    pb.collection('clients').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: user.firm }), fields: 'id,name', batch: 1000 }),
  ]);
  const s = (k: string) => String(fields[k] ?? '').trim();
  const clientName = s('client_name');
  const existing = s('client_id') ? clients.find((c: any) => c.id === s('client_id')) : clients.find((c: any) => c.name.trim().toLowerCase() === clientName.toLowerCase());
  const caseNumbers = list(fields.case_numbers).map((n) => normaliseCaseNumber(n)).filter(Boolean);
  const deal: Record<string, unknown> = {};
  for (const k of ['buyer', 'target', 'seller', 'price', 'structure', 'signing_date']) if (s(k)) deal[k] = s(k);
  if (s('cc_name') || s('cc_firm') || s('cc_email')) deal.counterparty_counsel = { name: s('cc_name'), firm: s('cc_firm'), email: s('cc_email') };
  const aiPolicy: Record<string, unknown> = {};
  for (const k of ['ai_permitted', 'consent_reference', 'vendor_restrictions', 'residency']) if (s(k)) aiPolicy[k] = s(k);
  const partner = s('responsible_partner') ? personId(people, s('responsible_partner')) : undefined;
  const playbook = s('playbook');
  return OpenMatterBody.parse({
    ...(existing ? { client_id: existing.id } : { client_name: clientName }),
    name: s('matter_name') || s('name'),
    // Empty: openMatter gives the firm's next number.
    number: s('matter_number') || s('number'),
    // A court or a case number means litigation, not the form's corporate default.
    ...(s('practice') ? { practice: s('practice') } : s('court_code') || caseNumbers.length || /writ|bail|suit|appeal|petition|criminal|civil/i.test(s('matter_type')) ? { practice: 'Litigation' } : {}),
    matter_type: s('matter_type'),
    jurisdictions: list(fields.jurisdictions),
    ...(['privileged_confidential', 'confidential', 'internal'].includes(s('classification')) ? { classification: s('classification') } : {}),
    team: list(fields.team).map((t) => personId(people, t)).filter((x): x is string => !!x),
    ...(partner ? { responsible_partner: partner } : {}),
    client_ai_policy: aiPolicy,
    objective: s('objective'),
    ...(/^\d{4}-\d{2}-\d{2}/.test(s('target_date')) ? { target_date: s('target_date').slice(0, 10) } : {}),
    deal,
    ...(playbook && ID.test(playbook) ? { playbook } : {}),
    ...(['TSHC', 'APHC', 'other'].includes(s('court_code')) ? { court_code: s('court_code') } : {}),
    ...(caseNumbers.length ? { case_numbers: caseNumbers } : {}),
    ...(s('cnr') ? { cnr: s('cnr') } : {}),
    ...(s('client_phone') ? { client_phone: s('client_phone') } : {}),
    ...(['te', 'hi', 'en'].includes(s('client_language')) ? { client_language: s('client_language') } : {}),
  });
}

/**
 * File to an existing matter (on its team) or a new one; the transcript and
 * audio become matter sources. Once only: two taps (or two devices) never open
 * two matters or file twice, and a conversation recorded in a matter goes there.
 */
export async function fileConversation(user: UserRecord, conv: ConversationRecord, target: { matter: string } | { fields: Record<string, unknown> }) {
  return serial(`file:${conv.id}`, async () => {
    // Re-read inside the lock: the first tap may have filed it meanwhile.
    const c = await loadConversation(user, conv.id);
    if (c.status === 'filed') throw new HttpError(409, 'This conversation is already filed');
    if (c.status === 'recording' || c.status === 'processing') throw new HttpError(409, 'Nyaya Setu has not finished with this conversation yet');
    if (c.status === 'discarded') throw new HttpError(409, 'This conversation was discarded');
    let matter: MatterRecord;
    let opened = false;
    const x = c.extraction || {};
    if ('matter' in target) {
      matter = await teamMatter(user, target.matter);
      if (c.matter && c.matter !== matter.id) throw new HttpError(400, `This conversation was recorded in another ${terms().matter}`);
    } else {
      if (c.matter) throw new HttpError(400, `This conversation was recorded in a ${terms().matter}. Add it to that ${terms().matter}.`);
      // What Nyaya Setu heard fills what the form left out: the phone, the language, the court and case numbers.
      const heardPhone = normalisePhone(String(x.client_phone || ''));
      const fields = {
        ...(heardPhone ? { client_phone: heardPhone } : {}), client_language: x.client_language, court_code: x.court_code, case_numbers: x.case_numbers, cnr: x.cnr,
        ...target.fields,
      };
      const { id } = await openMatter(user, await newMatterInput(user, fields), 'from a conversation');
      matter = await teamMatter(user, id);
      opened = true;
    }
    if (!opened) await enrichMatter(matter, { ...x });
    const src = await addSources(user, c, matter);
    const audio = (c.audio || []).map((a) => (src.audio ? { ...a, source: src.audio } : a));
    const known = await knownOnMatter(matter.id, 'fields' in target ? target.fields : {});
    const gaps = reconcileGaps(c.gaps || [], known);
    const pb = await adminPb();
    await pb.collection('conversations').update(c.id, { matter: matter.id, status: 'filed', source: src.transcript, audio, gaps });
    await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'conversation.filed', summary: `${user.name} filed a recorded conversation to ${matter.name}${opened ? ` (new ${terms().matter})` : ''}`, resourceType: 'conversation', resourceId: c.id, detail: { transcript: src.transcript, audio: src.audio, match: c.match?.matter || '', score: c.match?.score || 0 } });
    return { matter: matter.id };
  });
}

/** Statuses Discard is allowed from (and Restore goes back to). */
export const DISCARDABLE = ['recording', 'ready', 'failed'] as const;

/**
 * Discard: to Recently discarded, restorable for 24 hours (RESTORE_WINDOW_MS).
 * Nothing is deleted (pilot). Not while Nyaya Setu is working on it, not once filed.
 * Discarding twice keeps the first time.
 */
export async function discardConversation(user: UserRecord, conv: ConversationRecord) {
  return serial(conv.id, async () => {
    const c = await loadConversation(user, conv.id);
    if (c.status === 'discarded') return { ok: true as const, restore_until: restoreState(c).until };
    if (c.status === 'filed') throw new HttpError(409, 'This conversation is already filed');
    if (c.status === 'processing') throw new HttpError(409, 'Nyaya Setu is working on this conversation. Discard it when it has finished.');
    if (!(DISCARDABLE as readonly string[]).includes(c.status)) throw new HttpError(409, 'This conversation cannot be discarded');
    const now = new Date().toISOString();
    const pb = await adminPb();
    await pb.collection('conversations').update(c.id, { status: 'discarded', discarded_at: now, discarded_by: user.id, prev_status: c.status });
    await audit({ firm: user.firm, matter: c.matter || undefined, actor: user, type: 'conversation.discarded', summary: `${user.name} discarded a recorded conversation (kept; restorable for 24 hours)`, resourceType: 'conversation', resourceId: c.id, detail: { prev_status: c.status } });
    return { ok: true as const, restore_until: restoreState({ status: 'discarded', discarded_at: now }).until };
  });
}

/**
 * Restore within 24 hours of Discard, to the status it had (a recording comes
 * back as recording, so the lawyer can Send it). After that: 410.
 */
export async function restoreConversation(user: UserRecord, conv: ConversationRecord, now = Date.now()) {
  return serial(conv.id, async () => {
    const c = await loadConversation(user, conv.id);
    if (c.status !== 'discarded') throw new HttpError(409, 'This conversation is not in Recently discarded');
    if (!restoreState(c, now).restorable) throw new HttpError(410, RESTORE_EXPIRED_TEXT);
    // Discarded before prev_status existed: ready when Nyaya Setu had read it, else Try again (failed).
    const status = (DISCARDABLE as readonly string[]).includes(c.prev_status || '') ? c.prev_status as ConversationRecord['status'] : (c.speakers || []).length ? 'ready' : 'failed';
    const pb = await adminPb();
    await pb.collection('conversations').update(c.id, { status, discarded_at: '', discarded_by: '', prev_status: '' });
    await audit({ firm: user.firm, matter: c.matter || undefined, actor: user, type: 'conversation.restored', summary: `${user.name} restored a discarded conversation`, resourceType: 'conversation', resourceId: c.id, detail: { status } });
    return { ok: true as const, status };
  });
}
