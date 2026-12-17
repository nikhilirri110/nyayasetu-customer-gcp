// Fields the listening feedback round adds to `conversations` (contract of
// 2026-10-19). The backend owns lib/os/types.ts; these web-side shapes are
// structurally the same and can be folded into it once both land.
import type { ConversationRecord, ConversationSpeaker } from '@/lib/os/types-pilot';

export type ProgressStage = 'sending' | 'transcribing' | 'understanding' | 'matching' | 'gaps' | 'done' | 'failed';

export interface ConversationProgress {
  stage: ProgressStage;
  /** 0..100 */
  pct: number;
  eta_seconds: number | null;
  /** ISO time the server wrote this stage. */
  updated: string;
}

export type SuggestionState = 'open' | 'asked' | 'dismissed';

export interface Suggestion { id: string; question: string; why: string; state: SuggestionState }

export interface SpeakerInfo extends ConversationSpeaker {
  /** 0..1; a name is shown only at 0.8 or above (or when the lawyer typed it). */
  name_confidence?: number;
  /** True after a manual relabel or rename: Nyaya Setu keeps role and name as set. */
  edited?: boolean;
}

export type ListeningConversation = Omit<ConversationRecord, 'speakers'> & {
  speakers: SpeakerInfo[] | null;
  discarded_at?: string;
  discarded_by?: string;
  prev_status?: string;
  progress?: ConversationProgress | null;
  suggestions?: Suggestion[] | null;
};
