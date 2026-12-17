import { describe, expect, it } from 'vitest';
import {
  addMonths, caseTypeOf, computeFollowups, computeRemedies, COURT_CALENDARS, courtLevelOf, DISPOSALS, FOLLOWUP_RULES, LIMITATION_RULES,
  LISA_CALC_LABEL, nextOpenDay, remedyDueText, type CourtCalendar, type OutcomeLike,
} from '@/lib/os/limitation-rules';

// The closing rules table (spec section 8) and the pure date maths: which
// remedies fit each disposal and result, the safe date (no copy time) and the
// outer date (copy time excluded, Limitation Act s.12), and the s.4 roll to the
// next day the court is open.
const TSHC_WRIT = { court_code: 'TSHC', case_numbers: ['WP/1234/2026'], matter_type: 'writ' };
const DISTRICT_SUIT = { court_code: 'other', case_numbers: ['OS/55/2024'], matter_type: 'civil suit' };
const DISTRICT_CRIME = { court_code: 'other', case_numbers: ['SC/12/2025'], matter_type: 'criminal' };
const o = (x: Partial<OutcomeLike>): OutcomeLike => ({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-05', ...x });
const rules = (r: { rule: string }[]) => r.map((x) => x.rule).sort();

describe('the rules table', () => {
  it('keeps a source and a verified flag on every rule, and never the em dash', () => {
    for (const r of [...LIMITATION_RULES, ...FOLLOWUP_RULES]) {
      expect(r.source.length, r.id).toBeGreaterThan(5);
      expect(['statute', 'practice', 'verify'], r.id).toContain(r.verified);
      expect(r.flag, r.id).toBeTruthy();
      expect(JSON.stringify(r)).not.toContain(String.fromCharCode(0x2014));
    }
    expect(new Set(LIMITATION_RULES.map((r) => r.id)).size).toBe(LIMITATION_RULES.length);
  });

  it('reads the court level and the kind of case from the matter', () => {
    expect(courtLevelOf(TSHC_WRIT)).toBe('high_court');
    expect(courtLevelOf(DISTRICT_SUIT)).toBe('district');
    expect(courtLevelOf(DISTRICT_SUIT, { court_level: 'sessions' })).toBe('sessions');
    expect(caseTypeOf(TSHC_WRIT)).toBe('writ');
    expect(caseTypeOf({ case_numbers: ['WA/9/2026'] })).toBe('writ_appeal');
    expect(caseTypeOf({ case_numbers: ['CRLP/77/2026'] })).toBe('criminal_petition');
    expect(caseTypeOf({ case_numbers: [] }, { disposal: 'conviction' })).toBe('criminal');
    expect(caseTypeOf(DISTRICT_SUIT)).toBe('civil');
    expect(caseTypeOf(DISTRICT_SUIT, { case_type: 'civil_appeal' })).toBe('civil_appeal');
  });
});

describe('remedies after a loss', () => {
  it('High Court writ dismissed: writ appeal and review, 30 days each, safe and outer dates', () => {
    const r = computeRemedies(TSHC_WRIT, o({}), { applied_on: '2026-10-06', ready_on: '2026-10-20' });
    expect(rules(r)).toEqual(['review', 'writ_appeal']);
    const wa = r.find((x) => x.rule === 'writ_appeal')!;
    expect(wa.safe_date).toBe('2026-11-04');
    expect(wa.copy_days_excluded).toBe(14);
    expect(wa.outer_date).toBe('2026-11-18');
    expect(wa.verified).toBe('verify');
    expect(wa.source).toMatch(/Art\. 117/);
    expect(wa.label).toBe(LISA_CALC_LABEL);
    expect(remedyDueText(wa)).toBe('Safe date 4 Nov 2026; outer date 18 Nov 2026 (14 days of copy time excluded)');
  });

  it('shows no outer date until the copy is ready, and none for a copy applied for too late', () => {
    const none = computeRemedies(TSHC_WRIT, o({}), null).find((x) => x.rule === 'review')!;
    expect(none.outer_date).toBeNull();
    expect(none.copy_note).toMatch(/applied for/);
    const notReady = computeRemedies(TSHC_WRIT, o({}), { applied_on: '2026-10-06' }).find((x) => x.rule === 'review')!;
    expect(notReady.outer_date).toBeNull();
    expect(notReady.copy_note).toMatch(/ready/);
    const late = computeRemedies(TSHC_WRIT, o({}), { applied_on: '2026-11-10', ready_on: '2026-11-20' }).find((x) => x.rule === 'review')!;
    expect(late.outer_date).toBe(late.safe_date);
    expect(late.copy_days_excluded).toBe(0);
    expect(late.copy_note).toMatch(/after the period ran out/);
  });

  it('a copy applied for before the judgment counts only from the judgment', () => {
    const r = computeRemedies(TSHC_WRIT, o({}), { applied_on: '2026-10-01', ready_on: '2026-10-08' }).find((x) => x.rule === 'review')!;
    expect(r.copy_days_excluded).toBe(3);
  });

  it('never moves the safe date later; rolls the outer date off a weekend or a notified holiday, and says the list is incomplete', () => {
    const sat = computeRemedies(TSHC_WRIT, o({ decided_on: '2026-10-08' }), null).find((x) => x.rule === 'review')!;
    expect(sat.safe_date).toBe('2026-11-07');
    expect(sat.safe_rolled_from).toBeUndefined();
    const satCopy = computeRemedies(TSHC_WRIT, o({ decided_on: '2026-10-08' }), { applied_on: '2026-10-08', ready_on: '2026-10-08' }).find((x) => x.rule === 'review')!;
    expect(satCopy.outer_rolled_from).toBe('2026-11-07');
    expect(satCopy.outer_date).toBe('2026-11-09');
    const hol = computeRemedies(TSHC_WRIT, o({ decided_on: '2026-09-21' }), null).find((x) => x.rule === 'review')!;
    expect(hol.safe_date).toBe('2026-10-21');
    expect(hol.calendar).toBe('TSHC');
    expect(hol.calendar_gap).toMatch(/Add holidays/);
    const known: CourtCalendar = { ...COURT_CALENDARS.TSHC, known_through: '2026-12-31' };
    expect(computeRemedies(TSHC_WRIT, o({ decided_on: '2026-09-21' }), null, { calendar: known })[0].calendar_gap).toBeUndefined();
  });

  it('district courts close on Sundays and second Saturdays only', () => {
    const second = computeRemedies(DISTRICT_SUIT, o({ decided_on: '2026-11-12' }), null).find((x) => x.rule === 'civil_first_appeal_district')!;
    expect(second.safe_date).toBe('2026-12-12');
    const first = computeRemedies(DISTRICT_SUIT, o({ decided_on: '2026-10-08' }), null).find((x) => x.rule === 'civil_first_appeal_district')!;
    expect(first.safe_date).toBe('2026-11-07');
    expect(nextOpenDay(COURT_CALENDARS.district, '2027-01-03').date).toBe('2027-01-04');
  });

  it('district civil decree lost: first appeal (District Court or High Court, forum to check) and review', () => {
    const r = computeRemedies(DISTRICT_SUIT, o({ disposal: 'partly_allowed', result: 'partly_won' }), null);
    expect(rules(r)).toEqual(['civil_first_appeal_district', 'civil_first_appeal_hc', 'review']);
    expect(r.find((x) => x.rule === 'civil_first_appeal_hc')!.days).toBe(90);
    expect(r.find((x) => x.rule === 'civil_first_appeal_district')!.note).toMatch(/check the forum/);
  });

  it('first appeal lost in the district court: second appeal to the High Court', () => {
    expect(rules(computeRemedies(DISTRICT_SUIT, o({ case_type: 'civil_appeal' }), null))).toEqual(['review', 'second_appeal_hc']);
  });

  it('writ appeal lost: special leave petition, certificate and review', () => {
    expect(rules(computeRemedies({ court_code: 'APHC', case_numbers: ['WA/3/2026'] }, o({}), null))).toEqual(['review', 'sc_certificate', 'slp']);
  });

  it('dismissed for default: restoration in 30 days with no copy time', () => {
    const r = computeRemedies(TSHC_WRIT, o({ disposal: 'dismissed_for_default', result: 'neither' }), { applied_on: '2026-10-06', ready_on: '2026-10-20' });
    expect(rules(r)).toEqual(['restoration']);
    expect(r[0].outer_date).toBeNull();
    expect(r[0].excludes_copy_time).toBe(false);
    expect(remedyDueText(r[0])).toMatch(/no copy time is excluded/);
  });

  it('abated: set aside the abatement in 60 days; Lok Adalat award: writ, flagged to verify', () => {
    expect(rules(computeRemedies(DISTRICT_SUIT, o({ disposal: 'abated' }), null))).toEqual(['set_aside_abatement']);
    const la = computeRemedies(DISTRICT_SUIT, o({ disposal: 'lok_adalat' }), null);
    expect(rules(la)).toEqual(['lok_adalat_writ']);
    expect(la[0].verified).toBe('verify');
  });

  it('withdrawn, settled and transferred offer no remedy; a win offers none', () => {
    for (const disposal of ['withdrawn', 'settled', 'transferred'] as const) expect(computeRemedies(DISTRICT_SUIT, o({ disposal, result: 'neither' }), null)).toEqual([]);
    expect(computeRemedies(TSHC_WRIT, o({ disposal: 'allowed', result: 'won' }), null)).toEqual([]);
  });

  it('every disposal and result is handled without throwing', () => {
    for (const disposal of DISPOSALS) for (const result of ['won', 'lost', 'partly_won', 'neither'] as const) {
      for (const m of [TSHC_WRIT, DISTRICT_SUIT, DISTRICT_CRIME]) expect(() => computeRemedies(m, o({ disposal, result }), null)).not.toThrow();
    }
  });

  it('nothing is computed without a decision date', () => {
    expect(computeRemedies(TSHC_WRIT, o({ decided_on: '' }), null)).toEqual([]);
    expect(computeRemedies(TSHC_WRIT, o({ decided_on: '2026-02-30' }), null)).toEqual([]);
  });
});

describe('criminal cases', () => {
  it('conviction in a district court: appeal from a Sessions Court (60) or a Magistrate (30), revision, and bail pending appeal today', () => {
    const out = o({ disposal: 'conviction', decided_on: '2026-09-14', our_side: 'accused' });
    const r = computeRemedies(DISTRICT_CRIME, out, null);
    expect(rules(r)).toEqual(['crl_appeal_from_magistrate', 'crl_appeal_from_sessions', 'crl_revision']);
    expect(r.find((x) => x.rule === 'crl_appeal_from_sessions')!.safe_date).toBe('2026-11-13');
    expect(r.find((x) => x.rule === 'crl_appeal_from_magistrate')!.safe_date).toBe('2026-10-14');
    expect(r.find((x) => x.rule === 'crl_revision')!.safe_date).toBe('2026-12-13');
    const f = computeFollowups(DISTRICT_CRIME, out, null);
    expect(f.map((x) => x.kind)).toEqual(['bail_appeal']);
    expect(f[0].due).toBe('2026-09-14');
  });

  it('a known Sessions Court narrows the appeal to the High Court', () => {
    expect(rules(computeRemedies(DISTRICT_CRIME, o({ disposal: 'conviction', court_level: 'sessions' }), null))).toEqual(['crl_appeal_from_sessions', 'crl_revision']);
  });

  it('acquittal lost (complainant): State appeal 90, special leave 60, revision', () => {
    expect(rules(computeRemedies(DISTRICT_CRIME, o({ disposal: 'acquittal', our_side: 'complainant' }), null))).toEqual(['complainant_leave_acquittal', 'crl_revision', 'state_appeal_acquittal']);
  });

  it('acquittal won (accused): sureties and property after the 6 month bond', () => {
    const out = o({ disposal: 'acquittal', result: 'won', decided_on: '2026-10-05' });
    expect(computeRemedies(DISTRICT_CRIME, out, null)).toEqual([]);
    const f = computeFollowups(DISTRICT_CRIME, out, null);
    expect(f.map((x) => x.kind)).toEqual(['sureties']);
    expect(f[0].due).toBe('2027-04-05');
  });

  it('quashing refused in the High Court: special leave petition', () => {
    expect(rules(computeRemedies({ court_code: 'TSHC', case_numbers: ['CRLP/77/2026'] }, o({ disposal: 'dismissed' }), null))).toEqual(['slp']);
  });
});

describe('follow-ups after a win', () => {
  it('writ allowed: caveat, compliance from receipt (2 months), contempt within a year, originals before destruction', () => {
    const out = o({ disposal: 'allowed', result: 'won' });
    const f = computeFollowups(TSHC_WRIT, out, { received_on: '2026-10-10' }, { today: '2026-10-12' });
    expect(f.map((x) => x.kind).sort()).toEqual(['caveat', 'compliance', 'contempt', 'originals']);
    expect(f.find((x) => x.kind === 'compliance')!.due).toBe('2026-12-10');
    expect(f.find((x) => x.kind === 'contempt')!.due).toBe('2027-12-10');
    expect(f.find((x) => x.kind === 'caveat')!.due).toBe('2027-01-03');
    expect(f.find((x) => x.kind === 'originals')!.due).toBe('2028-09-05');
    const noReceipt = computeFollowups(TSHC_WRIT, out, null).find((x) => x.kind === 'compliance')!;
    expect(noReceipt.due).toBe('2026-12-05');
    expect(noReceipt.due_note).toMatch(/received/);
    expect(computeFollowups(TSHC_WRIT, out, null).find((x) => x.kind === 'caveat')!.due).toBeNull();
  });

  it('civil decree won: execution (12 years), caveat, take back the exhibits', () => {
    const f = computeFollowups(DISTRICT_SUIT, o({ disposal: 'allowed', result: 'won' }), null);
    expect(f.map((x) => x.kind).sort()).toEqual(['caveat', 'execution', 'originals']);
    expect(f.find((x) => x.kind === 'execution')!.due).toBe('2038-10-05');
  });

  it('partly won gets both remedies and follow-ups', () => {
    const out = o({ disposal: 'partly_allowed', result: 'partly_won' });
    expect(computeRemedies(DISTRICT_SUIT, out, null).length).toBeGreaterThan(0);
    expect(computeFollowups(DISTRICT_SUIT, out, null).length).toBeGreaterThan(0);
  });

  it('adds calendar months the way the Limitation Act counts them', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
  });
});
