// Conversations (India pilot, listening mode and conversational intake).
//
// A lawyer taps Listen and talks with a client; the app transcribes each
// piece with speakers (lib/os/transcribe.ts) and, on Stop, queues the
// conversation_process job. Here Nyaya Setu:
//   1. labels each speaker Advocate, Client or Other with a confidence, from
//      what they say (who asks the legal questions, who tells their story, who
//      says "sir" or "my case"), in Telugu, Hindi, English or a mix;
//   2. extracts the matter: the intake fields (runIntake) plus the court, case
//      type, case numbers (normalised TYPE/NUM/YEAR) and the client's phone;
//   3. matches the lawyer's open matters (score 0..1 with reasons; shown when
//      >= 0.80 and clearly ahead of the next one);
//   4. lists what is still missing as questions, phrased for the advocate and
//      for the client in the client's language (te, hi, en).
// Nothing is filed here: the lawyer adds it to a matter or opens a new one.
import { z } from 'zod';
import { llm, UNTRUSTED_CONTENT_RULE } from './llm.js';
import { config } from './config.js';
import { db } from './pb.js';
import { audit } from './audit.js';
import { assertBudget } from './budget.js';
import { decide } from './policy.js';
import { runIntake, type IntakeInput } from './intake.js';
import { firmRecord } from './workflow/flags.js';
import { normaliseCaseNumber as causelistCaseNumber } from './causelist/normalise.js';
import { phoneForCountry } from './phone-numbers.js';
import { COUNTRY } from './country.js';

export type Role = 'advocate' | 'client' | 'other';
export interface Segment { i: number; speaker: string; role: Role | ''; start: number; end: number; text: string; lang: string }
/**
 * `name_confidence`: how sure Nyaya Setu is of the name; it is shown from
 * NAME_SHOWN_CONFIDENCE. `edited`: the lawyer set the role or name (the app's
 * relabel); Nyaya Setu keeps both as set and only fills a missing role.
 */
export interface Speaker { label: string; role: Role; name?: string; name_confidence?: number; confidence: number; edited?: boolean }

/** Same rule as lib/os/conversation-stuck.ts: a name Nyaya Setu found is shown from 0.8, one the lawyer typed always. */
export const NAME_SHOWN_CONFIDENCE = 0.8;
export const shownName = (s: { name?: string; name_confidence?: number; edited?: boolean } | undefined): string =>
  s?.name?.trim() && (s.edited || Number(s.name_confidence) >= NAME_SHOWN_CONFIDENCE) ? s.name.trim() : '';
export interface Match { matter: string; score: number; reasons: string[]; name?: string; number?: string }
export interface Gap { id: string; field: string; question: string; question_client: string; why: string; answered: boolean; answer: string; quote: string; source: string }
type Lang = 'te' | 'hi' | 'en';

const clamp01 = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const r2 = (n: number) => Math.round(n * 100) / 100;
/** House style: no long dashes in anything Nyaya Setu writes ("--" included). */
const noDash = (s: string) => String(s || '').replace(/\s*(?:\u2014|--)\s*/g, ', ').replace(/\u2013/g, '-').trim();

/**
 * Text a lawyer reads, without the intake's internals: the source labels
 * ("(S1)", "in S1") and remarks about the material itself ("The only source
 * provided is a transcript").
 */
export function cleanLisaText(raw: string): string {
  return noDash(String(raw || '')
    .replace(/\s*\((?:source\s*)?S\d+(?:\s*,\s*S\d+)*\)/gi, '')
    .replace(/\b(?:in|from|per|see)\s+S\d+\b/gi, '')
    .replace(/\bS\d+\b/g, 'the conversation')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:])/g, '$1'));
}

/** A fact or sentence about the material rather than the case: left out. */
const ABOUT_THE_SOURCE = /\b(?:only|single|one)\s+source\b|\bsources?\s+(?:provided|given|supplied)\b|\b(?:the|this)\s+(?:transcript|material)\s+(?:provided|given|is (?:a|an|the) (?:machine|automatic))\b/i;
export const cleanFacts = (facts: unknown): string[] => (Array.isArray(facts) ? facts : []).map((f) => cleanLisaText(String(f))).filter((f) => f && !ABOUT_THE_SOURCE.test(f));

const qnorm = (t: string) => String(t || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clipWords = (t: string, n = 30) => { const w = String(t).trim().split(/\s+/); return w.length > n ? `${w.slice(0, n).join(' ')} ...` : w.join(' '); };

/**
 * The words a value came from, verbatim from the transcript: the turn that
 * contains it, or the one that holds most of its words. Empty when nothing
 * said supports it (an inferred value has no quote).
 */
export function quoteFor(value: string, segments: { text: string }[]): string {
  const v = qnorm(value);
  if (v.length < 3) return '';
  for (const s of segments) if (qnorm(s.text).includes(v)) return clipWords(s.text);
  const tokens = [...new Set(v.split(' ').filter((t) => t.length >= 3 && !/^\d+$/.test(t)))];
  if (tokens.length < 2) return '';
  let best = { n: 0, text: '' };
  for (const s of segments) {
    const have = new Set(qnorm(s.text).split(' '));
    const n = tokens.filter((t) => have.has(t)).length;
    if (n > best.n) best = { n, text: s.text };
  }
  return best.n / tokens.length >= 0.6 ? clipWords(best.text) : '';
}

/** Romanised Hindi or Telugu (Latin letters), from common words; '' when it reads as English. */
const ROMAN_HI = /\b(hai|hain|nahi|nahin|mera|meri|mere|mujhe|aap|aapka|kya|kyun|kaise|kab|tha|thi|diya|kiya|karo|kijiye|bataiye|sahab|ji|bhai|zameen|jameen|abhi|lekin|aur|wala|wali|gaya|gayi)\b/gi;
const ROMAN_TE = /\b(undi|ledu|ledhu|naa|naaku|maa|meeru|mee|cheppandi|vachindi|vachaaru|chesaru|chesindi|garu|enti|emi|ela|ekkada|eppudu|kaadu|avunu|andi|amma|nanna|abbayi|bhoomi|illu|kosam|tho|lo)\b/gi;
export function romanisedLanguage(text: string): 'hi' | 'te' | '' {
  const words = String(text || '').split(/\s+/).filter((w) => /[a-z]/i.test(w)).length;
  if (words < 3) return '';
  const hi = (text.match(ROMAN_HI) || []).length;
  const te = (text.match(ROMAN_TE) || []).length;
  const top = Math.max(hi, te);
  if (top < 2 || top / words < 0.15) return '';
  return te >= hi ? 'te' : 'hi';
}

/** A turn's language: its script first, then romanised Hindi or Telugu, else what the transcriber said. */
export function segmentLanguage(s: { text: string; lang?: string }): string {
  const t = String(s.text || '');
  const te = (t.match(/[\u0C00-\u0C7F]/g) || []).length;
  const hi = (t.match(/[\u0900-\u097F]/g) || []).length;
  if (te || hi) return te >= hi ? 'te' : 'hi';
  if (!s.lang || s.lang === 'en' || s.lang === 'mixed') return romanisedLanguage(t) || s.lang || 'en';
  return s.lang;
}

// ── 1. Who is who ──────────────────────────────────────────────────────────

// What an advocate says in a first meeting: questions about dates and papers,
// what will be filed, legal words. English, Telugu, Hindi (script and romanised).
const ADVOCATE_CUES: RegExp[] = [
  /\b(when did (you|they|it|he|she)|did you (get|receive|file|sign|go|pay)|do you have|have you (got|received|filed|kept|brought)|bring (the|me|all|your|it)|tell me|show me|copy of|what did the (notice|order|letter) say|how much (did|was))\b/gi,
  /\b((case|fir|crime|order|notice|survey) (no|number)|we (will|can|should|must) file|i will (file|draft|prepare|argue|appear)|limitation|vakalat|affidavit|petition|writ|bail|anticipatory|section \d+|next hearing|the court (will|may|can)|documents)\b/gi,
  /ఎప్పుడు|తీసుకురండి|తెచ్చారా|ఉందా|కాపీ|పిటిషన్|బెయిల్|వకాలత్|అఫిడవిట్|కేసు నంబర్|చెప్పండి|ఫైల్ చేద్దాం|ఫైల్ చేస్తాను|రిట్/g,
  /\b(eppudu|teesukurandi|tisukurandi|tecchara|unda|cheppandi|file chestha(nu)?|file cheddam)\b/gi,
  /कब|लाइए|लेकर आइए|क्या आपके पास|याचिका|जमानत|वकालतनामा|हलफनामा|केस नंबर|बताइए|दिखाइए|फाइल करेंगे/g,
  /\b(kab|laiye|lekar aaiye|kya aapke paas|bataiye|dikhaiye|file karenge)\b/gi,
];
// What a client says: addressing the advocate, telling their own story, asking for help.
const CLIENT_CUES: RegExp[] = [
  /\b(sir|madam|ma'am|my (case|land|house|husband|wife|son|daughter|father|mother|brother|property|shop|job|salary|plot)|they (took|beat|threatened|filed|cheated|arrested)|please help|help me|i (got|received) (a|the|this) (notice|summons|order)|police (came|took|arrested)|what should i do|will i (get|win|go)|how long will)\b/gi,
  /సార్|సర్|మేడం|నా కేసు|నా భూమి|నా ఇల్లు|మా ఇల్లు|నా భర్త|నా భార్య|మా అబ్బాయి|మా నాన్న|నాకు నోటీసు|పోలీసులు|సహాయం చేయండి|ఏం చేయాలి/g,
  /\b(naa case|naa bhoomi|naa land|maa (illu|nanna|abbayi|land)|naaku notice|em cheyali|sahayam cheyandi)\b/gi,
  /सर|साहब|मैडम|मेरा केस|मेरी ज़मीन|मेरी जमीन|मेरा घर|मेरे पति|मेरी पत्नी|मेरा बेटा|मुझे नोटिस|पुलिस|मदद कीजिए|क्या करूँ|क्या करना चाहिए/g,
  /\b(sahab|mera case|meri (zameen|jameen)|mujhe notice|madad (kijiye|karo)|kya karun)\b/gi,
];
// Used by both sides ("Ravi garu", "Sharma ji"): half weight for the client.
const SOFT_CLIENT_CUES: RegExp[] = [/గారు/g, /\b(garu|ji)\b/gi, /जी/g];

const count = (text: string, res: RegExp[]) => res.reduce((n, re) => n + (text.match(re) || []).length, 0);

export interface CueScore { label: string; advocate: number; client: number; turns: number; words: number }

/** How much each speaker sounds like the advocate or the client, from the words alone. */
export function roleCues(segments: Pick<Segment, 'speaker' | 'text'>[]): CueScore[] {
  const by = new Map<string, CueScore>();
  for (const s of segments) {
    const c = by.get(s.speaker) || { label: s.speaker, advocate: 0, client: 0, turns: 0, words: 0 };
    c.advocate += count(s.text, ADVOCATE_CUES) + (s.text.match(/\?/g) || []).length * 0.5;
    c.client += count(s.text, CLIENT_CUES) + count(s.text, SOFT_CLIENT_CUES) * 0.5;
    c.turns += 1;
    c.words += s.text.split(/\s+/).filter(Boolean).length;
    by.set(s.speaker, c);
  }
  return [...by.values()];
}

const confidenceFor = (margin: number) => r2(0.5 + 0.45 * Math.tanh(Math.max(0, margin) / 3));

/**
 * Roles from cues alone (the fallback when the model is unavailable, and a
 * check on its answer): the most advocate-like speaker is the advocate, the
 * most client-like of the rest is the client, anyone else is Other.
 */
export function labelByCues(segments: Pick<Segment, 'speaker' | 'text'>[]): Speaker[] {
  const cues = roleCues(segments);
  if (!cues.length) return [];
  if (cues.length === 1) {
    const c = cues[0];
    // One voice: usually the advocate dictating, unless it plainly is a client.
    return [{ label: c.label, role: c.client > c.advocate ? 'client' : 'advocate', confidence: c.advocate === c.client ? 0.4 : confidenceFor(Math.abs(c.advocate - c.client)) }];
  }
  const lean = (c: CueScore) => c.advocate - c.client;
  const byAdv = [...cues].sort((a, b) => lean(b) - lean(a) || a.label.localeCompare(b.label));
  const adv = byAdv[0];
  const rest = cues.filter((c) => c !== adv);
  const cli = [...rest].sort((a, b) => (b.client - b.advocate) - (a.client - a.advocate) || b.words - a.words)[0];
  const noCues = cues.every((c) => !c.advocate && !c.client);
  return cues.map((c) => {
    if (c === adv) return { label: c.label, role: 'advocate' as Role, confidence: noCues ? 0.35 : confidenceFor(lean(c) - Math.max(...rest.map(lean))) };
    if (c === cli) return { label: c.label, role: 'client' as Role, confidence: noCues ? 0.35 : confidenceFor((c.client - c.advocate) + (lean(adv) > 0 ? 1 : 0)) };
    return { label: c.label, role: 'other' as Role, confidence: 0.5 };
  }).sort((a, b) => a.label.localeCompare(b.label));
}

const RolesSchema = z.object({
  speakers: z.array(z.object({
    label: z.string().describe('The speaker letter from the transcript, e.g. A'),
    role: z.enum(['advocate', 'client', 'other']),
    name: z.string().describe('Their name if it is said in the conversation (they say it, or someone calls them by it), in Latin letters, else empty'),
    name_confidence: z.number().describe('0 to 1: how sure you are that this is their name (0.9 or more only when it is plainly said to or by them; 0 when there is no name)'),
    confidence: z.number().describe('0 to 1: how sure you are of the role'),
  })).max(12),
  client_language: z.enum(['te', 'hi', 'en']).describe("The language the client is most comfortable in: te (Telugu), hi (Hindi) or en (English)"),
  summary: z.string().describe('The conversation in three to six plain sentences: who came, what happened to them, what they want, what the advocate advised or asked for. Empty if nothing useful was said.'),
});

/** "[01:05] A (Advocate): text" lines, for the models and the transcript source. */
export function transcriptText(segments: Segment[], speakers: Speaker[] = []): string {
  const role = new Map(speakers.map((s) => [s.label, s]));
  const ts = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
  return segments.map((s) => {
    const sp = role.get(s.speaker);
    const name = shownName(sp);
    const who = sp?.role ? `${s.speaker} (${sp.role[0].toUpperCase()}${sp.role.slice(1)}${name ? `, ${name}` : ''})` : name ? `${s.speaker} (${name})` : s.speaker;
    return `[${ts(s.start)}] ${who}: ${s.text}`;
  }).join('\n');
}

/** The client's language from what they said (Telugu or Devanagari script), else English. */
export function clientLanguage(segments: Segment[], speakers: Speaker[]): Lang {
  const clients = new Set(speakers.filter((s) => s.role === 'client').map((s) => s.label));
  const mine = segments.filter((s) => clients.has(s.speaker));
  const pool = mine.length ? mine : segments;
  const te = pool.reduce((n, s) => n + (s.text.match(/[ఀ-౿]/g) || []).length + (s.lang === 'te' ? 5 : 0), 0);
  const hi = pool.reduce((n, s) => n + (s.text.match(/[ऀ-ॿ]/g) || []).length + (s.lang === 'hi' ? 5 : 0), 0);
  if (!te && !hi) {
    // Romanised Telugu or Hindi still says which one.
    const text = pool.map((s) => s.text).join(' ');
    if (/\b(naa|naaku|maa|cheppandi|vachindi|undi|ledu|garu|em|enti)\b/i.test(text)) return 'te';
    if (/\b(mera|meri|mujhe|hai|nahi|kya|aap|sahab)\b/i.test(text)) return 'hi';
    return 'en';
  }
  return te >= hi ? 'te' : 'hi';
}

/**
 * Speaker roles: the model reads the whole conversation; the cues check it.
 * Where the model and strong cues disagree, the role stays the model's but
 * its confidence drops so the lawyer is asked to check it.
 */
export async function labelSpeakers(segments: Segment[], ctx: { purpose?: string; edited?: EditedSpeaker[] } = {}) {
  const cues = labelByCues(segments);
  const cueBy = new Map(cues.map((c) => [c.label, c]));
  const hints = roleCues(segments).map((c) => `${c.label}: ${c.turns} turns, advocate cues ${c.advocate}, client cues ${c.client}`).join('; ');
  // What the lawyer already set is certain: it helps with the other voices.
  const set = (ctx.edited || []).map((s) => [s.role ? `${s.label} is the ${s.role}` : '', s.name?.trim() ? `${s.label} is ${s.name.trim()}` : ''].filter(Boolean).join(', ')).filter(Boolean);
  let modelOut: z.infer<typeof RolesSchema> | null = null;
  let meter: any = null;
  try {
    const r = await llm({
      purpose: ctx.purpose || 'conversation.roles', model: config.models.fast, effort: 'low', schema: RolesSchema,
      system: `You are Nyaya Setu, listening to a meeting in an Indian advocate's chamber. The transcript is machine-made with speaker letters (A, B, C); people speak Telugu, Hindi, English or a mix. Decide each speaker's role from what they say:
- advocate: asks the legal questions (dates, notices, orders, documents, case numbers), explains the law or what will be filed, gives directions.
- client: tells their own story ("my land", "my case", "naa case", "mera case"), addresses the advocate as sir, madam, garu or sahab, asks for help or what will happen.
- other: anyone else, e.g. a relative, a clerk or a junior who only listens.
There may be two advocates (a senior and a junior) or no client in the room. Give a confidence from 0 to 1. Give a name only if it is said (someone calls them by it, or they say it, e.g. "my name is", "Supriya garu"), written in Latin letters, with how sure you are that it is that person's name; never guess a name from the topic or from another person. ${UNTRUSTED_CONTENT_RULE}`,
      prompt: `CUE COUNTS (a rough automatic hint, may be wrong): ${hints}\n\n${set.length ? `SET BY THE ADVOCATE (certain): ${set.join('; ')}\n\n` : ''}TRANSCRIPT\n<transcript>\n${transcriptText(segments).slice(0, 120_000)}\n</transcript>`,
    });
    modelOut = r.data;
    meter = r;
  } catch (err: any) {
    if (/budget|blocked|not permit/i.test(String(err?.message || ''))) throw err;
    console.warn('[conversation] role labelling fell back to cues:', String(err?.message || err).slice(0, 160));
  }
  const labels = [...new Set(segments.map((s) => s.speaker))];
  const speakers: Speaker[] = labels.map((label) => {
    const cue = cueBy.get(label)!;
    const m = modelOut?.speakers.find((s) => s.label.trim().toUpperCase() === label);
    if (!m) return cue;
    let confidence = r2(clamp01(m.confidence));
    if (cue && cue.role !== m.role && cue.confidence >= 0.75) confidence = Math.min(confidence, 0.55);
    const name = noDash(String(m.name || '')).replace(/\s+/g, ' ').trim().slice(0, 80);
    return { label, role: m.role, ...(name ? { name, name_confidence: r2(clamp01(Number(m.name_confidence))) } : {}), confidence };
  });
  return {
    speakers,
    client_language: (modelOut?.client_language || clientLanguage(segments, speakers)) as Lang,
    summary: noDash(modelOut?.summary || ''),
    meter,
  };
}

/** A speaker as the record holds it: the lawyer may have renamed a voice before Nyaya Setu gave it a role. */
export type EditedSpeaker = { label: string; role?: Role; name?: string; name_confidence?: number; confidence?: number; edited?: boolean };

/**
 * The speakers to keep: Nyaya Setu's, except that a speaker the lawyer edited keeps
 * its role and name exactly as set (Nyaya Setu only fills a role that was never
 * set), and an edited speaker Nyaya Setu no longer hears is kept too. Then the
 * advocate gets the name of the lawyer who started the recording, when exactly
 * one speaker is the advocate, Nyaya Setu is sure of it (0.8 or more) and no other
 * name was said for them.
 */
export function settleSpeakers(lisa: Speaker[], existing: EditedSpeaker[] | null | undefined, starterName = ''): Speaker[] {
  const edited = new Map((existing || []).filter((s) => s?.edited && s.label).map((s) => [String(s.label).toUpperCase(), s]));
  const out: Speaker[] = lisa.map((s) => {
    const e = edited.get(s.label);
    if (!e) return { ...s };
    edited.delete(s.label);
    const { name: _n, name_confidence: _c, ...rest } = s;
    return {
      ...rest,
      ...(e.role ? { role: e.role, confidence: Number.isFinite(Number(e.confidence)) ? Number(e.confidence) : 1 } : {}),
      ...(e.name?.trim() ? { name: e.name.trim(), name_confidence: Number.isFinite(Number(e.name_confidence)) ? Number(e.name_confidence) : 1 } : {}),
      edited: true,
    };
  });
  for (const e of edited.values()) if (e.role) out.push({ label: e.label, role: e.role, confidence: Number(e.confidence) || 1, ...(e.name?.trim() ? { name: e.name.trim(), name_confidence: Number(e.name_confidence) || 1 } : {}), edited: true });
  out.sort((a, b) => a.label.localeCompare(b.label));
  const me = String(starterName || '').trim();
  const advocates = out.filter((s) => s.role === 'advocate');
  const adv = advocates[0];
  if (me && advocates.length === 1 && !adv.edited && adv.confidence >= NAME_SHOWN_CONFIDENCE) {
    // A different name said for the advocate wins (a junior, or a senior the lawyer brought).
    const other = adv.name?.trim() && nameSimilarity(adv.name, me) < 0.6;
    if (!other) {
      adv.name = me;
      adv.name_confidence = adv.confidence;
    }
  }
  return out;
}

// ── 2. What the matter is ──────────────────────────────────────────────────

/**
 * A case number as TYPE/NUM/YEAR: "W.P.No.1234 of 2026" and "WP 1234/26" ->
 * "WP/1234/2026", "Crl.P. No. 567 of 2025" -> "CRLP/567/2025". Empty when the
 * text has no case type, number and year. The engine's one rule, the cause
 * lists' own (causelist/normalise.ts), so what Nyaya Setu hears matches a listing.
 */
export const normaliseCaseNumber = (raw: string): string => causelistCaseNumber(raw) || '';

/** The client's phone as this site keeps it (India +91, US +1), else empty. */
export const normalisePhone = (raw: string, country = COUNTRY.code): string => phoneForCountry(raw, country);

const ExtrasSchema = z.object({
  court: z.string().describe('The court or forum as said, e.g. "Telangana High Court", "City Civil Court, Hyderabad". Empty if not said.'),
  court_code: z.enum(['TSHC', 'APHC', 'other', '']).describe('TSHC for the High Court for the State of Telangana, APHC for the High Court of Andhra Pradesh, other for any other court, empty if no court is said'),
  case_type: z.string().describe('The kind of case in plain words, e.g. "Writ petition", "Bail application", "Civil suit", "Criminal appeal", "Divorce petition". Empty if unclear.'),
  case_numbers: z.array(z.string()).max(10).describe('Every case number said, as said, e.g. "W.P. No. 1234 of 2026"'),
  cnr: z.string().describe('The 16 character eCourts CNR if said, else empty'),
  client_phone: z.string().describe("The client's phone number if said, as digits, else empty"),
  counterparty: z.string().describe('The main opposite party, e.g. "State of Telangana", "Revenue Department", "Ramesh Reddy". Empty if not said.'),
});
export type Extras = { court: string; court_code: 'TSHC' | 'APHC' | 'other' | ''; case_type: string; case_numbers: string[]; cnr: string; client_phone: string; counterparty: string };

/** Court, case type, case numbers, CNR, the client's phone and the other side, normalised. */
export async function extractExtras(text: string, purpose = 'conversation.extras') {
  const r = await llm({
    purpose, model: config.models.fast, effort: 'low', schema: ExtrasSchema,
    system: `You are Nyaya Setu, reading what was said about a new or existing case in an Indian advocate's office (a transcript or the advocate's own account; Telugu, Hindi, English or mixed, and machine transcripts can mishear numbers). Extract only what is said: the court, the kind of case, case numbers, the CNR, the client's phone number and the main opposite party. Never invent a number. ${UNTRUSTED_CONTENT_RULE}`,
    prompt: `<material>\n${text.slice(0, 120_000)}\n</material>`,
  });
  return { extras: cleanExtras(r.data), meter: r };
}

export function cleanExtras(d: z.infer<typeof ExtrasSchema>): Extras {
  const cnr = String(d.cnr || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return {
    court: noDash(d.court).slice(0, 200),
    court_code: d.court_code,
    case_type: noDash(d.case_type).slice(0, 120),
    case_numbers: [...new Set((d.case_numbers || []).map(normaliseCaseNumber).filter(Boolean))],
    cnr: /^[A-Z]{4}\d{12}$/.test(cnr) ? cnr : '',
    client_phone: normalisePhone(d.client_phone),
    counterparty: noDash(d.counterparty).slice(0, 200),
  };
}

// ── 3. Which matter it belongs to ──────────────────────────────────────────

export const MATCH_THRESHOLD = 0.8;
/** The best match must lead the next one by this much, or the lawyer chooses. */
export const MATCH_LEAD = 0.1;

export interface Candidate {
  id: string; name: string; number: string; client_name: string; matter_type: string; practice: string; objective: string;
  court_code: string; case_numbers: string[]; cnr: string; parties: string[];
}
export interface MatchInput {
  client_name?: string; matter_name?: string; parties?: { name: string; role?: string }[]; counterparty?: string;
  case_numbers?: string[]; cnr?: string; court_code?: string; case_type?: string; summary?: string;
}

const HONORIFICS = /\b(mr|mrs|ms|miss|dr|sri|shri|smt|kumari|km|garu|ji|sahab|m\/s|messrs|the|pvt|private|ltd|limited|llp|inc|co|and|of|&)\b/g;
/** "Sri K. Ravi Kumar garu" -> ["k", "ravi", "kumar"]. */
export function nameTokens(name: string): string[] {
  return String(name || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[.,'"()]/g, ' ').replace(HONORIFICS, ' ')
    .split(/[^a-z0-9ऀ-ॿఀ-౿]+/).filter(Boolean);
}

/**
 * How alike two names are, 0..1. Initials match a full word ("K. Ravi Kumar" =
 * "Kiran Ravi Kumar"); a single shared word is a weak match (0.6).
 */
export function nameSimilarity(a: string, b: string): number {
  const x = nameTokens(a), y = nameTokens(b);
  if (!x.length || !y.length) return 0;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  const used = new Set<number>();
  let full = 0, initials = 0;
  for (const t of short) {
    let j = long.findIndex((w, k) => !used.has(k) && w === t);
    if (j >= 0) { used.add(j); full++; continue; }
    j = long.findIndex((w, k) => !used.has(k) && (t.length === 1 ? w.startsWith(t) : w.length === 1 && t.startsWith(w)));
    if (j >= 0) { used.add(j); initials++; }
  }
  if (!full) return 0;
  if (full + initials === short.length) return short.length === 1 || full === 1 && initials === 0 ? (long.length === 1 ? 1 : 0.6) : 1;
  return r2((full + initials * 0.5) / long.length);
}

// Opposite parties that half the writs in a High Court share: weak evidence on their own.
const GENERIC_PARTY = /\b(state|union of india|government|govt|revenue|department|police|municipal|corporation|commissioner|collector|tahsildar|mro|bank|ghmc|authority|board)\b/i;

const words = (s: string) => new Set(String(s || '').toLowerCase().split(/[^a-z0-9ऀ-ॿఀ-౿]+/).filter((w) => w.length > 3));
function overlap(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / Math.min(x.size, y.size);
}

/** The two sides of "Reddy v. State of Telangana" (and "vs", "versus"). */
export function sidesOf(name: string): string[] {
  return String(name || '').split(/\s+(?:v\.?|vs\.?|versus)\s+/i).map((s) => s.trim()).filter(Boolean);
}

/**
 * How likely the conversation is about this matter, 0..1, with the reasons.
 * Independent pieces of evidence combine as 1 - product(1 - w*s): a case
 * number or CNR alone is enough; the client alone is not (clients have many
 * matters), the client and the other side together are.
 */
export function scoreMatter(x: MatchInput, c: Candidate): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  const ev: number[] = [];
  const nums = new Set((x.case_numbers || []).map((n) => normaliseCaseNumber(n) || n).filter(Boolean));
  const theirs = (c.case_numbers || []).map((n) => normaliseCaseNumber(n) || n);
  const sameNumber = theirs.find((n) => nums.has(n));
  if (sameNumber) { ev.push(0.95); reasons.push(`Same case number ${sameNumber}`); }
  if (x.cnr && c.cnr && x.cnr.toUpperCase() === c.cnr.toUpperCase()) { ev.push(0.97); reasons.push(`Same CNR ${c.cnr}`); }

  const clientSim = x.client_name && c.client_name ? nameSimilarity(x.client_name, c.client_name) : 0;
  if (clientSim >= 0.6) { ev.push(0.6 * clientSim); reasons.push(`Client ${c.client_name}${clientSim < 1 ? ' (similar name)' : ''}`); }

  // The other side: the stated counterparty and adverse parties against the matter's other names.
  const ours = new Set(nameTokens(x.client_name || ''));
  const theirSide = [...c.parties, ...sidesOf(c.name)].filter((p) => !(ours.size && nameSimilarity(p, x.client_name || '') >= 0.6) && nameSimilarity(p, c.client_name) < 0.6);
  const others = [x.counterparty, ...(x.parties || []).filter((p) => p.role && !['client', 'counsel', 'witness'].includes(p.role)).map((p) => p.name)].filter((p): p is string => !!p && !!p.trim());
  let best = { sim: 0, name: '' };
  for (const o of others) for (const p of theirSide) {
    const sim = Math.max(nameSimilarity(o, p), overlap(o, p) >= 0.6 ? 0.8 : 0);
    if (sim > best.sim) best = { sim, name: p };
  }
  if (best.sim >= 0.6) {
    const generic = GENERIC_PARTY.test(best.name);
    ev.push((generic ? 0.3 : 0.6) * best.sim);
    const shown = best.name.replace(/\s*\([^)]*\)/g, '').trim() || best.name;
    reasons.push(generic ? `Same other side, ${shown} (common in many cases, so weak on its own)` : `Same other side, ${shown}`);
  }

  if (x.court_code && c.court_code && x.court_code === c.court_code && x.court_code !== 'other') { ev.push(0.15); reasons.push(`Same court (${c.court_code})`); }
  const subject = Math.max(overlap(`${x.matter_name || ''} ${x.case_type || ''} ${x.summary || ''}`, `${c.name} ${c.matter_type} ${c.objective}`), 0);
  if (subject >= 0.3) { ev.push(0.3 * Math.min(1, subject)); reasons.push('Similar subject'); }
  if (x.case_type && c.matter_type && overlap(x.case_type, c.matter_type) >= 0.5) { ev.push(0.15); reasons.push(`Same kind of case (${c.matter_type})`); }

  let score = 1 - ev.reduce((p, w) => p * (1 - clamp01(w)), 1);
  // Both sides have case numbers in the same court and none match: probably a different case (an appeal, a second petition).
  if (!sameNumber && nums.size && theirs.length && (!x.court_code || !c.court_code || x.court_code === c.court_code)) {
    score *= 0.6;
    reasons.push(`Different case number (${theirs.slice(0, 2).join(', ')})`);
  }
  return { score: r2(clamp01(score)), reasons };
}

/**
 * The matter this is about: the best scoring one if it reaches the threshold
 * and leads the next by MATCH_LEAD; otherwise null and the lawyer chooses
 * from `candidates` (best first, those worth showing).
 */
export function bestMatch(x: MatchInput, cands: Candidate[]): { match: Match | null; candidates: Match[] } {
  const scored = cands.map((c) => ({ c, ...scoreMatter(x, c) })).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  const shown = scored.filter((s) => s.score >= 0.5).slice(0, 3).map((s) => ({ matter: s.c.id, score: s.score, reasons: s.reasons, name: s.c.name, number: s.c.number }));
  const [top, next] = scored;
  if (!top || top.score < MATCH_THRESHOLD) return { match: null, candidates: shown };
  if (next && next.score >= MATCH_THRESHOLD && top.score - next.score < MATCH_LEAD) {
    return { match: null, candidates: shown.map((m, i) => (i < 2 ? { ...m, reasons: [...m.reasons, 'Another matter fits about as well: check which one'] } : m)) };
  }
  return { match: { matter: top.c.id, score: top.score, reasons: top.reasons, name: top.c.name, number: top.c.number }, candidates: shown };
}

/** The open matters this lawyer may file to (on the team, not walled, not closed, archived or deleted). */
export async function candidateMatters(firm: string, user: string): Promise<Candidate[]> {
  const pb = await db();
  const rows = await pb.collection('matters').getFullList<any>({
    filter: pb.filter('firm = {:f} && team.id ?= {:u} && status != "closed" && status != "archived" && status != "deleted"', { f: firm, u: user }),
    fields: 'id,name,number,client,matter_type,practice,objective,court_code,case_numbers,cnr,deal,team,walled_users,status', batch: 500,
  });
  const mine = rows.filter((m) => (m.team || []).includes(user) && !(m.walled_users || []).includes(user) && !['closed', 'archived', 'deleted'].includes(m.status));
  const clientIds = [...new Set(mine.map((m) => m.client).filter(Boolean))];
  const clients = new Map<string, string>();
  for (let i = 0; i < clientIds.length; i += 50) {
    const slice = clientIds.slice(i, i + 50);
    const params: Record<string, unknown> = {};
    slice.forEach((id, n) => { params[`c${n}`] = id; });
    for (const c of await pb.collection('clients').getFullList<any>({ filter: pb.filter(slice.map((_, n) => `id = {:c${n}}`).join(' || '), params), fields: 'id,name' })) clients.set(c.id, c.name);
  }
  return mine.map((m) => ({
    id: m.id, name: m.name || '', number: m.number || '', client_name: clients.get(m.client) || '', matter_type: m.matter_type || '', practice: m.practice || '',
    objective: m.objective || '', court_code: m.court_code || '', case_numbers: Array.isArray(m.case_numbers) ? m.case_numbers : [], cnr: m.cnr || '',
    parties: [m.deal?.buyer, m.deal?.seller, m.deal?.target, m.deal?.counterparty_counsel?.firm].filter((p: unknown): p is string => typeof p === 'string' && !!p.trim()),
  }));
}

// ── 4. What is still missing ───────────────────────────────────────────────

type Template = { question: string; why: string; client: Record<Lang, string> };
/** The facts every new litigation matter needs, phrased for the advocate and the client. */
export const GAP_TEMPLATES: Record<string, Template> = {
  client_name: { question: "What is the client's full name?", why: 'Needed for the vakalat, the conflict check and the cause list.', client: { en: 'What is your full name, as on your Aadhaar card?', te: 'మీ పూర్తి పేరు ఏమిటి? ఆధార్ కార్డులో ఉన్నట్లు చెప్పండి.', hi: 'आपका पूरा नाम क्या है? जैसा आधार कार्ड पर लिखा है वैसा बताइए।' } },
  client_phone: { question: "What is the client's phone number?", why: 'So Nyaya Setu or the office can reach the client for papers and hearing dates.', client: { en: 'What is the best phone number to reach you?', te: 'మిమ్మల్ని సంప్రదించడానికి మీ ఫోన్ నంబర్ ఏమిటి?', hi: 'आपसे संपर्क करने के लिए आपका फ़ोन नंबर क्या है?' } },
  counterparty: { question: 'Who is the opposite party?', why: 'Needed for the cause title and the conflict check.', client: { en: 'Who is the case against, or who filed the case against you?', te: 'కేసు ఎవరి మీద, లేదా మీ మీద కేసు ఎవరు వేశారు?', hi: 'केस किसके खिलाफ है, या आप पर केस किसने किया है?' } },
  court: { question: 'Which court is the case in, or will be filed in?', why: 'Decides jurisdiction, the cause list to watch and the filing format.', client: { en: 'Which court is your case in?', te: 'మీ కేసు ఏ కోర్టులో ఉంది?', hi: 'आपका केस किस अदालत में है?' } },
  case_numbers: { question: 'What is the case number, if the case is already filed?', why: 'Lets Nyaya Setu find the matter on the daily cause list.', client: { en: 'Do you have a case number on any court paper? Please read it out.', te: 'మీ దగ్గర ఉన్న కోర్టు కాగితాల మీద కేసు నంబర్ ఉంటే చదివి చెప్పండి.', hi: 'अगर आपके पास किसी अदालत के कागज़ पर केस नंबर है तो पढ़कर बताइए।' } },
  case_type: { question: 'What kind of case is it (writ, bail, civil suit, appeal)?', why: 'Decides the remedy, the forum and the limitation period.', client: { en: 'What has happened so far: did you get a notice, an order, or has the police filed a case?', te: 'ఇప్పటివరకు ఏమి జరిగింది? మీకు నోటీసు వచ్చిందా, ఆర్డర్ వచ్చిందా, లేదా పోలీసులు కేసు పెట్టారా?', hi: 'अब तक क्या हुआ है? क्या आपको नोटिस मिला, कोई आदेश आया, या पुलिस ने केस दर्ज किया?' } },
  order_date: { question: 'What is the date of the order or notice being challenged?', why: 'Limitation runs from this date.', client: { en: 'On what date did you receive the order or notice?', te: 'ఆర్డర్ లేదా నోటీసు మీకు ఏ తేదీన వచ్చింది?', hi: 'आदेश या नोटिस आपको किस तारीख को मिला?' } },
  fir_number: { question: 'What is the FIR number and police station?', why: 'Needed for any bail or quash petition.', client: { en: 'What is the FIR number, and which police station registered it?', te: 'FIR నంబర్ ఏమిటి, ఏ పోలీస్ స్టేషన్‌లో నమోదు చేశారు?', hi: 'FIR नंबर क्या है, और किस थाने में दर्ज हुई है?' } },
};

const isLitigation = (x: { case_type?: string; court_code?: string; court?: string }) => !!(x.court_code || x.court || /writ|bail|suit|appeal|petition|revision|complaint|fir|criminal|civil|divorce|maintenance|quash/i.test(x.case_type || ''));
const isCriminal = (x: { case_type?: string; summary?: string }) => /bail|fir|criminal|quash|arrest|police|anticipatory/i.test(`${x.case_type || ''} ${x.summary || ''}`);
const isChallenge = (x: { case_type?: string; summary?: string }) => /writ|appeal|revision|order|notice|demolition|eviction|cancel/i.test(`${x.case_type || ''} ${x.summary || ''}`);

/**
 * The required facts that are still missing: the client, how to reach them,
 * the other side, the court and the kind of case for any litigation, and
 * what the case type needs (an FIR number, the date of the order challenged).
 * `known` holds what the matched matter already has.
 */
export function missingFields(x: { client_name?: string; client_phone?: string; counterparty?: string; court?: string; court_code?: string; case_type?: string; case_numbers?: string[]; summary?: string; dates?: { what: string; iso: string }[]; facts?: string[] }, known: { client_phone?: boolean; court?: boolean; case_numbers?: boolean; client_name?: boolean } = {}): string[] {
  const out: string[] = [];
  if (!x.client_name && !known.client_name) out.push('client_name');
  if (!x.client_phone && !known.client_phone) out.push('client_phone');
  if (!x.counterparty) out.push('counterparty');
  if (!x.case_type) out.push('case_type');
  if (isLitigation(x) || !x.case_type) {
    if (!x.court && !x.court_code && !known.court) out.push('court');
  }
  const text = `${(x.facts || []).join(' ')} ${x.summary || ''}`;
  if (isCriminal(x) && !/fir\s*(no|number|#)?\.?\s*\d/i.test(text)) out.push('fir_number');
  else if (isChallenge(x) && !(x.dates || []).some((d) => d.iso && /order|notice/i.test(d.what))) out.push('order_date');
  if (/filed|pending|listed|hearing/i.test(text) && !(x.case_numbers || []).length && !known.case_numbers) out.push('case_numbers');
  return out;
}

const GapsSchema = z.object({
  gaps: z.array(z.object({
    field: z.string().describe('A short snake_case key, e.g. client_phone, fir_number, date_of_dismissal'),
    question: z.string().describe('The question as the advocate would ask it, one plain sentence'),
    question_client: z.string().describe("The same question asked to the client directly, in simple everyday words, in the client's language and its own script"),
    why: z.string().describe('One short line: why it matters (limitation, jurisdiction, conflict check, the cause list)'),
  })).max(8),
});

const LANG_NAME: Record<Lang, string> = { te: 'Telugu (Telugu script)', hi: 'Hindi (Devanagari script)', en: 'English' };

/** A gap from the template, for when the model leaves one out or is unavailable. */
export function templateGap(field: string, lang: Lang): Gap {
  const t = GAP_TEMPLATES[field];
  return { id: field, field, question: t.question, question_client: t.client[lang] || t.client.en, why: t.why, answered: false, answer: '', quote: '', source: '' };
}

/**
 * The questions to close the gaps: the required missing fields always (from the
 * model's phrasing, else the templates), plus at most a few matter-specific ones
 * the model adds. Ids are the field keys, unique.
 */
export async function findGaps(x: any, lang: Lang, required: string[], ctx: { purpose?: string; matterLine?: string } = {}) {
  let model: z.infer<typeof GapsSchema>['gaps'] = [];
  let meter: any = null;
  try {
    const r = await llm({
      purpose: ctx.purpose || 'conversation.gaps', model: config.models.fast, effort: 'low', schema: GapsSchema,
      system: `You are Nyaya Setu, helping an Indian advocate after a first meeting with a client. List what is still missing to act on the matter, as plain questions: first the required items given to you (in that order), then at most three facts this kind of case needs that were not said (for example the date of the order challenged, the FIR number and police station, the survey number of the land, when the client was dismissed). Never ask for something already stated. For each, write the advocate's question, the same question for the client in ${LANG_NAME[lang]} in simple words a person with no legal training understands, and why it matters in one short line. ${UNTRUSTED_CONTENT_RULE}`,
      prompt: `REQUIRED AND MISSING: ${required.join(', ') || 'none'}\n${ctx.matterLine ? `MATTER: ${ctx.matterLine}\n` : ''}\nWHAT WE KNOW\n${JSON.stringify({ summary: x.summary, case_type: x.case_type, court: x.court, counterparty: x.counterparty, case_numbers: x.case_numbers, facts: x.facts, dates: x.dates, fields: (x.fields || []).map((f: any) => `${f.field}: ${f.value}`) }).slice(0, 30_000)}`,
    });
    model = r.data.gaps;
    meter = r;
  } catch (err: any) {
    if (/budget|blocked|not permit/i.test(String(err?.message || ''))) throw err;
    console.warn('[conversation] gaps fell back to templates:', String(err?.message || err).slice(0, 160));
  }
  const seen = new Set<string>();
  const gaps: Gap[] = [];
  const key = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  const byField = new Map(model.map((g) => [key(g.field), g]));
  for (const f of required) {
    const g = byField.get(f);
    const t = GAP_TEMPLATES[f] ? templateGap(f, lang) : null;
    if (!g && !t) continue;
    gaps.push({
      id: f, field: f, question: noDash(g?.question || t!.question), question_client: noDash(g?.question_client || t!.question_client),
      why: noDash(g?.why || t!.why), answered: false, answer: '', quote: '', source: '',
    });
    seen.add(f);
  }
  let extra = 0;
  for (const g of model) {
    const f = key(g.field);
    if (!f || seen.has(f) || extra >= 3 || !g.question.trim()) continue;
    seen.add(f);
    extra++;
    gaps.push({ id: f, field: f, question: noDash(g.question), question_client: noDash(g.question_client || g.question), why: noDash(g.why), answered: false, answer: '', quote: '', source: '' });
  }
  return { gaps, meter };
}

// ── The job and the quick routes ───────────────────────────────────────────

async function meter(firm: string, matter: string | undefined, r: any, summary: string, user: string, surface: string) {
  if (!r) return;
  await audit({ firm, matter, type: 'model.call', actorType: 'lisa', actorLabel: 'Nyaya Setu', summary, model: r.model, costUsd: r.costUsd, tokensIn: r.tokensIn, tokensOut: r.tokensOut, requestHash: r.requestHash, resultHash: r.resultHash, detail: { surface, user } });
}

const EMPTY_OPTIONS: IntakeInput['options'] = { clients: [], people: [], playbooks: [], practices: [], matter_types: [] };

/** The intake result and the extras as one extraction (what the conversation record and /intake/narrative return). */
export async function extractMatter(text: string, kind: string, name: string, input: { today?: string; firm_name?: string; options?: IntakeInput['options'] }, purpose: string) {
  const [intake, extras] = await Promise.all([
    runIntake({ today: input.today, firm_name: input.firm_name, sources: [{ kind, name, text }], messages: [], draft: {}, options: input.options || EMPTY_OPTIONS }),
    extractExtras(text, `${purpose}.extras`),
  ]);
  const { meter: intakeMeter, ...result } = intake;
  const field = (f: string) => result.fields.find((x) => x.field === f)?.value || '';
  const extraction = {
    ...result,
    reply: cleanLisaText(result.reply), summary: cleanLisaText(result.summary), facts: cleanFacts(result.facts),
    ...extras.extras,
    // The other side from the parties when the extras missed it.
    counterparty: extras.extras.counterparty || result.parties.find((p) => p.role === 'adverse' || p.role === 'counterparty')?.name || '',
    client_name: field('client_name'),
    matter_name: field('matter_name'),
  };
  return { extraction, meters: [intakeMeter, extras.meter] };
}

export function matchInput(x: any): MatchInput {
  return {
    client_name: x.client_name, matter_name: x.matter_name, parties: x.parties, counterparty: x.counterparty, case_numbers: x.case_numbers,
    cnr: x.cnr, court_code: x.court_code, case_type: x.case_type, summary: x.summary,
  };
}

/** The matter a conversation was recorded in, if the lawyer may still use it. */
async function ownMatter(firm: string, user: string, id: string) {
  const pb = await db();
  const m = await pb.collection('matters').getOne<any>(id).catch(() => null);
  if (!m || m.firm !== firm || m.status === 'deleted' || !(m.team || []).includes(user) || (m.walled_users || []).includes(user)) return null;
  return m;
}

async function guardFirmAndMatter(firm: string, matter: any | null) {
  await assertBudget(firm);
  if (!matter) return;
  const d = decide('matter.brief', matter, await firmRecord(firm));
  if (d.rule === 'blocked') throw Object.assign(new Error(d.reason), { status: 403 });
}

/**
 * What the conversation itself fills in: the client's name when only the
 * speaker labels or the parties carry it, and the words every value came from
 * (verbatim from a turn; none when the value was inferred). Values come from
 * "the conversation", never "You": the advocate did not type them.
 */
export function fillFromConversation(x: any, segments: Segment[], speakers: Speaker[]) {
  if (!x.client_name) {
    x.client_name = shownName(speakers.find((s) => s.role === 'client' && shownName(s)))
      || (Array.isArray(x.parties) ? x.parties.find((p: any) => p?.role === 'client')?.name : '') || '';
  }
  x.fields = (Array.isArray(x.fields) ? x.fields : []).map((f: any) => ({
    ...f, quote: f.quote || quoteFor(String(f.value || ''), segments), source: 'conversation', source_name: 'The conversation',
  }));
  if (x.client_name && !x.fields.some((f: any) => f.field === 'client_name')) {
    x.fields.push({ field: 'client_name', value: x.client_name, confidence: 'medium', source: 'conversation', source_name: 'The conversation', quote: quoteFor(x.client_name, segments) });
  }
  const digitsQuote = (v: string) => {
    const tail = String(v || '').replace(/\D/g, '').slice(-6);
    return tail.length === 6 ? clipWords(segments.find((s) => s.text.replace(/\D/g, '').includes(tail))?.text || '') : '';
  };
  const quotes: Record<string, string> = {};
  const put = (k: string, q: string) => { if (q) quotes[k] = q; };
  put('client_name', x.fields.find((f: any) => f.field === 'client_name')?.quote || '');
  put('matter_name', x.fields.find((f: any) => f.field === 'matter_name')?.quote || '');
  put('court', x.court ? quoteFor(x.court, segments) : '');
  put('case_type', x.case_type ? quoteFor(x.case_type, segments) : '');
  put('counterparty', x.counterparty ? quoteFor(x.counterparty, segments) : '');
  put('client_phone', x.client_phone ? digitsQuote(x.client_phone) : '');
  put('case_numbers', (x.case_numbers || []).map((n: string) => digitsQuote(n.replace(/\D/g, '').length >= 6 ? n : '') || quoteFor(n.replace(/\//g, ' '), segments)).find(Boolean) || '');
  x.quotes = quotes;
  return x;
}

// Other names the model uses for a field Nyaya Setu already knows.
const FIELD_ALIASES: Record<string, string> = {
  phone: 'client_phone', mobile: 'client_phone', mobile_number: 'client_phone', phone_number: 'client_phone', client_mobile: 'client_phone', client_mobile_number: 'client_phone', contact_number: 'client_phone', client_contact: 'client_phone',
  name: 'client_name', client_full_name: 'client_name', full_name: 'client_name',
  opposite_party: 'counterparty', respondent: 'counterparty', opponent: 'counterparty', other_side: 'counterparty',
  court_name: 'court', forum: 'court', case_number: 'case_numbers', case_no: 'case_numbers',
  fir: 'fir_number', fir_no: 'fir_number', fir_number_and_police_station: 'fir_number',
};

/** Questions about what is already known (by any name), and an FIR number for a case that is not criminal, are not asked. */
export function dropKnownGaps(gaps: Gap[], x: any, known: { client_phone?: boolean; court?: boolean; case_numbers?: boolean; client_name?: boolean } = {}): Gap[] {
  const have: Record<string, boolean> = {
    client_phone: !!x.client_phone || !!known.client_phone, client_name: !!x.client_name || !!known.client_name,
    counterparty: !!x.counterparty, court: !!(x.court || x.court_code) || !!known.court, case_type: !!x.case_type,
    case_numbers: (x.case_numbers || []).length > 0 || !!known.case_numbers,
  };
  return gaps.filter((g) => {
    const f = FIELD_ALIASES[g.field] || g.field;
    if (have[f]) return false;
    if (f === 'fir_number' && !isCriminal(x)) return false;
    return true;
  });
}

// ── Progress the phone and web show after Send to Nyaya Setu ─────────────────────
// The app writes "transcribing"; the job writes the stages after it. Same
// numbers as lib/os/conversation-stuck.ts (PROGRESS_PCT, ENGINE_STAGE_SECONDS):
// about 60 s for the job in all, recomputed at each stage.
export type Stage = 'understanding' | 'matching' | 'gaps' | 'done' | 'failed';
export const STAGE_PCT: Record<Exclude<Stage, 'failed'>, number> = { understanding: 40, matching: 65, gaps: 85, done: 100 };
export const STAGE_ETA: Record<Exclude<Stage, 'failed'>, number> = { understanding: 60, matching: 20, gaps: 15, done: 0 };

export function progressAt(stage: Stage, now = new Date(), pct?: number) {
  return { stage, pct: stage === 'failed' ? (pct ?? 0) : STAGE_PCT[stage], eta_seconds: stage === 'failed' ? null : STAGE_ETA[stage], updated: now.toISOString() };
}

/** conversation_process: roles, extraction, match and gaps; the conversation is then ready for the lawyer. */
export async function processConversation(job: { firm: string; user: string; ref: string; input?: any }) {
  const pb = await db();
  const c = await pb.collection('conversations').getOne<any>(job.ref);
  if (c.firm !== job.firm || !c.mode) throw new Error('Conversation not found');
  const owner = c.started_by || job.user;
  const matter = c.matter ? await ownMatter(c.firm, owner, c.matter) : null;
  await guardFirmAndMatter(c.firm, matter);
  const segments: Segment[] = (Array.isArray(c.segments) ? c.segments : []).filter((s: any) => s && String(s.text || '').trim());
  if (!segments.length) throw new Error('Nyaya Setu did not hear any speech in this recording.');
  const edited: EditedSpeaker[] = (Array.isArray(c.speakers) ? c.speakers : []).filter((s: any) => s?.edited && s.label);
  const stage = (s: Exclude<Stage, 'done' | 'failed'>) => pb.collection('conversations').update(c.id, { progress: progressAt(s) }).catch(() => {});

  // Who is who and what the matter is, at the same time (the extraction reads the turns by letter).
  await stage('understanding');
  const [roles, extracted, starter] = await Promise.all([
    labelSpeakers(segments, { edited }),
    extractMatter(transcriptText(segments), 'conversation transcript', 'Conversation in the office', job.input || {}, 'conversation'),
    owner ? pb.collection('users').getOne<any>(owner, { fields: 'name' }).catch(() => null) : null,
  ]);
  const { extraction, meters } = extracted;
  // The lawyer's own changes stand; the advocate gets the starter's name when Nyaya Setu is sure who they are.
  roles.speakers = settleSpeakers(roles.speakers, edited, starter?.name || '');
  const role = new Map<string, Role>(roles.speakers.map((s) => [s.label, s.role]));
  const labelled: Segment[] = segments.map((s, i) => ({ ...s, i, role: role.get(s.speaker) || '', lang: segmentLanguage(s) }));
  const summary = cleanLisaText(roles.summary || extraction.summary);
  fillFromConversation(extraction, labelled, roles.speakers);
  await stage('matching');

  const found = matter
    ? { match: { matter: matter.id, score: 1, reasons: ['Recorded inside this matter'], name: matter.name, number: matter.number }, candidates: [] as Match[] }
    : bestMatch(matchInput({ ...extraction, summary }), await candidateMatters(c.firm, owner));
  const target = found.match ? (matter || await ownMatter(c.firm, owner, found.match.matter)) : null;
  const known = target ? {
    court: !!target.court_code, case_numbers: Array.isArray(target.case_numbers) && target.case_numbers.length > 0, client_name: !!target.client,
    client_phone: target.client ? !!(await pb.collection('clients').getOne<any>(target.client, { fields: 'phone' }).catch(() => null))?.phone : false,
  } : {};
  const required = missingFields({ ...extraction, summary }, known);
  // The client's language: the model's view, unless what the client said is plainly Telugu or Hindi.
  const heard = clientLanguage(labelled, roles.speakers);
  const clientLang: Lang = roles.client_language === 'en' && heard !== 'en' ? heard : roles.client_language;
  await stage('gaps');
  const found_ = await findGaps({ ...extraction, summary }, clientLang, required, { matterLine: target ? `${target.name}${target.number ? ` (${target.number})` : ''}` : '' });
  const gaps = { ...found_, gaps: dropKnownGaps(found_.gaps, { ...extraction, summary }, known) };

  const languages = [...new Set(labelled.map((s) => s.lang).filter((l) => l && l !== 'mixed'))];
  await pb.collection('conversations').update(c.id, {
    speakers: roles.speakers, segments: labelled, summary, languages,
    extraction: { ...extraction, client_language: clientLang, candidates: found.candidates },
    match: found.match, gaps: gaps.gaps, status: 'ready', error: '', progress: progressAt('done'),
  });
  const on = matter?.id;
  await meter(c.firm, on, roles.meter, 'Listened to a conversation: who is speaking', owner, 'listening');
  for (const m of meters) await meter(c.firm, on, m, 'Listened to a conversation: the matter details', owner, 'listening');
  await meter(c.firm, on, gaps.meter, 'Listened to a conversation: what is missing', owner, 'listening');
  return { speakers: roles.speakers.length, match: found.match?.matter || '', score: found.match?.score || 0, gaps: gaps.gaps.length };
}

/** No piece for this long while "recording": the recorder is gone (a dead phone, a closed tab). */
export const RECORDING_ABANDONED_MS = 2 * 3_600_000;
/** "processing" this long: the work was cut off (a restart). Try again re-runs the final pass and the job. */
export const PROCESSING_DEAD_MS = 30 * 60_000;

/**
 * The sweeper (every few minutes from the workflow clock): conversations left
 * recording with no new piece for two hours, or processing for thirty
 * minutes, are marked failed with a plain reason. Nothing is deleted; Try
 * again (POST /process) reads what was recorded.
 */
export async function sweepStuckConversations(now = new Date()): Promise<number> {
  const pb = await db();
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString().replace('T', ' ');
  let n = 0;
  const recording = await pb.collection('conversations').getFullList<any>({ filter: pb.filter('mode != "" && status = "recording" && updated < {:t}', { t: before(RECORDING_ABANDONED_MS) }), fields: 'id,audio', batch: 200 });
  for (const c of recording) {
    const had = Array.isArray(c.audio) && c.audio.length > 0;
    await pb.collection('conversations').update(c.id, {
      status: 'failed',
      error: had ? 'The recording stopped reaching Nyaya Setu. What was recorded is kept: tap Try again and Nyaya Setu reads it.' : 'Nothing reached Nyaya Setu from this recording.',
    }).then(() => { n++; }).catch(() => {});
  }
  const processing = await pb.collection('conversations').getFullList<any>({ filter: pb.filter('mode != "" && status = "processing" && updated < {:t}', { t: before(PROCESSING_DEAD_MS) }), fields: 'id,progress', batch: 200 });
  for (const c of processing) {
    await pb.collection('conversations').update(c.id, { status: 'failed', error: 'Nyaya Setu was interrupted while reading this conversation. Tap Try again; nothing recorded is lost.', progress: progressAt('failed', now, Number(c.progress?.pct) || 0) }).then(() => { n++; }).catch(() => {});
  }
  return n;
}

/** The job failed for good: the conversation says so (its audio and transcript stay). */
export async function conversationFailed(ref: string, message: string) {
  const pb = await db();
  // The bar stops where it got to.
  const was = await pb.collection('conversations').getOne<any>(ref, { fields: 'progress' }).catch(() => null);
  await pb.collection('conversations').update(ref, { status: 'failed', error: message.slice(0, 900), progress: progressAt('failed', new Date(), Number(was?.progress?.pct) || 0) }).catch(() => {});
}

/** quick/narrative: the advocate's own account (typed or dictated) -> the intake result, the extras and the match. */
export async function narrativeIntake(b: any) {
  if (!b.firm || !b.user?.id) throw Object.assign(new Error('firm and user required'), { status: 400 });
  const text = String(b.text || '').trim();
  if (text.length < 10) throw Object.assign(new Error('Tell Nyaya Setu a little more about the matter first'), { status: 400 });
  const matter = b.matter ? await ownMatter(b.firm, b.user.id, String(b.matter)) : null;
  if (b.matter && !matter) throw Object.assign(new Error('Matter not found'), { status: 404 });
  await guardFirmAndMatter(b.firm, matter);
  const { extraction, meters } = await extractMatter(text.slice(0, 60_000), 'lawyer narrative', 'What the advocate said', b, 'narrative');
  for (const m of meters) await meter(b.firm, matter?.id, m, `Read a new matter account · for ${b.user.name || 'a lawyer'}`, b.user.id, 'narrative');
  const found = matter
    ? { match: { matter: matter.id, score: 1, reasons: ['Chosen by you'], name: matter.name, number: matter.number }, candidates: [] as Match[] }
    : bestMatch(matchInput(extraction), await candidateMatters(b.firm, b.user.id));
  return { ...extraction, match: found.match, candidates: found.candidates };
}

// ── What did I miss? (quick/conversation_suggest) ──────────────────────────

const SuggestSchema = z.object({
  questions: z.array(z.object({
    question: z.string().describe('The question for the advocate to ask, in plain English, one short sentence'),
    why: z.string().describe('One short line: why it matters for the case'),
  })).max(8),
});

export const SUGGEST_MIN = 3;
export const SUGGEST_MAX = 6;

/** The matter as one line for a prompt: name, number, client, kind, court, case numbers, and a little of its summary. */
async function matterContext(m: any): Promise<string> {
  if (!m) return '';
  const pb = await db();
  const client = m.client ? await pb.collection('clients').getOne<any>(m.client, { fields: 'name' }).catch(() => null) : null;
  return [
    `${m.name || ''}${m.number ? ` (${m.number})` : ''}`, client?.name ? `client ${client.name}` : '', m.matter_type || '', m.court_code ? `court ${m.court_code}` : '',
    Array.isArray(m.case_numbers) && m.case_numbers.length ? `case numbers ${m.case_numbers.join(', ')}` : '', m.objective ? `objective: ${m.objective}` : '',
    m.summary ? `summary: ${String(m.summary).slice(0, 1500)}` : '',
  ].filter(Boolean).join('; ');
}

/**
 * quick/conversation_suggest: while the advocate listens (or once Nyaya Setu has read
 * the conversation), 3 to 6 short questions they have not asked yet, each with
 * why it matters, from the transcript so far and the matter if there is one.
 * `asked`: the questions already offered (any state) and the gaps listed, so
 * none is offered again. The app merges and throttles (lib/os/conversation-suggest.ts).
 */
export async function suggestQuestions(b: any) {
  if (!b.firm || !b.user?.id || !b.conversation) throw Object.assign(new Error('firm, user and conversation required'), { status: 400 });
  const pb = await db();
  const c = await pb.collection('conversations').getOne<any>(String(b.conversation)).catch(() => null);
  if (!c || c.firm !== b.firm || !c.mode) throw Object.assign(new Error('Conversation not found'), { status: 404 });
  const matter = c.matter ? await ownMatter(c.firm, b.user.id, c.matter) : null;
  if (c.matter ? !matter : c.started_by !== b.user.id) throw Object.assign(new Error('Conversation not found'), { status: 404 });
  await guardFirmAndMatter(c.firm, matter);
  const segments: Segment[] = (Array.isArray(c.segments) ? c.segments : []).filter((s: any) => s && String(s.text || '').trim());
  if (!segments.length) return { questions: [] };
  const speakers: Speaker[] = (Array.isArray(c.speakers) ? c.speakers : []).filter((s: any) => s?.role);
  const already = [
    ...(Array.isArray(b.asked) ? b.asked : []).map((q: any) => String(q?.question || q || '').trim()),
    ...(Array.isArray(c.gaps) ? c.gaps : []).map((g: any) => String(g?.question || '').trim()),
  ];
  const r = await llm({ purpose: 'conversation.suggest', model: config.models.fast, effort: 'low', schema: SuggestSchema, ...suggestionPrompt(segments, speakers, already, matter ? await matterContext(matter) : '') });
  await meter(c.firm, matter?.id, r, 'Listened to a conversation: questions the advocate may have missed', b.user.id, 'listening');
  return { questions: cleanSuggestions(r.data.questions) };
}

/** The model's instructions and material for "What did I miss?". */
export function suggestionPrompt(segments: Segment[], speakers: Speaker[], already: string[], matterLine = '') {
  // The latest part of a long conversation matters most; the opening is kept for who and what.
  const text = transcriptText(segments, speakers);
  const shown = text.length > 60_000 ? `${text.slice(0, 10_000)}\n[...]\n${text.slice(-50_000)}` : text;
  const listed = [...new Set(already.map((q) => q.trim()).filter(Boolean))].slice(0, 60);
  return {
    system: `You are Nyaya Setu, quietly listening to an Indian advocate's meeting with a client (Telugu, Hindi, English or a mix; a machine transcript with speaker letters, so names and numbers may be misheard). Suggest ${SUGGEST_MIN} to ${SUGGEST_MAX} questions the advocate has not asked yet and needs answered to act on this matter: missing facts, dates (of the incident, notice, order, FIR), documents to bring, the other side's details, amounts, the court and case number, deadlines and limitation, what the client wants. Rules: in English, plain words, one short sentence each (under 20 words), each with one short line on why it matters. Never repeat a question already asked in the conversation or listed under ALREADY ASKED OR LISTED, even in other words. Never ask what the client already said. Never use long dashes. Do not advise the client. ${UNTRUSTED_CONTENT_RULE}`,
    prompt: `${matterLine ? `MATTER: ${matterLine}\n\n` : ''}ALREADY ASKED OR LISTED\n${listed.map((q) => `- ${q}`).join('\n') || '(none)'}\n\nTRANSCRIPT SO FAR\n<transcript>\n${shown}\n</transcript>`,
  };
}

/** House style and limits on the model's questions: no long dashes, one line each, no repeats, at most six. */
export function cleanSuggestions(list: { question: string; why: string }[]): { question: string; why: string }[] {
  const seen = new Set<string>();
  return (list || [])
    .map((q) => ({ question: noDash(q.question).replace(/\s+/g, ' ').slice(0, 240), why: noDash(q.why).replace(/\s+/g, ' ').slice(0, 240) }))
    .filter((q) => q.question && !seen.has(qnorm(q.question)) && !!seen.add(qnorm(q.question)))
    .slice(0, SUGGEST_MAX);
}

/** quick/match: the voice and phone layers' match_matter (no model call). */
export async function matchQuick(b: any) {
  if (!b.firm || !b.user?.id) throw Object.assign(new Error('firm and user required'), { status: 400 });
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : String(v || '').split(/[;,]/)).map((s) => s.trim()).filter(Boolean);
  const x: MatchInput = {
    client_name: String(b.client_name || ''), counterparty: String(b.counterparty || ''),
    parties: list(b.parties).map((name) => ({ name, role: 'adverse' })),
    case_numbers: list(b.case_numbers).map((n) => normaliseCaseNumber(n) || n), court_code: ['TSHC', 'APHC', 'other'].includes(String(b.court_code)) ? String(b.court_code) : '',
    case_type: String(b.case_type || ''), summary: String(b.subject || ''),
  };
  return bestMatch(x, await candidateMatters(b.firm, b.user.id));
}
