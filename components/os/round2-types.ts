// India pilot round 2: the record shapes the web screens read, as the plan's
// data contracts define them (WS1 migration 1790003000_round2_core.js, WS2
// migration 1790003010_round2_closing_portals.js). Every field is optional
// here: the screens run before and after the migrations land and stay quiet
// when a field or collection is not there yet.
import type { DeadlineRecord, MatterRecord, UserRecord } from '@/lib/os/types';
import type { CauselistItemRecord } from '@/lib/os/causelist';
import type { FollowupKind as ServerFollowupKind } from '@/lib/os/limitation-rules';
import { JOURNEY_KINDS } from '@/lib/os/round2-wire';

export type AdvocateIdKind = 'enrolment' | 'tshc_code' | 'aphc_code' | 'other';
export interface AdvocateId { kind: AdvocateIdKind; label?: string; value: string; norm: string }
export interface PractiseCourt { code: 'TSHC' | 'APHC' | 'district'; district?: string; name: string; primary: boolean }

/** users, with the identity fields round 2 adds. */
export type IdentityUser = UserRecord & {
  advocate_ids?: AdvocateId[] | null;
  courts?: PractiseCourt[] | null;
  portal_mobile?: string;
  causelist_confirmed?: string[] | null;
  causelist_rejected?: string[] | null;
  identity_prompted_at?: string;
};

export type ConfirmAnswer = 'me' | 'not_me' | 'my_case' | 'added';
/** causelist_items, with fuzzy suggestions awaiting the advocate's answer. */
export type SuggestedItem = CauselistItemRecord & {
  suggest?: { user: string; printed: string; score: number }[] | null;
  confirm_state?: Record<string, ConfirmAnswer> | null;
};

export const EVENT_KINDS = JOURNEY_KINDS;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface MatterEventRecord {
  id: string;
  firm?: string;
  matter: string;
  date: string;
  kind: EventKind;
  title: string;
  detail?: string;
  source?: 'lawyer' | 'causelist' | 'court_site' | 'lisa' | 'system';
  status?: 'confirmed' | 'suggested' | 'dismissed';
  actor?: string;
  refs?: Partial<Record<'conversation' | 'client_call' | 'deadline' | 'causelist_item' | 'note' | 'source' | 'hearing_note' | 'browser_task' | 'ack', string>> | null;
  data?: { outcomes?: string[]; next_date?: string; court_hall?: string; item_no?: string; [k: string]: unknown } | null;
  dedupe?: string;
  created?: string;
  updated?: string;
}

export type NoteKind = 'note' | 'hearing' | 'idea';
export interface MatterNoteRecord {
  id: string;
  collectionId?: string;
  collectionName?: string;
  firm?: string;
  matter: string;
  author?: string;
  kind: NoteKind;
  title?: string;
  body?: string;
  files?: string[] | null;
  pinned?: boolean;
  hearing?: string;
  held_on?: string;
  outcomes?: string[] | null;
  next_date?: string;
  deleted_at?: string;
  created: string;
  updated?: string;
}

/** deadlines, with what round 2 adds. */
export type Round2Deadline = Omit<DeadlineRecord, 'origin'> & {
  origin?: DeadlineRecord['origin'] | 'hearing_update' | 'closing';
  outcome?: string[] | null;
  updated_by?: string;
  confirmed?: boolean;
  rule?: string;
};

export type ResultKind = 'won' | 'lost' | 'partly_won' | 'neither';
export interface MatterOutcome { disposal: string; result: ResultKind; decided_on: string; court?: string; bench?: string; our_side?: string; summary?: string; judgment_source?: string; recorded_by?: string; recorded_at?: string }
export interface CertifiedCopy { applied_on?: string; ready_on?: string; received_on?: string }
export interface ClientInstruction { decision: 'appeal' | 'no_appeal' | 'undecided'; on?: string; note?: string; ack?: string }
export type FollowupKind = ServerFollowupKind;
/** matters.followups[]: `deadline` is the deadline record's id, `due` its date (YYYY-MM-DD). */
export interface Followup { kind: FollowupKind; status: 'open' | 'done' | 'dropped'; rule?: string; deadline?: string; due?: string; note?: string }

/** matters, with the closing fields WS2 adds. */
export type ClosingMatter = MatterRecord & {
  outcome?: MatterOutcome | null;
  certified_copy?: CertifiedCopy | null;
  client_instruction?: ClientInstruction | null;
  followups?: Followup[] | null;
  filing_numbers?: { portal: string; number: string; on: string }[] | null;
};

export type AckKind = 'portal_submit' | 'portal_upload' | 'portal_pay' | 'portal_sign' | 'portal_agree' | 'document_out' | 'no_appeal';
export interface AckDocument { name: string; sha256?: string; pages?: number; size?: number; source?: string; url?: string }
export interface AckPayload {
  site?: string;
  action?: string;
  /** The server's shape is [{label, value}] (lib/os/ack-text.ts); `name` and an object are read too. */
  fields?: Record<string, unknown> | { label?: string; name?: string; value: unknown }[] | null;
  documents?: AckDocument[] | null;
  fee?: number | string | { amount: number | string; currency?: string } | null;
  screenshot?: string;
  [k: string]: unknown;
}
export interface AcknowledgementRecord {
  id: string;
  collectionId?: string;
  collectionName?: string;
  firm?: string;
  matter?: string;
  user: string;
  kind: AckKind;
  text: string;
  payload: AckPayload | null;
  payload_hash: string;
  screenshot?: string;
  browser_task?: string;
  device?: string;
  given_at?: string;
  used_at?: string;
  void_reason?: string;
  /** pending: Nyaya Setu's request, waiting for the advocate (engine/src/browse-ack.ts). */
  status: 'pending' | 'given' | 'used' | 'void';
  created: string;
}
