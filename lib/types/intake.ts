export interface TranscriptSegment {
  text: string
  timestamp: number
  chunkIndex: number
  duration?: number
}

export type CardType = 'missing_info' | 'legal_issue' | 'follow_up' | 'red_flag'

export interface SuggestionCard {
  id: string
  type: CardType
  title: string
  body: string
  status: 'active' | 'dismissed'
  createdAt: string
  dismissedAt?: string
}

/** A verbatim transcript quote backing a summary item, resolved to its
 *  segment (timestamp in seconds + index) by the worker. Optional throughout
 *  — old summaries and un-citable items carry no citation. */
export interface Citation {
  quote: string
  timestamp?: number
  segmentIndex?: number
}

export interface StructuredSummary {
  overview: string
  clientInfo: {
    name?: string
    contact?: string
    dateOfBirth?: string
    occupation?: string
    relationship?: string
    notes?: string
  }
  opposingParties: {
    name: string
    role: string
    details?: string
    citation?: Citation
  }[]
  witnesses: {
    name: string
    role: string
    contact?: string
    citation?: Citation
  }[]
  facts: {
    timeline: { date: string; event: string; citation?: Citation }[]
    keyFacts: string[]
    evidence: string[]
    locations: string[]
    financials: string[]
  }
  legalIssues: {
    issue: string
    basis: string
    urgency: 'high' | 'medium' | 'low'
    citation?: Citation
  }[]
  clientObjectives: string[]
  missingInformation: {
    item: string
    importance: 'critical' | 'important' | 'helpful'
    question: string
    citation?: Citation
  }[]
  nextSteps: {
    action: string
    priority: 'immediate' | 'soon' | 'later'
    assignee: 'lawyer' | 'client' | 'staff'
    citation?: Citation
  }[]
  riskAssessment: {
    strengths: string[]
    weaknesses: string[]
    overallRisk: 'low' | 'moderate' | 'high'
    summary: string
  }
  deadlines: {
    deadline: string
    date?: string
    consequence: string
    citation?: Citation
  }[]
}

export type IntakeItemType = 'deadline' | 'task' | 'follow_up' | 'party'

export interface IntakeItem {
  id: string
  sessionId: string
  caseId: string
  userId: string
  type: IntakeItemType
  title: string
  detail: string
  status: 'open' | 'done'
  dueDate: string
  citation: Citation | null
  order: number
  created: string
  updated: string
}

export const INTAKE_ITEM_GROUPS: { type: IntakeItemType; label: string }[] = [
  { type: 'deadline', label: 'Deadlines' },
  { type: 'follow_up', label: 'Follow-ups & Missing Info' },
  { type: 'task', label: 'Next Steps' },
  { type: 'party', label: 'Parties & Witnesses' },
]

export type IntakeSessionStatus = 'recording' | 'processing' | 'completed' | 'error'

export type IntakeSourceType = 'recording' | 'audio_upload' | 'text' | 'document'

export interface IntakeSession {
  id: string
  caseId: string
  userId: string
  title: string
  status: IntakeSessionStatus
  sourceType: IntakeSourceType
  transcript: TranscriptSegment[]
  cards: SuggestionCard[]
  summary: StructuredSummary | null
  audioFile: string
  duration: number
  metadata: Record<string, unknown>
  created: string
  updated: string
}

export const CARD_TYPE_CONFIG: Record<CardType, { label: string; color: string; bgColor: string; borderColor: string }> = {
  missing_info: { label: 'Missing Info', color: 'text-blue-700 dark:text-blue-400', bgColor: 'bg-blue-50 dark:bg-blue-950/40', borderColor: 'border-blue-200 dark:border-blue-800' },
  legal_issue: { label: 'Legal Issue', color: 'text-amber-700 dark:text-amber-400', bgColor: 'bg-amber-50 dark:bg-amber-950/40', borderColor: 'border-amber-200 dark:border-amber-800' },
  follow_up: { label: 'Follow Up', color: 'text-green-700 dark:text-green-400', bgColor: 'bg-green-50 dark:bg-green-950/40', borderColor: 'border-green-200 dark:border-green-800' },
  red_flag: { label: 'Red Flag', color: 'text-red-700 dark:text-red-400', bgColor: 'bg-red-50 dark:bg-red-950/40', borderColor: 'border-red-200 dark:border-red-800' },
}
