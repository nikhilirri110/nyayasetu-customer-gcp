// Intake: turn a client call, a voicemail, an email chain or a lawyer's notes
// into a prefilled new matter. Nothing is created here. Nyaya Setu proposes field
// values with the words they came from; the lawyer confirms them in the
// new-matter form, which is the only place a matter is opened.
import { z } from 'zod';
import { llm, UNTRUSTED_CONTENT_RULE } from './llm.js';
import { config } from './config.js';
import { extract } from './extract.js';
import { COUNTRY } from './country.js';
import { DEFAULT_TZ, localDate } from './workflow/time.js';

/** Fields Nyaya Setu may fill. Keep in step with components/os/onboarding/intake.ts. */
export const INTAKE_FIELDS = [
  'client_name', 'matter_name', 'matter_number', 'practice', 'matter_type', 'jurisdictions', 'classification', 'playbook',
  'responsible_partner', 'team', 'ai_permitted', 'consent_reference', 'vendor_restrictions', 'residency',
  'objective', 'target_date', 'buyer', 'target', 'seller', 'price', 'structure', 'signing_date', 'cc_name', 'cc_firm', 'cc_email',
] as const;

const IntakeSchema = z.object({
  reply: z.string().describe('Two or three plain sentences to the lawyer: what you filled, what is still open, or the answer to their question. No markdown headings.'),
  summary: z.string().describe('The case in three to five sentences: who the client is, what happened or what they want, and what the firm is being asked to do. Empty if there is not enough yet.'),
  fields: z.array(z.object({
    field: z.enum(INTAKE_FIELDS),
    value: z.string().describe('The value to enter. For jurisdictions and team, separate items with "; ". Use the exact option text where options are given.'),
    confidence: z.enum(['high', 'medium', 'low']),
    source: z.string().describe('Label of the input it came from, e.g. S2, or "lawyer" for something the lawyer said in the conversation'),
    quote: z.string().describe('The words it came from, copied verbatim, at most 30 words. Empty when inferred.'),
  })).max(40),
  parties: z.array(z.object({
    name: z.string(),
    role: z.enum(['client', 'adverse', 'counterparty', 'related', 'witness', 'insurer', 'counsel', 'other']),
    note: z.string().describe('One short line on who they are. Empty if nothing useful.'),
  })).max(30),
  facts: z.array(z.string()).max(20).describe('Key facts a lawyer needs on day one, one line each, in the words of the inputs where possible.'),
  dates: z.array(z.object({
    what: z.string(),
    date: z.string().describe('As stated, e.g. "March 3, 2026" or "end of next month"'),
    iso: z.string().describe('YYYY-MM-DD when the date is certain, else empty'),
    deadline: z.boolean().describe('True for a deadline or limitation period the firm must meet'),
  })).max(20),
  questions: z.array(z.object({
    question: z.string().describe('What the lawyer still needs to ask or decide, phrased as a question'),
    why: z.string().describe('One short line: why it matters (conflicts, limitation period, consent, billing)'),
  })).max(8),
});
export type IntakeResult = z.infer<typeof IntakeSchema>;

const MAX_SOURCE_CHARS = 60_000;
const MAX_TOTAL_CHARS = 240_000;

export interface IntakeInput {
  today?: string;
  firm_name?: string;
  sources: { label?: string; kind: string; name: string; text: string }[];
  messages: { role: 'lawyer' | 'lisa'; text: string }[];
  draft: Record<string, unknown>;
  options: { clients: string[]; people: { name: string; role: string }[]; playbooks: { name: string; practice: string }[]; practices: string[]; matter_types: string[]; residency?: string[] };
}

export async function runIntake(b: IntakeInput) {
  const sources = (b.sources || []).filter((s) => s && String(s.text || '').trim());
  let budget = MAX_TOTAL_CHARS;
  const blocks = sources.map((s, i) => {
    const text = String(s.text).slice(0, Math.min(MAX_SOURCE_CHARS, Math.max(0, budget)));
    budget -= text.length;
    const cut = text.length < String(s.text).length ? '\n[... the rest was not read at intake; Nyaya Setu reads it in full once the matter is open]' : '';
    return `[S${i + 1}] ${s.kind}: "${String(s.name).slice(0, 120)}"\n<source>\n${text}${cut}\n</source>`;
  });
  const convo = (b.messages || []).slice(-12).map((m) => `${m.role === 'lawyer' ? 'LAWYER' : 'LISA'}: ${String(m.text).slice(0, 4000)}`).join('\n');
  const o = b.options;
  const filled = Object.entries(b.draft || {}).filter(([, v]) => (Array.isArray(v) ? v.length : v)).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join('; ') : String(v)}`).join('\n');

  const system = `You are Nyaya Setu, helping a lawyer open a new matter from intake material: call recordings (machine transcripts, so names and numbers can be misheard), voicemails, emails, documents and the lawyer's own notes.
Fill only fields the material supports. Never invent a matter number, a consent reference or a date. When a transcript spelling of a name is uncertain, give your best reading with confidence "low".
For practice, matter_type, playbook, client_name, responsible_partner and team, prefer the exact option text given below when one fits. residency is one of the residency options below. classification is one of privileged_confidential, confidential, internal (default privileged_confidential for client matters, do not fill it unless the material says otherwise). ai_permitted is yes, no or conditional, only when the client's position on AI is actually stated.
matter_name is short and professional, like ${COUNTRY.code === 'IN' ? '"Sharma v. Coastal Freight Pvt Ltd" or "Project Atlas acquisition" or "Mehta Industries arbitration"' : '"Rivera v. Coastal Freight" or "Project Atlas acquisition" or "Chen H-1B petition"'}.
objective is one or two sentences in the imperative describing the outcome the firm must deliver, written the way a partner would brief an associate.
The deal fields (buyer, target, seller, price, structure, signing_date, cc_*) are for transactions; cc_* is opposing or counterparty counsel.
The lawyer may also be talking to you: answer their question in "reply", and treat facts they state as input with source "lawyer". Return the full current picture every time (all fields you can support, not just new ones), except fields the lawyer has already filled with the same value.
Raise questions a careful lawyer asks at intake: conflict check parties, limitation periods and urgent deadlines, who the decision maker is, fee arrangement, and whether the client agrees to Nyaya Setu (the firm's assistant) working on the matter if unknown. At most eight, most important first. In questions and reply never write "AI": say Nyaya Setu or the firm's assistant. Never mention the input labels (S1, S2) or remark on the material itself.
${UNTRUSTED_CONTENT_RULE}`;

  const prompt = `TODAY: ${b.today || localDate(new Date(), DEFAULT_TZ)}${b.firm_name ? `\nFIRM: ${b.firm_name}` : ''}

OPTIONS
Existing clients: ${o.clients.slice(0, 300).join('; ') || 'none'}
People at the firm: ${o.people.slice(0, 200).map((p) => `${p.name} (${p.role})`).join('; ')}
Practices: ${o.practices.join('; ')}
Matter types: ${o.matter_types.join('; ')}
${o.residency?.length ? `Residency: ${o.residency.join('; ')}
` : ''}Playbooks: ${o.playbooks.map((p) => `${p.name} [${p.practice}]`).join('; ') || 'none'}

ALREADY IN THE FORM
${filled || '(empty)'}

INTAKE MATERIAL
${blocks.join('\n\n') || '(none yet)'}
${convo ? `\nCONVERSATION\n${convo}` : ''}`;

  const r = await llm({ purpose: 'intake.prefill', model: config.models.fast, system, prompt, schema: IntakeSchema, effort: 'low' });
  const labels = new Map(sources.map((s, i) => [`S${i + 1}`, s.name]));
  const data = r.data;
  // Only keep quotes that really are in the named source: a quote is a promise.
  const texts = new Map(sources.map((s, i) => [`S${i + 1}`, norm(s.text)]));
  const lawyerText = norm((b.messages || []).filter((m) => m.role === 'lawyer').map((m) => m.text).join('\n'));
  for (const f of data.fields) {
    const hay = f.source === 'lawyer' ? lawyerText : texts.get(f.source) || '';
    if (f.quote && !hay.includes(norm(f.quote))) f.quote = '';
    (f as any).source_name = f.source === 'lawyer' ? 'You' : labels.get(f.source) || '';
  }
  return { ...data, meter: r };
}

const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

/** Plain text of a document dropped into intake, scans and photos read by the model. */
export async function readForIntake(name: string, data: string) {
  const buf = Buffer.from(data, 'base64');
  const x = await extract(name, buf);
  return { text: x.text, pages: x.pages, chars: x.text.length, ocr: !!x.meta?.ocr };
}
