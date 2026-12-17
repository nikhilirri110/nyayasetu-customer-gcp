import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

/// How the court disposed of the case (`matters.outcome.disposal`). The
/// server's list (`lib/os/limitation-rules.ts` DISPOSALS), checked against
/// `test/fixtures/round2_wire.json`.
enum Disposal implements WireEnum {
  allowed('allowed', 'Allowed'),
  partlyAllowed('partly_allowed', 'Partly allowed'),
  dismissed('dismissed', 'Dismissed'),
  dismissedForDefault('dismissed_for_default', 'Dismissed for default'),
  withdrawn('withdrawn', 'Withdrawn'),
  settled('settled', 'Settled or compromised'),
  lokAdalat('lok_adalat', 'Lok Adalat award'),
  withDirections('disposed_with_directions', 'Disposed of with directions'),
  acquittal('acquittal', 'Acquittal'),
  conviction('conviction', 'Conviction'),
  discharge('discharge', 'Discharge'),
  quashed('quashed', 'Quashed'),
  abated('abated', 'Abated'),
  transferred('transferred', 'Transferred'),
  unknown('', '');

  const Disposal(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static Disposal fromWire(Object? raw) => wireEnum(values, raw, unknown);

  static List<Disposal> get choices => [for (final d in values) if (d != unknown) d];
}

/// The result from the client's point of view (`matters.outcome.result`).
enum CaseResult implements WireEnum {
  won('won', 'Won'),
  lost('lost', 'Lost'),
  partlyWon('partly_won', 'Partly won'),
  neither('neither', 'Neither'),
  unknown('', '');

  const CaseResult(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static CaseResult fromWire(Object? raw) => wireEnum(values, raw, unknown);

  static const choices = [won, lost, partlyWon, neither];

  /// Lost, in whole or in part: remedies are offered.
  bool get offersRemedies => this == lost || this == partlyWon;

  /// Won, in whole or in part: follow-ups are offered.
  bool get offersFollowups => this == won || this == partlyWon;
}

/// The side the firm was on (`matters.outcome.our_side`).
enum OurSide implements WireEnum {
  petitioner('petitioner', 'Petitioner'),
  respondent('respondent', 'Respondent'),
  appellant('appellant', 'Appellant'),
  plaintiff('plaintiff', 'Plaintiff'),
  defendant('defendant', 'Defendant'),
  accused('accused', 'Accused'),
  complainant('complainant', 'Complainant'),
  unknown('', '');

  const OurSide(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static OurSide fromWire(Object? raw) => wireEnum(values, raw, unknown);

  static List<OurSide> get choices => [for (final s in values) if (s != unknown) s];
}

/// The final result recorded on a matter.
@immutable
class MatterOutcome {
  const MatterOutcome({
    this.disposal = Disposal.unknown,
    this.result = CaseResult.unknown,
    this.decidedOn,
    this.court = '',
    this.bench = '',
    this.ourSide = OurSide.unknown,
    this.summary = '',
    this.judgmentSource = '',
    this.recordedBy = '',
    this.recordedAt,
  });

  factory MatterOutcome.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return MatterOutcome(
      disposal: Disposal.fromWire(f.data['disposal']),
      result: CaseResult.fromWire(f.data['result']),
      decidedOn: CalendarDay.tryParse(f.data['decided_on']),
      court: f.str('court'),
      bench: f.str('bench'),
      ourSide: OurSide.fromWire(f.data['our_side']),
      summary: f.str('summary'),
      judgmentSource: f.str('judgment_source'),
      recordedBy: f.str('recorded_by'),
      recordedAt: f.date('recorded_at'),
    );
  }

  final Disposal disposal;
  final CaseResult result;
  final CalendarDay? decidedOn;
  final String court;
  final String bench;
  final OurSide ourSide;
  final String summary;
  final String judgmentSource;
  final String recordedBy;
  final DateTime? recordedAt;

  bool get recorded => disposal != Disposal.unknown || result != CaseResult.unknown;
}

/// The certified copy of the judgment: applied, ready, received.
@immutable
class CertifiedCopy {
  const CertifiedCopy({this.appliedOn, this.readyOn, this.receivedOn});

  factory CertifiedCopy.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return CertifiedCopy(
      appliedOn: CalendarDay.tryParse(f.data['applied_on']),
      readyOn: CalendarDay.tryParse(f.data['ready_on']),
      receivedOn: CalendarDay.tryParse(f.data['received_on']),
    );
  }

  final CalendarDay? appliedOn;
  final CalendarDay? readyOn;
  final CalendarDay? receivedOn;
}

/// The client's instruction after a loss.
enum ClientDecision implements WireEnum {
  appeal('appeal', 'Appeal'),
  noAppeal('no_appeal', 'Do not appeal'),
  undecided('undecided', 'Undecided'),
  unknown('', '');

  const ClientDecision(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static ClientDecision fromWire(Object? raw) => wireEnum(values, raw, unknown);

  static const choices = [appeal, noAppeal, undecided];
}

@immutable
class ClientInstruction {
  const ClientInstruction({this.decision = ClientDecision.unknown, this.on, this.note = '', this.ack = ''});

  factory ClientInstruction.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return ClientInstruction(decision: ClientDecision.fromWire(f.data['decision']), on: CalendarDay.tryParse(f.data['on']), note: f.str('note'), ack: f.str('ack'));
  }

  final ClientDecision decision;
  final CalendarDay? on;
  final String note;
  final String ack;
}

/// A follow-up after a decision (`matters.followups[].kind`).
enum FollowupKind implements WireEnum {
  caveat('caveat', 'Caveat against their appeal', 'Valid for 90 days from lodging. Lisa reminds you to renew it.'),
  compliance('compliance', 'Government compliance watch', 'Two months from receipt of the order unless the order says otherwise.'),
  contempt('contempt', 'Contempt if not complied with', 'Within one year of the date for compliance.'),
  execution('execution', 'Execution of the decree and costs', '12 years; 3 years for a mandatory injunction.'),
  originals('originals', 'Collect the original documents', 'Before the records are destroyed, about 2 years after disposal for writ papers.'),
  bailAppeal('bail_appeal', 'Bail pending appeal and suspension of sentence', 'Apply the same day as the conviction.'),
  sureties('sureties', 'Release of sureties, passport and property', 'After an acquittal or discharge: discharge the bond and sureties, refund the cash surety, return the passport and release seized property.'),
  unknown('', 'Follow-up', '');

  const FollowupKind(this.wire, this.label, this.detail);

  @override
  final String wire;
  final String label;
  final String detail;

  static FollowupKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum FollowupStatus implements WireEnum {
  open('open'),
  done('done'),
  dropped('dropped'),
  unknown('');

  const FollowupStatus(this.wire);

  @override
  final String wire;

  static FollowupStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

@immutable
class Followup {
  const Followup({required this.kind, this.status = FollowupStatus.unknown, this.deadline = '', this.note = '', this.due});

  factory Followup.fromJson(Fields f) => Followup(
    kind: FollowupKind.fromWire(f.data['kind']),
    status: FollowupStatus.fromWire(f.data['status']),
    deadline: f.str('deadline'),
    note: f.str('note'),
    due: CalendarDay.tryParse(f.data['due']),
  );

  final FollowupKind kind;
  final FollowupStatus status;

  /// The deadline record that carries its reminders (an id, not a date).
  final String deadline;
  final String note;

  /// Its date, when one is set.
  final CalendarDay? due;
}

/// How sure the rules table is of a period.
enum RuleBasis implements WireEnum {
  statute('statute', 'From the statute'),
  practice('practice', 'Common practice'),
  verify('verify', 'Check this rule'),
  unknown('', '');

  const RuleBasis(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static RuleBasis fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A remedy after a loss, with its limitation period and two dates: the safe
/// date (no copy time excluded) and the outer date (copy time excluded).
@immutable
class Remedy {
  const Remedy({
    this.id = '',
    this.name = '',
    this.forum = '',
    this.days = 0,
    this.from = '',
    this.safeDate,
    this.outerDate,
    this.deadline = '',
    this.confirmed = false,
    this.source = '',
    this.basis = RuleBasis.unknown,
    this.note = '',
  });

  factory Remedy.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    String first(List<String> keys) => keys.map(f.str).firstWhere((s) => s.isNotEmpty, orElse: () => '');
    return Remedy(
      id: first(['id', 'rule']),
      name: first(['name', 'remedy', 'title']),
      forum: f.str('forum'),
      days: f.integer('days'),
      from: f.str('from'),
      safeDate: CalendarDay.tryParse(first(['safe_date', 'safe'])),
      outerDate: CalendarDay.tryParse(first(['outer_date', 'outer'])),
      deadline: first(['deadline', 'deadline_id']),
      confirmed: f.boolean('confirmed'),
      source: f.str('source'),
      basis: RuleBasis.fromWire(f.data['verified']),
      note: f.str('note'),
    );
  }

  final String id;
  final String name;
  final String forum;
  final int days;

  /// What the period runs from: judgment, decree, order or knowledge.
  final String from;
  final CalendarDay? safeDate;
  final CalendarDay? outerDate;

  /// The deadline created for it on the matter.
  final String deadline;
  final bool confirmed;
  final String source;
  final RuleBasis basis;
  final String note;
}

/// A filing number recorded from a court portal.
typedef FilingNumber = ({String portal, String number, CalendarDay? on});

/// Everything the closing flow keeps on the matter record.
@immutable
class MatterClosing {
  const MatterClosing({
    this.outcome = const MatterOutcome(),
    this.copy = const CertifiedCopy(),
    this.instruction = const ClientInstruction(),
    this.followups = const [],
    this.filingNumbers = const [],
  });

  factory MatterClosing.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return MatterClosing(
      outcome: MatterOutcome.fromJson(f.data['outcome']),
      copy: CertifiedCopy.fromJson(f.data['certified_copy']),
      instruction: ClientInstruction.fromJson(f.data['client_instruction']),
      followups: f.objects('followups', Followup.fromJson),
      filingNumbers: f.objects('filing_numbers', (g) => (portal: g.str('portal'), number: g.str('number'), on: CalendarDay.tryParse(g.data['on']))),
    );
  }

  final MatterOutcome outcome;
  final CertifiedCopy copy;
  final ClientInstruction instruction;
  final List<Followup> followups;
  final List<FilingNumber> filingNumbers;
}
