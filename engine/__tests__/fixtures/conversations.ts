// Recorded-style fixtures for the conversation tests: three chamber meetings
// (English, Telugu, Telugu-English code-mixed) as diarized segments, and the
// structured replies the models give for them. No model is called in tests.
import type { Segment } from '../../src/conversation.js';

const seg = (speaker: string, start: number, text: string, lang = 'en'): Segment => ({ i: 0, speaker, role: '', start, end: start + 8, text, lang });

/** English: B is the advocate (questions, papers, what will be filed), A is the client. */
export const ENGLISH: Segment[] = [
  seg('A', 0, 'Good morning sir. I got a notice from the Revenue Department last week, they say my land is government land.'),
  seg('B', 9, 'Tell me, when did you receive the notice? Do you have a copy of the order?'),
  seg('A', 18, 'Sir, I received it on 12 September. They took my land survey records also. Please help, what should I do?'),
  seg('B', 27, 'Bring the copy of the notice and the pattadar passbook tomorrow. We will file a writ petition in the High Court before the limitation runs.'),
];

/** Telugu: A is the advocate, B the client, C a relative who speaks for the client. */
export const TELUGU: Segment[] = [
  seg('A', 0, 'నోటీసు ఎప్పుడు వచ్చింది? ఆర్డర్ కాపీ ఉందా?', 'te'),
  seg('B', 9, 'సార్, నాకు నోటీసు గత వారం వచ్చింది. నా భూమి వాళ్ళు తీసుకున్నారు సార్.', 'te'),
  seg('A', 18, 'రేపు ఆర్డర్ కాపీ తీసుకురండి. పిటిషన్ ఫైల్ చేద్దాం.', 'te'),
  seg('B', 27, 'సరే సార్, నా కేసు ఎప్పుడు అవుతుంది? ఏం చేయాలి?', 'te'),
  seg('C', 36, 'మా అన్నయ్య చాలా భయపడుతున్నాడు.', 'te'),
];

/** Code-mixed Telugu and English in Latin script: B advocate, A client. */
export const MIXED: Segment[] = [
  seg('A', 0, 'Sir, naa case gurinchi vachanu. Last week notice vachindi, maa land ni Revenue vallu teesukunnaru.', 'mixed'),
  seg('B', 9, 'Notice eppudu vachindi? Copy unda? Order number cheppandi.', 'mixed'),
  seg('A', 18, 'Copy undi sir, intlo undi. Em cheyali sir?', 'mixed'),
  seg('B', 27, 'Repu teesukurandi. We will file a writ petition, limitation is important.', 'mixed'),
];

export const ROLES_REPLY = {
  speakers: [
    { label: 'A', role: 'client', name: 'Ravi Kumar', name_confidence: 0.9, confidence: 0.92 },
    { label: 'B', role: 'advocate', name: '', name_confidence: 0, confidence: 0.95 },
  ],
  client_language: 'te',
  summary: 'Ravi Kumar received a notice from the Revenue Department on 12 September 2026 \u2014 it treats his land as government land. The advocate asked for the notice and the passbook and plans a writ petition in the Telangana High Court.',
};

export const INTAKE_REPLY = {
  reply: 'I filled the client and the matter.',
  summary: 'Ravi Kumar challenges a Revenue Department notice treating his land as government land.',
  fields: [
    { field: 'client_name', value: 'Ravi Kumar', confidence: 'high', source: 'S1', quote: '' },
    { field: 'matter_name', value: 'Ravi Kumar v. Revenue Department', confidence: 'medium', source: 'S1', quote: '' },
    { field: 'practice', value: 'Litigation', confidence: 'high', source: 'S1', quote: '' },
  ],
  parties: [
    { name: 'Ravi Kumar', role: 'client', note: '' },
    { name: 'Revenue Department, Government of Telangana', role: 'adverse', note: '' },
  ],
  facts: ['Notice received on 12 September 2026'],
  dates: [{ what: 'Notice received', date: '12 September 2026', iso: '2026-09-12', deadline: false }],
  questions: [],
};

export const EXTRAS_REPLY = {
  court: 'Telangana High Court', court_code: 'TSHC', case_type: 'Writ petition', case_numbers: [], cnr: '',
  client_phone: '98490 12345', counterparty: 'Revenue Department',
};

export const GAPS_REPLY_TE = {
  gaps: [
    { field: 'order_date', question: 'What is the date of the order being challenged?', question_client: 'మీకు ఆర్డర్ ఏ తేదీన వచ్చింది?', why: 'Limitation runs from this date \u2014 check it.' },
    { field: 'survey_number', question: 'What is the survey number of the land?', question_client: 'మీ భూమి సర్వే నంబర్ ఏమిటి?', why: 'Identifies the land in the writ.' },
  ],
};

/**
 * From the first pilot recording (2026-10-19, Telugu with English words),
 * shortened and anonymised: other names, another phone number. A is the
 * advocate (never named in the room), B the client, who says her name.
 */
export const PILOT_TE: Segment[] = [
  seg('A', 3, 'హలో ప్రియ గారు. ఎలా ఉన్నారు?', 'te'),
  seg('B', 7, 'బాగున్నానండి. మీరు బాగున్నారా?', 'te'),
  seg('A', 22, 'సో చెప్పండి ఏంటి ఇష్యూ? ఏమైంది?', 'te'),
  seg('B', 27, 'రీసెంట్ గా నేను కార్ కొనుక్కోవడానికి ఒక డీలర్ దగ్గరికి వెళ్ళానండి. ఆరు వేల ఎనిమిది వందలు ఇచ్చాను. గ్యాస్ స్టేషన్ లో వాడు కార్ తీసుకుని వెళ్ళిపోయాడు.', 'te'),
  seg('A', 333, 'సో ఇప్పటికీ కూడా కేసు ఉంది అంటున్నారు ఇంకా కోర్టులో?', 'te'),
  seg('B', 337, 'అవును కోర్టులో కేసు ఇంకా నడుస్తుంది.', 'te'),
  seg('A', 421, 'ఓకే వాడు డీలర్ వాడు పేరు ఏమైనా ఉందా మీ దగ్గర?', 'te'),
  seg('B', 426, 'ఆ డీలర్ పేరు జాన్ అండి.', 'te'),
  seg('A', 526, 'ఆ మీ ఫోన్ నెంబర్ చెప్పండి.', 'te'),
  seg('B', 528, '9000012345', 'en'),
  seg('A', 538, 'మీ పూర్తి పేరు ఏంటి?', 'te'),
  seg('B', 540, 'లక్ష్మి ప్రియ.', 'te'),
];

/** What the model said for PILOT_TE (the real run named the client at 0.9 and not the advocate). */
export const PILOT_ROLES_REPLY = {
  speakers: [
    { label: 'A', role: 'advocate', name: '', name_confidence: 0, confidence: 0.95 },
    { label: 'B', role: 'client', name: 'Lakshmi Priya', name_confidence: 0.9, confidence: 0.95 },
  ],
  client_language: 'te',
  summary: 'Lakshmi Priya paid a car dealer named John 6,800 and he drove off with the car at a petrol station. The case is pending in court.',
};

/** "What did I miss?" for PILOT_TE, shaped like the real run (one with a long dash, one repeated). */
export const SUGGEST_REPLY = {
  questions: [
    { question: 'What is the police station name and FIR number for this case?', why: 'Needed to pull the case records \u2014 and track the status.' },
    { question: 'What is the court name and case number where it is pending?', why: 'To check the filings and the hearing dates.' },
    { question: 'Do you have a receipt for the 6,800 given to the dealer?', why: 'Proof of payment for recovery.' },
    { question: 'What is the police station name and FIR number for this case?', why: 'Repeated.' },
    { question: 'Has the car been recovered and returned to you?', why: 'Decides what relief to ask for.' },
    { question: 'What outcome do you want: the money back, the car, or punishment?', why: 'Sets the strategy.' },
    { question: 'Did you sign any sale agreement?', why: 'Evidence of the sale.' },
    { question: 'Was anyone with you at the petrol station?', why: 'A witness.' },
  ],
};
