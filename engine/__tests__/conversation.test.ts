// Listening mode in the engine: who is who (English, Telugu, code-mixed), the
// matter match (0.80 threshold, no match, two candidates), the gaps with
// advocate and client phrasing, and the job end to end on fixtures. The
// model replies are fixtures: no model is called.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';
import { ENGLISH, EXTRAS_REPLY, GAPS_REPLY_TE, INTAKE_REPLY, MIXED, PILOT_ROLES_REPLY, PILOT_TE, ROLES_REPLY, SUGGEST_REPLY, TELUGU } from './fixtures/conversations.js';

let pb: any;
const replies: Record<string, unknown> = {};
const calls: string[] = [];
const lastCall: Record<string, any> = {};
// Listening mode is the India site: Indian phone numbers (read when country.ts loads).
vi.hoisted(() => { process.env.COUNTRY_CODE = 'IN'; });
vi.mock('../src/pb.js', () => ({ db: async () => pb }));
vi.mock('../src/audit.js', () => ({ audit: vi.fn(async () => ({})), sha256: () => 'h', canonicalJson: (v: unknown) => JSON.stringify(v) }));
vi.mock('../src/budget.js', () => ({ BudgetError: class extends Error {}, assertBudget: vi.fn(async () => {}) }));
vi.mock('../src/workflow/flags.js', () => ({ firmRecord: async () => ({ id: 'f1', settings: {} }) }));
vi.mock('../src/llm.js', () => ({
  UNTRUSTED_CONTENT_RULE: '',
  PROVIDER: 'subscription',
  llm: vi.fn(async (call: { purpose: string }) => {
    calls.push(call.purpose);
    lastCall[call.purpose] = call;
    const key = Object.keys(replies).find((k) => call.purpose.endsWith(k));
    if (!key || replies[key] instanceof Error) throw (key && replies[key]) || new Error(`no fixture for ${call.purpose}`);
    return { data: JSON.parse(JSON.stringify(replies[key])), text: '', model: 'claude-sonnet-5', costUsd: 0.001, tokensIn: 1, tokensOut: 1, requestHash: 'r', resultHash: 's', ms: 1 };
  }),
}));

import {
  bestMatch, findGaps, labelByCues, labelSpeakers, missingFields, nameSimilarity, normaliseCaseNumber, normalisePhone, processConversation, narrativeIntake,
  scoreMatter, MATCH_THRESHOLD, sweepStuckConversations, cleanLisaText, cleanFacts, quoteFor, romanisedLanguage, segmentLanguage, dropKnownGaps, fillFromConversation, type Candidate,
  settleSpeakers, shownName, conversationFailed, suggestQuestions, suggestionPrompt, progressAt, transcriptText,
} from '../src/conversation.js';

const role = (speakers: { label: string; role: string }[], label: string) => speakers.find((s) => s.label === label)?.role;

beforeEach(() => {
  for (const k of Object.keys(replies)) delete replies[k];
  calls.length = 0;
});

describe('who is who, from the words (cues)', () => {
  it('english: the one asking for papers is the advocate, the one saying sir and my land is the client', () => {
    const s = labelByCues(ENGLISH);
    expect(role(s, 'B')).toBe('advocate');
    expect(role(s, 'A')).toBe('client');
    expect(s.every((x) => x.confidence > 0.5 && x.confidence <= 0.95)).toBe(true);
  });

  it('telugu: advocate, client, and a relative as other', () => {
    const s = labelByCues(TELUGU);
    expect(role(s, 'A')).toBe('advocate');
    expect(role(s, 'B')).toBe('client');
    expect(role(s, 'C')).toBe('other');
  });

  it('code-mixed telugu and english in latin script', () => {
    const s = labelByCues(MIXED);
    expect(role(s, 'B')).toBe('advocate');
    expect(role(s, 'A')).toBe('client');
  });

  it('one voice with no cues is the advocate dictating, with low confidence', () => {
    const s = labelByCues([{ speaker: 'A', text: 'The meeting is about the shop lease renewal.' }]);
    expect(s).toEqual([{ label: 'A', role: 'advocate', confidence: 0.4 }]);
  });
});

describe('who is who, with the model', () => {
  it('takes the model roles, names and the client language', async () => {
    replies['roles'] = ROLES_REPLY;
    const r = await labelSpeakers(ENGLISH);
    expect(r.speakers).toEqual([
      { label: 'A', role: 'client', name: 'Ravi Kumar', name_confidence: 0.9, confidence: 0.92 },
      { label: 'B', role: 'advocate', confidence: 0.95 },
    ]);
    expect(r.client_language).toBe('te');
    expect(r.summary).not.toMatch(/\u2014/);
  });

  it('lowers the confidence when the model and strong cues disagree', async () => {
    replies['roles'] = { ...ROLES_REPLY, speakers: [{ label: 'A', role: 'advocate', name: '', confidence: 0.9 }, { label: 'B', role: 'client', name: '', confidence: 0.9 }] };
    const r = await labelSpeakers(ENGLISH);
    expect(r.speakers.every((s) => s.confidence <= 0.55)).toBe(true);
  });

  it('falls back to the cues when the model is unavailable, with the language from the script', async () => {
    replies['roles'] = new Error('overloaded');
    const r = await labelSpeakers(TELUGU);
    expect(role(r.speakers, 'A')).toBe('advocate');
    expect(role(r.speakers, 'B')).toBe('client');
    expect(r.client_language).toBe('te');
  });
});

describe('normalising what was said', () => {
  it('case numbers as TYPE/NUM/YEAR', () => {
    expect(normaliseCaseNumber('W.P.No.1234 of 2026')).toBe('WP/1234/2026');
    expect(normaliseCaseNumber('WP 1234/2026')).toBe('WP/1234/2026');
    expect(normaliseCaseNumber('WP/1234/2026')).toBe('WP/1234/2026');
    expect(normaliseCaseNumber('Crl.P. No. 567 of 2025')).toBe('CRLP/567/2025');
    expect(normaliseCaseNumber('1234 of 2026')).toBe('');
    expect(normaliseCaseNumber('the writ')).toBe('');
  });
  it('phone numbers, one rule per site', () => {
    expect(normalisePhone('98490 12345', 'IN')).toBe('+919849012345');
    expect(normalisePhone('+91-98490-12345', 'IN')).toBe('+919849012345');
    expect(normalisePhone('09849012345', 'IN')).toBe('+919849012345');
    expect(normalisePhone('12345', 'IN')).toBe('');
    expect(normalisePhone('+1 206 555 0100', 'IN')).toBe('');
    expect(normalisePhone('(206) 555-0100', 'US')).toBe('+12065550100');
  });
  it('case numbers with a two digit year, as the cause lists read them', () => {
    expect(normaliseCaseNumber('WP 1234/26')).toBe('WP/1234/2026');
  });
  it('names with initials and honorifics', () => {
    expect(nameSimilarity('Sri K. Ravi Kumar garu', 'Kiran Ravi Kumar')).toBe(1);
    expect(nameSimilarity('Ravi Kumar', 'Ravi Kumar')).toBe(1);
    expect(nameSimilarity('Ravi', 'Ravi Kumar')).toBe(0.6);
    expect(nameSimilarity('Suresh Reddy', 'Ravi Kumar')).toBe(0);
  });
});

const cand = (o: Partial<Candidate>): Candidate => ({ id: 'm1', name: '', number: '', client_name: '', matter_type: '', practice: '', objective: '', court_code: '', case_numbers: [], cnr: '', parties: [], ...o });

describe('matching the lawyer\'s matters (threshold 0.80)', () => {
  const reddy = cand({ id: 'm1', name: 'Ravi Kumar v. Revenue Department', number: 'LIT-24', client_name: 'Ravi Kumar', court_code: 'TSHC', matter_type: 'Writ petition' });
  const other = cand({ id: 'm2', name: 'Lakshmi Traders v. Sharma', number: 'COM-3', client_name: 'Lakshmi Traders', matter_type: 'Recovery suit' });

  it('matches by case number alone', () => {
    const r = bestMatch({ case_numbers: ['W.P. No. 1234 of 2026'] }, [cand({ id: 'm9', name: 'Some writ', case_numbers: ['WP/1234/2026'] }), other]);
    expect(r.match?.matter).toBe('m9');
    expect(r.match!.score).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
    expect(r.match!.reasons[0]).toMatch(/Same case number WP\/1234\/2026/);
  });

  it('matches the same client and the same other side', () => {
    const r = bestMatch({ client_name: 'K. Ravi Kumar', counterparty: 'Revenue Department', court_code: 'TSHC', case_type: 'Writ petition' }, [reddy, other]);
    expect(r.match).toMatchObject({ matter: 'm1', name: 'Ravi Kumar v. Revenue Department', number: 'LIT-24' });
    expect(r.match!.score).toBeGreaterThanOrEqual(0.8);
    expect(r.match!.reasons.join(' ')).toMatch(/Client Ravi Kumar/);
  });

  it('no match below 0.80: the same client alone is not enough', () => {
    const s = scoreMatter({ client_name: 'Ravi Kumar', counterparty: 'Suresh Reddy' }, reddy);
    expect(s.score).toBeLessThan(0.8);
    const r = bestMatch({ client_name: 'Ravi Kumar', counterparty: 'Suresh Reddy' }, [reddy, other]);
    expect(r.match).toBeNull();
    expect(r.candidates[0]?.matter).toBe('m1');
  });

  it('no match for a different case number in the same court', () => {
    const land = cand({ id: 'm5', name: 'Ravi Kumar v. Suresh Reddy', client_name: 'Ravi Kumar', court_code: 'TSHC', case_numbers: ['WP/1234/2026'] });
    expect(bestMatch({ client_name: 'Ravi Kumar', counterparty: 'Suresh Reddy', court_code: 'TSHC' }, [land]).match?.matter).toBe('m5');
    const r = bestMatch({ client_name: 'Ravi Kumar', counterparty: 'Suresh Reddy', court_code: 'TSHC', case_numbers: ['WP/99/2025'] }, [land]);
    expect(r.match).toBeNull();
    expect(r.candidates[0].reasons.join(' ')).toMatch(/Different case number/);
  });

  it('two candidates that fit equally: no match, both shown for the lawyer to choose', () => {
    const first = cand({ id: 'm1', name: 'Ravi Kumar v. Suresh Reddy', number: 'LIT-24', client_name: 'Ravi Kumar', court_code: 'TSHC' });
    const second = cand({ id: 'm3', name: 'Ravi Kumar v. Suresh Reddy (execution)', number: 'LIT-31', client_name: 'Ravi Kumar', court_code: 'TSHC' });
    const r = bestMatch({ client_name: 'Ravi Kumar', counterparty: 'Suresh Reddy', court_code: 'TSHC' }, [first, second]);
    expect(r.match).toBeNull();
    expect(r.candidates.map((c) => c.matter).sort()).toEqual(['m1', 'm3']);
    expect(r.candidates[0].reasons.join(' ')).toMatch(/Another matter fits about as well/);
  });

  it('a common opposite party (the State) counts for less', () => {
    const state = cand({ id: 'm4', name: 'Ravi Kumar v. State of Telangana', client_name: 'Ravi Kumar' });
    const s = scoreMatter({ client_name: 'Ravi Kumar', counterparty: 'State of Telangana' }, state);
    expect(s.score).toBeLessThan(0.8);
    expect(s.reasons.join(' ')).toMatch(/common in many cases/);
  });
});

describe('what is missing', () => {
  it('lists the required fields for a writ: phone, order date', () => {
    expect(missingFields({ client_name: 'Ravi Kumar', counterparty: 'Revenue Department', court_code: 'TSHC', case_type: 'Writ petition', summary: 'a notice', dates: [] }))
      .toEqual(['client_phone', 'order_date']);
    expect(missingFields({ client_name: 'Ravi', client_phone: '+919849012345', counterparty: 'State', court: 'TSHC', case_type: 'Bail application', facts: [] }))
      .toEqual(['fir_number']);
    expect(missingFields({})).toEqual(['client_name', 'client_phone', 'counterparty', 'case_type', 'court']);
  });

  it('phrases each gap for the advocate and for the client in Telugu, keeps the required ones first, no long dashes', async () => {
    replies['gaps'] = GAPS_REPLY_TE;
    const { gaps } = await findGaps({ summary: 'writ' }, 'te', ['client_phone', 'order_date']);
    expect(gaps.map((g) => g.id)).toEqual(['client_phone', 'order_date', 'survey_number']);
    // The model left client_phone out: the template fills it, in Telugu.
    expect(gaps[0].question).toBe("What is the client's phone number?");
    expect(gaps[0].question_client).toMatch(/[ఀ-౿]/);
    expect(gaps[1].question_client).toBe('మీకు ఆర్డర్ ఏ తేదీన వచ్చింది?');
    expect(gaps[1].why).not.toMatch(/\u2014/);
    expect(gaps.every((g) => g.answered === false && g.answer === '' && g.quote === '')).toBe(true);
  });

  it('without the model, the templates in Hindi', async () => {
    replies['gaps'] = new Error('overloaded');
    const { gaps } = await findGaps({}, 'hi', ['court', 'fir_number']);
    expect(gaps.map((g) => g.field)).toEqual(['court', 'fir_number']);
    expect(gaps[0].question_client).toBe('आपका केस किस अदालत में है?');
  });
});

describe('conversation_process job', () => {
  beforeEach(() => {
    replies['roles'] = ROLES_REPLY;
    replies['intake.prefill'] = INTAKE_REPLY;
    replies['extras'] = EXTRAS_REPLY;
    replies['gaps'] = GAPS_REPLY_TE;
    pb = fakePb({
      conversations: [{ id: 'c1', firm: 'f1', started_by: 'u1', mode: 'listening', status: 'processing', matter: '', segments: ENGLISH }],
      matters: [
        { id: 'm1', firm: 'f1', name: 'Ravi Kumar v. Revenue Department', number: 'LIT-24', client: 'cl1', status: 'active', team: ['u1'], walled_users: [], court_code: 'TSHC', matter_type: 'Writ petition', case_numbers: [] },
        { id: 'm2', firm: 'f1', name: 'Hidden', number: 'H-1', client: 'cl1', status: 'active', team: ['u1'], walled_users: ['u1'] },
      ],
      clients: [{ id: 'cl1', firm: 'f1', name: 'Ravi Kumar', phone: '' }],
    });
  });

  it('labels, extracts, matches and lists the gaps; the conversation is ready', async () => {
    const out = await processConversation({ firm: 'f1', user: 'u1', ref: 'c1', input: { today: '2026-10-19' } });
    expect(out).toMatchObject({ speakers: 2, match: 'm1' });
    const c = pb.data.conversations[0];
    expect(c.status).toBe('ready');
    expect(c.segments.map((s: any) => s.role)).toEqual(['client', 'advocate', 'client', 'advocate']);
    expect(c.extraction).toMatchObject({ court_code: 'TSHC', case_type: 'Writ petition', client_phone: '+919849012345', client_name: 'Ravi Kumar', client_language: 'te' });
    expect(c.match).toMatchObject({ matter: 'm1' });
    expect(c.match.score).toBeGreaterThanOrEqual(0.8);
    expect(c.gaps.map((g: any) => g.field)).toContain('order_date');
    expect(c.summary).not.toMatch(/\u2014/);
    expect(calls.sort()).toEqual(['conversation.extras', 'conversation.gaps', 'conversation.roles', 'intake.prefill']);
  });

  it('a conversation recorded inside a matter matches that matter', async () => {
    pb.data.conversations[0].matter = 'm1';
    await processConversation({ firm: 'f1', user: 'u1', ref: 'c1' });
    expect(pb.data.conversations[0].match).toMatchObject({ matter: 'm1', score: 1 });
  });

  it('nothing heard fails the job', async () => {
    pb.data.conversations[0].segments = [];
    await expect(processConversation({ firm: 'f1', user: 'u1', ref: 'c1' })).rejects.toThrow(/did not hear any speech/);
  });
});

describe('narrative prefill (quick/narrative)', () => {
  beforeEach(() => {
    replies['intake.prefill'] = INTAKE_REPLY;
    replies['extras'] = { ...EXTRAS_REPLY, case_numbers: ['W.P. No. 1234 of 2026'] };
    pb = fakePb({
      matters: [{ id: 'm1', firm: 'f1', name: 'Some writ', number: 'LIT-9', client: '', status: 'active', team: ['u1'], walled_users: [], case_numbers: ['WP/1234/2026'] }],
      clients: [],
    });
  });

  it('returns the intake fields, the extras and the matching matter', async () => {
    const r: any = await narrativeIntake({ firm: 'f1', user: { id: 'u1', name: 'Asha' }, text: 'Ravi Kumar came about W.P. No. 1234 of 2026 against the Revenue Department in the Telangana High Court.' });
    expect(r.fields.find((f: any) => f.field === 'client_name').value).toBe('Ravi Kumar');
    expect(r).toMatchObject({ court_code: 'TSHC', case_numbers: ['WP/1234/2026'], client_phone: '+919849012345' });
    expect(r.match).toMatchObject({ matter: 'm1', number: 'LIT-9' });
    expect(calls.sort()).toEqual(['intake.prefill', 'narrative.extras']);
  });

  it('refuses a matter the lawyer is not on', async () => {
    pb.data.matters[0].team = ['u2'];
    await expect(narrativeIntake({ firm: 'f1', user: { id: 'u1', name: 'Asha' }, text: 'A long enough account of the matter.', matter: 'm1' })).rejects.toThrow(/Matter not found/);
  });
});

describe('the stuck-conversation sweeper', () => {
  it('marks recording with no piece for 2 hours and processing for 30 minutes as failed, with a reason; nothing else', async () => {
    const now = new Date('2026-10-20T12:00:00Z');
    pb = fakePb({
      conversations: [
        { id: 'rec-old', mode: 'listening', status: 'recording', updated: '2026-10-20 09:30:00.000Z', audio: [{ seq: 0, file: 'a.m4a' }] },
        { id: 'rec-empty', mode: 'listening', status: 'recording', updated: '2026-10-20 09:00:00.000Z', audio: [] },
        { id: 'rec-live', mode: 'listening', status: 'recording', updated: '2026-10-20 11:59:00.000Z', audio: [] },
        { id: 'proc-old', mode: 'listening', status: 'processing', updated: '2026-10-20 11:20:00.000Z' },
        { id: 'proc-new', mode: 'listening', status: 'processing', updated: '2026-10-20 11:45:00.000Z' },
        { id: 'memory', mode: '', status: '', updated: '2026-10-01 00:00:00.000Z' },
      ],
    });
    expect(await sweepStuckConversations(now)).toBe(3);
    const by = (id: string) => pb.data.conversations.find((c: any) => c.id === id);
    expect(by('rec-old')).toMatchObject({ status: 'failed', error: expect.stringMatching(/What was recorded is kept: tap Try again/) });
    expect(by('rec-empty')).toMatchObject({ status: 'failed', error: 'Nothing reached Nyaya Setu from this recording.' });
    expect(by('proc-old')).toMatchObject({ status: 'failed', error: expect.stringMatching(/interrupted/) });
    expect(by('rec-live').status).toBe('recording');
    expect(by('proc-new').status).toBe('processing');
    expect(by('memory').status).toBe('');
  });
});

describe('what the lawyer reads after a conversation', () => {
  it('no source labels or remarks about the material, no double dashes', () => {
    expect(cleanLisaText('Ravi Kumar wants the patta restored (S1) -- the order came in S1.')).toBe('Ravi Kumar wants the patta restored, the order came.');
    expect(cleanFacts(['The only source provided (S1) is a transcript of a meeting.', 'Patta is in the father\'s name (S1).'])).toEqual(["Patta is in the father's name."]);
  });

  it('every value with the words it came from, when they were said', () => {
    const segs = [{ text: 'Sir, my name is Ravi Kumar and the Tahsildar cancelled my patta.' }, { text: 'Which village is the land in?' }];
    expect(quoteFor('Ravi Kumar', segs)).toBe('Sir, my name is Ravi Kumar and the Tahsildar cancelled my patta.');
    expect(quoteFor('Tahsildar Medchal', segs)).toBe('');
    expect(quoteFor('cancelled patta Tahsildar', segs)).toMatch(/Tahsildar cancelled my patta/);
  });

  it('fills the client name from the speakers, quotes from the turns, source the conversation (not You)', () => {
    const segs: any[] = [
      { i: 0, speaker: 'A', role: 'advocate', start: 0, end: 2, text: 'Tell me what happened.', lang: 'en' },
      { i: 1, speaker: 'B', role: 'client', start: 2, end: 6, text: 'My number is 98480 12345, sir. The Revenue Department cancelled my patta.', lang: 'en' },
    ];
    const x: any = { client_name: '', client_phone: '+919848012345', counterparty: 'Revenue Department', fields: [{ field: 'objective', value: 'Restore the patta', confidence: 'medium', source: 'lawyer', source_name: 'You', quote: '' }] };
    // A name Nyaya Setu is unsure of (below 0.8) is not used.
    const unsure: any = { client_name: '', fields: [] };
    fillFromConversation(unsure, segs, [{ label: 'B', role: 'client', name: 'Ravi Kumar', name_confidence: 0.5, confidence: 0.9 }]);
    expect(unsure.client_name).toBe('');
    fillFromConversation(x, segs, [{ label: 'B', role: 'client', name: 'Ravi Kumar', name_confidence: 0.9, confidence: 0.9 }]);
    expect(x.client_name).toBe('Ravi Kumar');
    expect(x.fields.every((f: any) => f.source_name === 'The conversation')).toBe(true);
    expect(x.quotes.client_phone).toMatch(/98480 12345/);
    expect(x.quotes.counterparty).toMatch(/Revenue Department cancelled/);
  });

  it('Telugu and Hindi are recognised in Latin letters too', () => {
    expect(romanisedLanguage('Naa bhoomi patta ledu, notice kuda raaledu, em cheyali garu')).toBe('te');
    expect(romanisedLanguage('Mera case hai, Tahsildar ne order diya, mujhe notice nahi mila')).toBe('hi');
    expect(romanisedLanguage('When did you get the notice from the Tahsildar?')).toBe('');
    expect(segmentLanguage({ text: 'Mera case hai, mujhe notice nahi mila sahab', lang: 'en' })).toBe('hi');
    expect(segmentLanguage({ text: 'నా కేసు గురించి', lang: 'en' })).toBe('te');
  });

  it('does not ask for what is known under another name, nor an FIR number on a revenue writ', () => {
    const g = (field: string) => ({ id: field, field, question: field, question_client: field, why: '', answered: false, answer: '', quote: '', source: '' });
    const kept = dropKnownGaps([g('mobile_number'), g('client_full_name'), g('fir_number'), g('order_date')], { client_phone: '+919848012345', client_name: 'Ravi Kumar', case_type: 'Writ petition', summary: 'Patta cancelled by the Tahsildar' });
    expect(kept.map((x) => x.field)).toEqual(['order_date']);
  });
});

// ── Pilot feedback round 1 (2026-10-19) ──────────────────────────────────────

describe('speaker names', () => {
  const adv = (o: Record<string, unknown> = {}) => ({ label: 'A', role: 'advocate' as const, confidence: 0.95, ...o });
  const cli = (o: Record<string, unknown> = {}) => ({ label: 'B', role: 'client' as const, name: 'Lakshmi Priya', name_confidence: 0.9, confidence: 0.95, ...o });

  it('a name is shown only from 0.8 (or when the lawyer typed it)', () => {
    expect(shownName({ name: 'Lakshmi Priya', name_confidence: 0.8 })).toBe('Lakshmi Priya');
    expect(shownName({ name: 'Lakshmi Priya', name_confidence: 0.79 })).toBe('');
    expect(shownName({ name: 'Lakshmi Priya', name_confidence: 0, edited: true })).toBe('Lakshmi Priya');
    expect(transcriptText([{ i: 0, speaker: 'B', role: '', start: 0, end: 1, text: 'x', lang: 'en' }], [cli({ name_confidence: 0.5 })])).toBe('[00:00] B (Client): x');
  });

  it('the advocate gets the starter\'s name: exactly one advocate, sure (0.8+), no other name said', () => {
    expect(settleSpeakers([adv(), cli()], [], 'Asha Rao')).toEqual([adv({ name: 'Asha Rao', name_confidence: 0.95 }), cli()]);
    // The model heard the same name (or part of it): still the starter's full name.
    expect(settleSpeakers([adv({ name: 'Asha', name_confidence: 0.6 }), cli()], [], 'Asha Rao')[0]).toMatchObject({ name: 'Asha Rao', name_confidence: 0.95 });
  });

  it('no starter\'s name when unsure, with two advocates, or when another name was said for them', () => {
    expect(settleSpeakers([adv({ confidence: 0.79 }), cli()], [], 'Asha Rao')[0].name).toBeUndefined();
    const two = settleSpeakers([adv(), { label: 'C', role: 'advocate', confidence: 0.9 }, cli()], [], 'Asha Rao');
    expect(two.filter((s) => s.name === 'Asha Rao')).toEqual([]);
    expect(settleSpeakers([adv({ name: 'Vikram Shah', name_confidence: 0.9 }), cli()], [], 'Asha Rao')[0]).toMatchObject({ name: 'Vikram Shah', name_confidence: 0.9 });
    expect(settleSpeakers([adv(), cli()], [], '')[0].name).toBeUndefined();
  });

  it('a speaker the lawyer edited keeps its role and name as set; Nyaya Setu only fills a missing role', () => {
    const lisa = [adv(), cli({ role: 'other' as const, confidence: 0.6 })];
    const edited = [
      { label: 'B', role: 'client' as const, confidence: 1, name: 'L. Priya', name_confidence: 1, edited: true },
      { label: 'A', name: 'Junior Ravi', name_confidence: 1, confidence: 0, edited: true },
    ];
    const out = settleSpeakers(lisa, edited, 'Asha Rao');
    expect(out).toEqual([
      { label: 'A', role: 'advocate', confidence: 0.95, name: 'Junior Ravi', name_confidence: 1, edited: true },
      { label: 'B', role: 'client', confidence: 1, name: 'L. Priya', name_confidence: 1, edited: true },
    ]);
    // A name the lawyer cleared stays cleared.
    expect(settleSpeakers([cli()], [{ label: 'B', role: 'client', confidence: 1, edited: true }])[0]).toEqual({ label: 'B', role: 'client', confidence: 1, edited: true });
    // An edited speaker Nyaya Setu no longer hears is kept.
    expect(settleSpeakers([adv()], [{ label: 'C', role: 'other', confidence: 1, edited: true }]).map((s) => s.label)).toEqual(['A', 'C']);
  });

  it('labelSpeakers passes what the lawyer set to the model and keeps the name with its confidence', async () => {
    replies['roles'] = PILOT_ROLES_REPLY;
    const r = await labelSpeakers(PILOT_TE, { edited: [{ label: 'B', role: 'client', name: 'Lakshmi Priya', edited: true }] });
    expect(r.speakers).toEqual([
      { label: 'A', role: 'advocate', confidence: 0.95 },
      { label: 'B', role: 'client', name: 'Lakshmi Priya', name_confidence: 0.9, confidence: 0.95 },
    ]);
    expect(lastCall['conversation.roles'].prompt).toContain('SET BY THE ADVOCATE (certain): B is the client, B is Lakshmi Priya');
  });
});

describe('the job: progress, edited speakers and names (pilot recording)', () => {
  let stages: any[];
  beforeEach(() => {
    replies['roles'] = PILOT_ROLES_REPLY;
    replies['intake.prefill'] = { ...INTAKE_REPLY, fields: [], parties: [] };
    replies['extras'] = { ...EXTRAS_REPLY, client_phone: '9000012345', court: '', court_code: '', case_type: 'Criminal case', counterparty: 'John' };
    replies['gaps'] = GAPS_REPLY_TE;
    pb = fakePb({
      conversations: [{ id: 'c1', firm: 'f1', started_by: 'u1', mode: 'listening', status: 'processing', matter: '', segments: PILOT_TE, speakers: [], progress: { stage: 'transcribing', pct: 10 } }],
      users: [{ id: 'u1', firm: 'f1', name: 'Asha Rao' }],
      matters: [], clients: [],
    });
    stages = [];
    const collection = pb.collection;
    pb.collection = (n: string) => {
      const c = collection(n);
      const update = c.update;
      c.update = async (id: string, p: any) => { if (p.progress) stages.push(p.progress); return update(id, p); };
      return c;
    };
  });

  it('writes understanding, matching, gaps and done (40/65/85/100) with the time left', async () => {
    await processConversation({ firm: 'f1', user: 'u1', ref: 'c1', input: { today: '2026-10-19' } });
    expect(stages.map((p) => [p.stage, p.pct, p.eta_seconds])).toEqual([['understanding', 40, 60], ['matching', 65, 20], ['gaps', 85, 15], ['done', 100, 0]]);
    expect(stages.every((p) => Number.isFinite(Date.parse(p.updated)))).toBe(true);
    expect(pb.data.conversations[0]).toMatchObject({ status: 'ready', progress: { stage: 'done', pct: 100 } });
  });

  it('names the advocate after the lawyer who recorded, and the client by the name she said', async () => {
    await processConversation({ firm: 'f1', user: 'u1', ref: 'c1' });
    const c = pb.data.conversations[0];
    expect(c.speakers).toEqual([
      { label: 'A', role: 'advocate', confidence: 0.95, name: 'Asha Rao', name_confidence: 0.95 },
      { label: 'B', role: 'client', name: 'Lakshmi Priya', name_confidence: 0.9, confidence: 0.95 },
    ]);
    expect(c.extraction.client_name).toBe('Lakshmi Priya');
  });

  it('never overwrites a speaker the lawyer edited, and their roles drive the turns', async () => {
    pb.data.conversations[0].speakers = [{ label: 'A', role: 'other', confidence: 1, name: 'Clerk Ravi', name_confidence: 1, edited: true }];
    await processConversation({ firm: 'f1', user: 'u1', ref: 'c1' });
    const c = pb.data.conversations[0];
    expect(c.speakers[0]).toEqual({ label: 'A', role: 'other', confidence: 1, name: 'Clerk Ravi', name_confidence: 1, edited: true });
    expect(c.segments.filter((s: any) => s.speaker === 'A').every((s: any) => s.role === 'other')).toBe(true);
    // No advocate left to name.
    expect(c.speakers.some((s: any) => s.name === 'Asha Rao')).toBe(false);
  });

  it('a job that fails for good says failed, and the bar stops where it got to', async () => {
    pb.data.conversations[0].progress = { stage: 'matching', pct: 65 };
    await conversationFailed('c1', 'The model was unavailable.');
    expect(pb.data.conversations[0]).toMatchObject({ status: 'failed', progress: { stage: 'failed', pct: 65, eta_seconds: null } });
  });

  it('progressAt matches the app\'s numbers', () => {
    const now = new Date('2026-10-20T12:00:00Z');
    expect(progressAt('understanding', now)).toEqual({ stage: 'understanding', pct: 40, eta_seconds: 60, updated: '2026-10-20T12:00:00.000Z' });
    expect(progressAt('failed', now, 85)).toEqual({ stage: 'failed', pct: 85, eta_seconds: null, updated: '2026-10-20T12:00:00.000Z' });
  });
});

describe('What did I miss? (quick/conversation_suggest)', () => {
  beforeEach(() => {
    replies['suggest'] = SUGGEST_REPLY;
    pb = fakePb({
      conversations: [{ id: 'c1', firm: 'f1', started_by: 'u1', mode: 'listening', status: 'recording', matter: '', segments: PILOT_TE, speakers: [], gaps: [] }],
      matters: [{ id: 'm1', firm: 'f1', name: 'Priya v. John', number: 'CR-7', client: 'cl1', status: 'active', team: ['u1'], walled_users: [], matter_type: 'Criminal case', court_code: '', case_numbers: [], summary: 'Car taken by a dealer.' }],
      clients: [{ id: 'cl1', firm: 'f1', name: 'Lakshmi Priya' }],
    });
  });

  it('3 to 6 plain questions with why, no long dashes, no repeats', async () => {
    const r = await suggestQuestions({ firm: 'f1', user: { id: 'u1', name: 'Asha' }, conversation: 'c1', asked: [{ question: 'What is the next hearing date?', state: 'asked' }] });
    expect(r.questions).toHaveLength(6);
    expect(r.questions.map((q) => q.question).filter((q) => /FIR number/.test(q))).toHaveLength(1);
    expect(JSON.stringify(r.questions)).not.toMatch(/\u2014/);
    expect(r.questions.every((q) => q.question && q.why)).toBe(true);
    const call = lastCall['conversation.suggest'];
    expect(call.prompt).toContain('ALREADY ASKED OR LISTED\n- What is the next hearing date?');
    expect(call.prompt).toContain('లక్ష్మి ప్రియ');
    expect(call.system).toMatch(/3 to 6 questions the advocate has not asked yet/);
    expect(call.system).toMatch(/in English/);
  });

  it('on a matter: the matter in the prompt, and the gaps already listed are not asked again', async () => {
    Object.assign(pb.data.conversations[0], { matter: 'm1', status: 'ready', gaps: [{ question: 'What is the FIR number and police station?' }] });
    await suggestQuestions({ firm: 'f1', user: { id: 'u1', name: 'Asha' }, conversation: 'c1' });
    const p = lastCall['conversation.suggest'].prompt;
    expect(p).toContain('MATTER: Priya v. John (CR-7); client Lakshmi Priya; Criminal case');
    expect(p).toContain('- What is the FIR number and police station?');
  });

  it('nothing said yet: no model call; someone else\'s conversation: not found', async () => {
    pb.data.conversations[0].segments = [];
    expect(await suggestQuestions({ firm: 'f1', user: { id: 'u1', name: 'Asha' }, conversation: 'c1' })).toEqual({ questions: [] });
    expect(calls).not.toContain('conversation.suggest');
    pb.data.conversations[0].segments = PILOT_TE;
    await expect(suggestQuestions({ firm: 'f1', user: { id: 'u2', name: 'Vikram' }, conversation: 'c1' })).rejects.toThrow(/not found/);
    Object.assign(pb.data.conversations[0], { matter: 'm1' });
    await expect(suggestQuestions({ firm: 'f1', user: { id: 'u2', name: 'Vikram' }, conversation: 'c1' })).rejects.toThrow(/not found/);
  });

  it('a long conversation keeps its opening and its latest part', () => {
    const many = Array.from({ length: 900 }, (_, i) => ({ i, speaker: i % 2 ? 'B' : 'A', role: '' as const, start: i * 5, end: i * 5 + 4, text: `turn ${i} ${'words '.repeat(12)}`, lang: 'en' }));
    const p = suggestionPrompt(many, [], []).prompt;
    expect(p).toContain('turn 0 ');
    expect(p).toContain('turn 899 ');
    expect(p).toContain('[...]');
  });
});

describe('the sweeper and progress', () => {
  it('a conversation cut off while processing is failed with the bar where it got to', async () => {
    pb = fakePb({ conversations: [{ id: 'p', mode: 'listening', status: 'processing', updated: '2026-10-20 11:00:00.000Z', progress: { stage: 'gaps', pct: 85 } }] });
    await sweepStuckConversations(new Date('2026-10-20T12:00:00Z'));
    expect(pb.data.conversations[0]).toMatchObject({ status: 'failed', progress: { stage: 'failed', pct: 85, eta_seconds: null } });
  });
});
