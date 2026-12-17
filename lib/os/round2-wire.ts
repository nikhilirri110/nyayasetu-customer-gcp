// The wire values of India pilot round 2, defined once (pure: safe for any
// page to import). The server routes validate against these lists, the web
// screens import them, and the phone app mirrors them as constants:
// os-mobile/test/fixtures/round2_wire.json is generated from ROUND2_WIRE
// (`UPDATE_WIRE=1 npx vitest run __tests__/round2-wire.test.ts`), the app's
// test checks the fixture still matches, and the phone's own test
// (os-mobile/test/round2_wire_test.dart) checks its constants against it.
import { DISPOSAL_LABELS, DISPOSALS, FOLLOWUP_KINDS, RESULTS } from './limitation-rules';
import { PORTALS } from './portals';
import { ACK_KINDS } from './ack-text';
import { ADVOCATE_ID_KINDS } from './identity';

/** What happened at a hearing: the chips on the hearing update screen (spec 6), in the order offered. */
export const HEARING_OUTCOMES = [
  { id: 'adjourned', label: 'Adjourned' },
  { id: 'part_heard', label: 'Heard (part-heard)' },
  { id: 'reserved', label: 'Reserved for orders' },
  { id: 'interim_granted', label: 'Interim order granted' },
  { id: 'interim_refused', label: 'Interim order refused' },
  { id: 'notice_issued', label: 'Notice issued' },
  { id: 'counter_filed', label: 'Counter / reply filed' },
  { id: 'final_hearing', label: 'Listed for final hearing' },
  { id: 'disposed', label: 'Disposed / judgment' },
  { id: 'not_reached', label: 'Not reached' },
  { id: 'other', label: 'Other' },
] as const;
export type HearingOutcome = (typeof HEARING_OUTCOMES)[number]['id'];
export const HEARING_OUTCOME_IDS = HEARING_OUTCOMES.map((o) => o.id) as HearingOutcome[];

/** The side the firm was on (matters.outcome.our_side, spec 8). "Respondent" covers a respondent in an appeal too. */
export const OUR_SIDES = [
  { id: 'petitioner', label: 'Petitioner' },
  { id: 'respondent', label: 'Respondent' },
  { id: 'appellant', label: 'Appellant' },
  { id: 'plaintiff', label: 'Plaintiff' },
  { id: 'defendant', label: 'Defendant' },
  { id: 'accused', label: 'Accused' },
  { id: 'complainant', label: 'Complainant' },
] as const;
export type OurSide = (typeof OUR_SIDES)[number]['id'];
export const OUR_SIDE_IDS = OUR_SIDES.map((s) => s.id) as OurSide[];

export const CLIENT_DECISIONS = ['appeal', 'no_appeal', 'undecided'] as const;
export const FOLLOWUP_STATUSES = ['open', 'done', 'dropped'] as const;
export const FOLLOWUP_ACTIONS = ['open', 'done', 'drop'] as const;

/** matter_events (migration 1790003000). */
export const JOURNEY_KINDS = ['opened', 'intake', 'conversation', 'client_call', 'filing', 'hearing_listed', 'hearing_outcome', 'next_date', 'adjourned_suggested', 'order', 'judgment', 'deadline_set', 'closed', 'reopened', 'note', 'portal', 'other'] as const;
/** What an advocate may add by hand (a suggestion is Nyaya Setu's, never typed in). */
export const MANUAL_JOURNEY_KINDS = JOURNEY_KINDS.filter((k) => k !== 'adjourned_suggested');
export const JOURNEY_SOURCES = ['lawyer', 'causelist', 'court_site', 'lisa', 'system'] as const;
export const JOURNEY_STATUSES = ['confirmed', 'suggested', 'dismissed'] as const;
/** POST /api/os/matters/:id/events/:eid; `edit` takes date, title, detail and data (never the kind). */
export const JOURNEY_ACTIONS = ['confirm', 'dismiss', 'edit'] as const;

/** matter_notes (migration 1790003000). */
export const NOTE_KINDS = ['note', 'hearing', 'idea'] as const;
/** POST /api/os/matters/:id/notes/:nid. */
export const NOTE_ACTIONS = ['update', 'pin', 'unpin', 'delete'] as const;

/** POST /api/os/causelist/confirm `answer`, and what each leaves in causelist_items.confirm_state. */
export const CAUSELIST_ANSWERS = ['me', 'not_me', 'my_case', 'add_to'] as const;
export const CAUSELIST_CONFIRM_STATES = ['me', 'not_me', 'my_case', 'added'] as const;

/** users.courts[].code (POST /api/os/profile/identity). */
export const PRACTICE_COURT_CODES = ['TSHC', 'APHC', 'district'] as const;

export const ACK_STATUSES = ['pending', 'given', 'used', 'void'] as const;

/** POST /api/os/matters/:id/portal `action`. */
export const PORTAL_ACTIONS = ['status', 'file'] as const;

/** Deadline origins round 2 adds. */
export const ROUND2_DEADLINE_ORIGINS = ['hearing_update', 'closing'] as const;

/** Push kinds round 2 adds (engine/src/workflow/push.ts). */
export const ROUND2_PUSH_KINDS = ['hearing_update', 'causelist_confirm', 'ack_needed', 'closing_followup'] as const;

/** Every round 2 wire value, in one object (the phone's fixture is this, as JSON). */
export const ROUND2_WIRE = {
  hearing_outcomes: HEARING_OUTCOME_IDS,
  disposals: [...DISPOSALS],
  disposal_labels: DISPOSAL_LABELS,
  results: [...RESULTS],
  our_sides: OUR_SIDE_IDS,
  client_decisions: [...CLIENT_DECISIONS],
  followup_kinds: [...FOLLOWUP_KINDS],
  followup_statuses: [...FOLLOWUP_STATUSES],
  followup_actions: [...FOLLOWUP_ACTIONS],
  journey_kinds: [...JOURNEY_KINDS],
  journey_manual_kinds: [...MANUAL_JOURNEY_KINDS],
  journey_sources: [...JOURNEY_SOURCES],
  journey_statuses: [...JOURNEY_STATUSES],
  journey_actions: [...JOURNEY_ACTIONS],
  note_kinds: [...NOTE_KINDS],
  note_actions: [...NOTE_ACTIONS],
  causelist_answers: [...CAUSELIST_ANSWERS],
  causelist_confirm_states: [...CAUSELIST_CONFIRM_STATES],
  advocate_id_kinds: [...ADVOCATE_ID_KINDS],
  practice_court_codes: [...PRACTICE_COURT_CODES],
  ack_kinds: [...ACK_KINDS],
  ack_statuses: [...ACK_STATUSES],
  portal_ids: PORTALS.map((p) => p.id),
  portal_actions: [...PORTAL_ACTIONS],
  deadline_origins: [...ROUND2_DEADLINE_ORIGINS],
  push_kinds: [...ROUND2_PUSH_KINDS],
};
