/**
 * Intake summarization content: zod schemas, prompts, and formatting builders.
 * Ported from the former app/api/intake/{summary,transcribe}/route.ts (routes
 * removed in this branch; prompts/schemas now live here).
 * Pure module — no PocketBase, no LLM calls (see intake.ts for those).
 */
import { z } from 'zod';

export type TranscriptSegment = { text: string; timestamp: number; chunkIndex: number };

// ── Schemas ──

// The model supplies only a short verbatim quote from the transcript; the
// worker resolves it to {timestamp, segmentIndex} against the (already
// timestamped) transcript segments (see intake-items.ts resolveCitation).
// Optional everywhere so old summaries and un-citable items still validate.
const citationSchema = z
  .object({
    quote: z.string().describe('The EXACT verbatim words from the transcript that support this item — a short quote (≤25 words), copied character-for-character. Omit if nothing in the transcript directly supports it.'),
  })
  .optional()
  .describe('Verbatim transcript quote backing this item, for traceability');

export const summarySchema = z.object({
  overview: z.string().describe('Detailed 4-6 sentence overview of the intake call: what happened, who is involved, what the client wants, and the core legal situation'),

  clientInfo: z.object({
    name: z.string().optional().describe('Full name of the client'),
    contact: z.string().optional().describe('Phone, email, or address if mentioned'),
    dateOfBirth: z.string().optional().describe('Date of birth if mentioned'),
    occupation: z.string().optional().describe('Job or occupation if mentioned'),
    relationship: z.string().optional().describe('Relationship to other parties involved (spouse, employer, business partner, etc.)'),
    notes: z.string().optional().describe('Any other relevant personal details about the client'),
  }),

  opposingParties: z.array(z.object({
    name: z.string().describe('Name of the opposing party'),
    role: z.string().describe('Their role in the matter (defendant, employer, spouse, landlord, etc.)'),
    details: z.string().optional().describe('Any known details: address, employer, description, behavior'),
    citation: citationSchema,
  })).describe('All opposing parties, suspects, or adverse individuals mentioned'),

  witnesses: z.array(z.object({
    name: z.string().describe('Witness name or description'),
    role: z.string().describe('How they relate to the matter'),
    contact: z.string().optional().describe('Contact info if available'),
    citation: citationSchema,
  })).describe('Any witnesses or third parties who could provide testimony or evidence'),

  facts: z.object({
    timeline: z.array(z.object({
      date: z.string().describe('Date or approximate time period (e.g. "August 8, 2024", "Last month", "2 years ago")'),
      event: z.string().describe('What happened — be specific with names, places, amounts'),
      citation: citationSchema,
    })).describe('Every event mentioned in chronological order — include dates, locations, people, and dollar amounts'),
    keyFacts: z.array(z.string()).describe('Critical facts that establish the legal claim — be thorough and specific, include exact amounts, names, locations, and circumstances'),
    evidence: z.array(z.string()).describe('Any documents, photos, recordings, police reports, medical records, contracts, or physical evidence mentioned or implied'),
    locations: z.array(z.string()).describe('All relevant locations mentioned (addresses, cities, venues, courts)'),
    financials: z.array(z.string()).describe('All monetary amounts mentioned: damages, losses, debts, wages, costs, settlements, insurance, property values'),
  }),

  legalIssues: z.array(z.object({
    issue: z.string().describe('The legal issue or potential claim'),
    basis: z.string().describe('What facts from the transcript support this issue'),
    urgency: z.enum(['high', 'medium', 'low']).describe('How urgent is this issue — high if statute of limitations concern, pending deadline, or immediate harm'),
    citation: citationSchema,
  })).describe('All identified legal issues, potential claims, or causes of action with supporting facts'),

  clientObjectives: z.array(z.string()).describe('What the client explicitly wants to achieve: compensation, criminal prosecution, custody, restraining order, contract enforcement, etc.'),

  missingInformation: z.array(z.object({
    item: z.string().describe('What information is missing'),
    importance: z.enum(['critical', 'important', 'helpful']).describe('How important is this to the case'),
    question: z.string().describe('Specific question to ask the client or action to take to obtain this'),
    citation: citationSchema,
  })).describe('All information gaps that need to be filled — be exhaustive'),

  nextSteps: z.array(z.object({
    action: z.string().describe('What needs to be done'),
    priority: z.enum(['immediate', 'soon', 'later']).describe('When this should be done'),
    assignee: z.enum(['lawyer', 'client', 'staff']).describe('Who should do this'),
    citation: citationSchema,
  })).describe('Concrete next steps — include document collection, filings, research, client follow-ups'),

  riskAssessment: z.object({
    strengths: z.array(z.string()).describe('What facts and circumstances favor the client'),
    weaknesses: z.array(z.string()).describe('What facts, gaps, or circumstances work against the client'),
    overallRisk: z.enum(['low', 'moderate', 'high']).describe('Overall risk level for pursuing this matter'),
    summary: z.string().describe('2-3 sentence assessment of case viability, likely outcomes, and key risks'),
  }),

  deadlines: z.array(z.object({
    deadline: z.string().describe('The deadline or time-sensitive matter'),
    date: z.string().optional().describe('Specific date if known'),
    consequence: z.string().describe('What happens if this deadline is missed'),
    citation: citationSchema,
  })).describe('Any statute of limitations, filing deadlines, court dates, or time-sensitive matters'),
})

export const combinedCaseSummarySchema = z.object({
  overview: z.string().describe('Comprehensive 5-8 sentence narrative combining all sessions: the full picture of the case so far'),
  sessions: z.array(z.object({
    title: z.string(),
    date: z.string(),
    keyContribution: z.string().describe('What new information this session added to the case'),
  })).describe('Summary of what each intake session contributed'),
  clientInfo: z.string().describe('Complete client details merged from all sessions'),
  allParties: z.array(z.string()).describe('All parties mentioned across all sessions with their roles'),
  unifiedTimeline: z.array(z.string()).describe('Single chronological timeline merging events from all sessions — format: "DATE: EVENT (from Session N)"'),
  allKeyFacts: z.array(z.string()).describe('All key facts from all sessions, deduplicated'),
  allEvidence: z.array(z.string()).describe('All evidence mentioned or needed across all sessions'),
  allFinancials: z.array(z.string()).describe('All monetary amounts across all sessions'),
  allLegalIssues: z.array(z.string()).describe('All legal issues identified across sessions with urgency'),
  clientObjectives: z.array(z.string()).describe('Client goals — note if they evolved across sessions'),
  allMissingInfo: z.array(z.string()).describe('Information STILL missing after all sessions (remove items that were answered in later sessions)'),
  resolvedFromPrior: z.array(z.string()).describe('Items that were flagged as missing in earlier sessions but answered in later ones'),
  discrepancies: z.array(z.string()).describe('Any contradictions or inconsistencies between sessions'),
  allDeadlines: z.array(z.string()).describe('All deadlines and time-sensitive matters'),
  riskAssessment: z.string().describe('Updated risk assessment considering all information gathered across sessions'),
  allNextSteps: z.array(z.string()).describe('Prioritized next steps considering all sessions — format: "[PRIORITY] Action (assignee)"'),
})

// ── Prompts ──
export function summaryPrompt(caseType: string, transcript: string): string {
  return `You are a senior legal assistant preparing a comprehensive case intake summary from a recorded client call. This summary will be the primary reference document for the attorney handling the case, and it will feed directly into the firm's case management system.

IMPORTANT: Extract EVERY legally relevant detail from the transcript. Do not summarize loosely — capture specifics: exact names, dates, dollar amounts, locations, relationships, and circumstances. If something is implied but not stated explicitly, note it. If something is ambiguous, capture both interpretations.

Case type: ${caseType || 'General'}

Full transcript of the intake call:
"""
${transcript}
"""

Instructions:
- **Overview**: Write a thorough narrative overview (4-6 sentences) covering who the client is, what happened, who is involved, the current situation, and what they want.
- **Client Info**: Extract all personal details mentioned about the client.
- **Opposing Parties**: List EVERY person or entity on the other side. Include any identifying details.
- **Witnesses**: Anyone who saw, heard, or knows about the events, or who is referenced as having relevant information.
- **Timeline**: Reconstruct events in chronological order. Include approximate dates, exact dates, and "before/after" relationships. Be specific about what happened at each point.
- **Key Facts**: List every fact that matters for building or defending the case. Include amounts, names, locations, and specific circumstances.
- **Evidence**: What documents, records, photos, communications, or physical items exist or should exist? Include things the client mentioned AND things a lawyer would typically want for this type of case.
- **Locations**: All relevant addresses, cities, jurisdictions.
- **Financials**: Every monetary amount: damages, stolen amounts, medical bills, lost wages, property values, debts, insurance coverage.
- **Legal Issues**: Identify all potential causes of action, defenses, and legal theories. For each, cite the specific facts that support it.
- **Client Objectives**: What does the client explicitly want? Compensation? Criminal charges? Custody? A restraining order? Read between the lines if the client's goals are implicit.
- **Missing Information**: Be exhaustive — what does the lawyer still need to know? Provide a specific question for each gap.
- **Next Steps**: Prioritize actions. What needs to happen immediately vs. soon vs. later? Who is responsible?
- **Risk Assessment**: Be honest about strengths AND weaknesses. What are the likely challenges?
- **Deadlines**: Flag any statute of limitations concerns, court dates, or time-sensitive matters based on the case type and facts.
- **Citations**: For every opposing party, witness, timeline event, legal issue, missing-information item, next step, and deadline, include a "citation" with the EXACT verbatim words from the transcript that support it — copied character-for-character (≤25 words). This lets the attorney click through to the source. If nothing in the transcript directly supports an item (e.g. it's a standard next step you inferred), omit the citation for that item.

Generate the most thorough, detailed, and actionable intake summary possible. This is the foundation of the entire case file.`;
}

export function mergePrompt(caseType: string, sessionCount: number, sessionBlocks: string[]): string {
  return `You are a senior legal assistant. Below are summaries from ${sessionCount} separate intake sessions for the same case. Your job is to merge them into ONE unified, comprehensive case summary.

IMPORTANT RULES:
- COMBINE all information — do not lose any detail from any session
- DEDUPLICATE: if the same fact appears in multiple sessions, include it once but note if details differ between sessions
- RESOLVE CONFLICTS: if sessions contradict each other, note both versions and flag the discrepancy
- NEW INFORMATION: highlight any new facts, parties, or details that emerged in later sessions
- TIMELINE: merge all events into a single chronological timeline
- Track which session each piece of information came from (session number/title)

Case type: ${caseType || 'General'}

${sessionBlocks.join('\n\n')}

Produce a single unified case summary that gives the attorney a complete picture of everything learned across all intake sessions.`;
}

// The audio-transcription instruction text — ported from the former
// app/api/intake/transcribe/route.ts (routes removed in this branch;
// prompts/schemas now live here).
export const TRANSCRIBE_PROMPT = `Transcribe this audio recording completely and accurately. This is a legal intake session recording.

Instructions:
- Transcribe every word spoken, including filler words (um, uh) if they are frequent
- Identify different speakers if possible (e.g., "Lawyer:", "Client:")
- Preserve the natural flow and structure of the conversation
- Include timestamps approximately every 30-60 seconds in the format [MM:SS]
- If any part is unclear, mark it as [inaudible] rather than guessing
- Do not summarize — provide a full verbatim transcription

Output the complete transcription as plain text.`;

// ── Builders ──

export function buildNextSteps(nextSteps: Array<{ action: string; priority: string; assignee: string }>): string {
  return nextSteps
    .sort((a, b) => {
      const order: Record<string, number> = { immediate: 0, soon: 1, later: 2 }
      return (order[a.priority] ?? 2) - (order[b.priority] ?? 2)
    })
    .map(s => `[${s.priority.toUpperCase()}] ${s.action} (${s.assignee})`)
    .join('\n')
}

export function buildCaseSummary(summary: z.infer<typeof summarySchema>, title?: string, created?: string): string {
  const sections: string[] = []

  const header = title
    ? `INTAKE SUMMARY — "${title}" (${created ? new Date(created).toLocaleDateString() : 'Unknown date'})`
    : 'INTAKE SUMMARY'
  sections.push(`${header}\n${summary.overview}`)

  if (summary.clientInfo.name) {
    const client = [
      summary.clientInfo.name,
      summary.clientInfo.contact,
      summary.clientInfo.dateOfBirth ? `DOB: ${summary.clientInfo.dateOfBirth}` : null,
      summary.clientInfo.occupation ? `Occupation: ${summary.clientInfo.occupation}` : null,
      summary.clientInfo.relationship ? `Relationship: ${summary.clientInfo.relationship}` : null,
      summary.clientInfo.notes,
    ].filter(Boolean).join(' | ')
    sections.push(`CLIENT: ${client}`)
  }

  if (summary.opposingParties.length > 0) {
    sections.push(`OPPOSING PARTIES:\n${summary.opposingParties.map(p => `- ${p.name} (${p.role})${p.details ? ': ' + p.details : ''}`).join('\n')}`)
  }

  if (summary.witnesses.length > 0) {
    sections.push(`WITNESSES:\n${summary.witnesses.map(w => `- ${w.name} (${w.role})${w.contact ? ' — ' + w.contact : ''}`).join('\n')}`)
  }

  if (summary.facts.timeline.length > 0) {
    sections.push(`TIMELINE:\n${summary.facts.timeline.map(t => `- ${t.date}: ${t.event}`).join('\n')}`)
  }

  if (summary.facts.keyFacts.length > 0) {
    sections.push(`KEY FACTS:\n${summary.facts.keyFacts.map(f => `- ${f}`).join('\n')}`)
  }

  if (summary.facts.evidence.length > 0) {
    sections.push(`EVIDENCE:\n${summary.facts.evidence.map(e => `- ${e}`).join('\n')}`)
  }

  if (summary.facts.financials.length > 0) {
    sections.push(`FINANCIALS:\n${summary.facts.financials.map(f => `- ${f}`).join('\n')}`)
  }

  if (summary.legalIssues.length > 0) {
    sections.push(`LEGAL ISSUES:\n${summary.legalIssues.map(i => `- [${i.urgency.toUpperCase()}] ${i.issue}: ${i.basis}`).join('\n')}`)
  }

  if (summary.clientObjectives.length > 0) {
    sections.push(`CLIENT OBJECTIVES:\n${summary.clientObjectives.map(o => `- ${o}`).join('\n')}`)
  }

  if (summary.missingInformation.length > 0) {
    sections.push(`MISSING INFORMATION:\n${summary.missingInformation.map(m => `- [${m.importance.toUpperCase()}] ${m.item} → ${m.question}`).join('\n')}`)
  }

  if (summary.deadlines.length > 0) {
    sections.push(`DEADLINES:\n${summary.deadlines.map(d => `- ${d.deadline}${d.date ? ' (' + d.date + ')' : ''}: ${d.consequence}`).join('\n')}`)
  }

  sections.push(`RISK ASSESSMENT [${summary.riskAssessment.overallRisk.toUpperCase()}]:\n${summary.riskAssessment.summary}\nStrengths: ${summary.riskAssessment.strengths.join('; ')}\nWeaknesses: ${summary.riskAssessment.weaknesses.join('; ')}`)

  return sections.join('\n\n')
}

export function parseTranscriptIntoSegments(text: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []

  // Split by timestamp markers like [00:30], [01:15], etc.
  const timestampRegex = /\[(\d{1,2}):(\d{2})\]/g
  const parts = text.split(timestampRegex)

  if (parts.length <= 1) {
    // No timestamps found — split by paragraphs
    const paragraphs = text.split(/\n\n+/).filter(p => p.trim())
    return paragraphs.map((p, i) => ({
      text: p.trim(),
      timestamp: 0,
      chunkIndex: i,
    }))
  }

  // parts[0] is text before first timestamp, then [minutes, seconds, text] repeating
  let chunkIndex = 0
  if (parts[0].trim()) {
    segments.push({ text: parts[0].trim(), timestamp: 0, chunkIndex: chunkIndex++ })
  }

  for (let i = 1; i < parts.length - 2; i += 3) {
    const minutes = parseInt(parts[i], 10)
    const seconds = parseInt(parts[i + 1], 10)
    const segText = parts[i + 2]?.trim()
    if (segText) {
      segments.push({
        text: segText,
        timestamp: minutes * 60 + seconds,
        chunkIndex: chunkIndex++,
      })
    }
  }

  return segments.length > 0 ? segments : [{ text: text.trim(), timestamp: 0, chunkIndex: 0 }]
}
