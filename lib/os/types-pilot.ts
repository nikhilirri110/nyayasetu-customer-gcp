// India pilot: what the web screens add on top of the record types in types.ts
// (conversations, client calls and client phone fields live there, as WS1's
// migration 1790002800_india_pilot.js defines them). Here: the extraction as the
// screens read it, the narrative intake reply, and labels.
import type { ClientLanguage, ConversationCandidate, ConversationMatch, SpeakerRole } from './types';
import type { IntakeResult } from '@/components/os/onboarding/intake';

export type {
  ClientCallRecord, ClientCallStatus, ClientLanguage, ConversationAudio, ConversationCandidate, ConversationGap,
  ConversationMatch, ConversationRecord, ConversationSegment, ConversationSpeaker, ConversationStatus, SpeakerRole,
} from './types';

/** conversations.extraction: the intake result plus what a chamber conversation adds. */
export interface ConversationExtraction extends Partial<IntakeResult> {
  court?: string;
  court_code?: 'TSHC' | 'APHC' | 'other' | '';
  case_type?: string;
  case_numbers?: string[];
  cnr?: string;
  counterparty?: string;
  client_name?: string;
  matter_name?: string;
  client_phone?: string;
  client_language?: ClientLanguage;
  /** The words each value outside `fields` came from (client_phone, case_numbers, court, counterparty...), verbatim. */
  quotes?: Record<string, string>;
  /** Near matches when `match` is null (weak, or two matters too close to call). */
  candidates?: ConversationCandidate[];
}

/** POST /api/os/intake/narrative: an intake result plus extras, the matching matter and near candidates. */
export type NarrativeResult = IntakeResult & ConversationExtraction & { match?: ConversationMatch | null };

/** The bar at which Nyaya Setu proposes an existing matter (spec 2.1). */
export const MATCH_THRESHOLD = 0.8;

export const ROLE_LABEL: Record<SpeakerRole, string> = { advocate: 'Advocate', client: 'Client', other: 'Other' };
export const LANGUAGE_LABEL: Record<Exclude<ClientLanguage, ''>, string> = { te: 'Telugu', hi: 'Hindi', en: 'English' };
export const COURT_LABEL: Record<'TSHC' | 'APHC' | 'other', string> = { TSHC: 'Telangana High Court', APHC: 'Andhra Pradesh High Court', other: 'Another court' };
