import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../ui/severity_badge.dart' show Severity;
import 'record_reader.dart';

enum IssueStatus implements WireEnum {
  open('open'),
  needsJudgment('needs_judgment'),
  resolved('resolved'),
  accepted('accepted'),
  dismissed('dismissed'),
  superseded('superseded'),
  unknown('');

  const IssueStatus(this.wire);

  @override
  final String wire;

  static IssueStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);

  /// Still needs somebody's attention.
  bool get isActive => this == open || this == needsJudgment;
}

/// Whether a clause needs the other side's or a third party's consent.
enum ConsentRequired implements WireEnum {
  yes('yes'),
  no('no'),
  ambiguous('ambiguous'),
  notApplicable('n_a'),
  unknown('');

  const ConsentRequired(this.wire);

  @override
  final String wire;

  static ConsentRequired fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// What changed since the last version of the document.
enum IssueChange implements WireEnum {
  none(''),
  added('new'),
  changed('changed'),
  unchanged('unchanged'),
  unknown('?');

  const IssueChange(this.wire);

  @override
  final String wire;

  static IssueChange fromWire(Object? raw) => raw == null ? none : wireEnum(values, raw, unknown);
}

enum CouncilVerdict implements WireEnum {
  confirmed('confirmed'),
  revised('revised'),
  disputed('disputed'),
  unknown('');

  const CouncilVerdict(this.wire);

  @override
  final String wire;

  static CouncilVerdict fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// One way to read a clause, and what follows from it.
@immutable
class Reading {
  const Reading({this.label = '', this.reading = '', this.consequence = '', this.support = ''});

  factory Reading.fromFields(Fields f) => Reading(
    label: f.str('label'),
    reading: f.str('reading'),
    consequence: f.str('consequence'),
    support: f.str('support'),
  );

  final String label;
  final String reading;
  final String consequence;
  final String support;
}

/// One reviewer's answer when the Council had two (`council.panel`).
@immutable
class CouncilPanelMember {
  const CouncilPanelMember({this.model = '', this.verdict = '', this.consentRequired = '', this.note = ''});

  factory CouncilPanelMember.fromFields(Fields f) =>
      CouncilPanelMember(model: f.str('model'), verdict: f.str('verdict'), consentRequired: f.str('consent_required'), note: f.str('note'));

  final String model;

  /// As stored (`confirmed`, `revised`, `disputed`).
  final String verdict;
  final String consentRequired;
  final String note;
}

/// The second look Lisa takes at a finding.
@immutable
class CouncilReview {
  const CouncilReview({this.verdict = CouncilVerdict.unknown, this.note = '', this.agree, this.model = '', this.panel = const []});

  factory CouncilReview.fromFields(Fields f) => CouncilReview(
    verdict: CouncilVerdict.fromWire(f.data['verdict']),
    note: f.str('note'),
    // Only an explicit false is a split: older reviews carry no such field.
    agree: f.data['agree'] is bool ? f.data['agree'] as bool : null,
    model: f.str('model'),
    panel: f.objects('panel', CouncilPanelMember.fromFields),
  );

  final CouncilVerdict verdict;
  final String note;

  /// False when two independent reviewers reached different conclusions; null when not recorded.
  final bool? agree;
  final String model;
  final List<CouncilPanelMember> panel;

  /// The two reviewers disagreed.
  bool get split => agree == false;
}

/// The calibrated support check on an issue (`checks.jev`): does the quoted
/// passage, on its own, support the conclusion, and did it go to the Council.
@immutable
class SupportCheck {
  const SupportCheck({this.model = '', this.supports = '', this.supportsYes, this.consent = '', this.escalate = false, this.reason = ''});

  factory SupportCheck.fromFields(Fields f) {
    final supports = f.sub('supports');
    final consent = f.sub('consent');
    final probabilities = supports?.sub('probabilities');
    return SupportCheck(
      model: f.str('model'),
      supports: supports?.str('choice') ?? '',
      supportsYes: probabilities != null && probabilities.data['yes'] is num ? probabilities.number('yes') : null,
      consent: consent?.str('choice') ?? '',
      escalate: f.boolean('escalate'),
      reason: f.str('reason'),
    );
  }

  final String model;

  /// The model's answer (`yes`, `no`...); empty when it gave none.
  final String supports;

  /// Its probability for "yes", 0 to 1.
  final double? supportsYes;
  final String consent;
  final bool escalate;
  final String reason;
}

/// A finding on a matter (collection `issues`).
class Issue extends OsRecord {
  const Issue({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.source = '',
    this.plan = '',
    this.step = '',
    this.key = '',
    this.topic = '',
    this.title = '',
    this.description = '',
    this.severity = Severity.low,
    this.status = IssueStatus.unknown,
    this.consentRequired = ConsentRequired.unknown,
    this.counterparty = '',
    this.section = '',
    this.playbookRef = '',
    this.playbookPosition = '',
    this.deviation = '',
    this.recommendation = '',
    this.actionRequired = '',
    this.readings = const [],
    this.council,
    this.supportCheck,
    this.change = IssueChange.none,
    this.changeNote = '',
    this.verified = false,
    this.resolution = '',
    this.resolvedBy = '',
    this.resolvedAt,
    this.assignee = '',
  });

  factory Issue.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    final council = f.sub('council');
    return Issue(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      source: f.str('source'),
      plan: f.str('plan'),
      step: f.str('step'),
      key: f.str('key'),
      topic: f.str('topic'),
      title: f.str('title'),
      description: f.str('description'),
      // An unknown severity reads as low, exactly like the web.
      severity: Severity.fromWire(f.str('severity')),
      status: IssueStatus.fromWire(f.data['status']),
      consentRequired: ConsentRequired.fromWire(f.data['consent_required']),
      counterparty: f.str('counterparty'),
      section: f.str('section'),
      playbookRef: f.str('playbook_ref'),
      playbookPosition: f.str('playbook_position'),
      deviation: f.str('deviation'),
      recommendation: f.str('recommendation'),
      actionRequired: f.str('action_required'),
      readings: f.objects('readings', Reading.fromFields),
      council: council == null ? null : CouncilReview.fromFields(council),
      supportCheck: f.sub('checks')?.sub('jev') == null ? null : SupportCheck.fromFields(f.sub('checks')!.sub('jev')!),
      change: IssueChange.fromWire(f.data['change']),
      changeNote: f.str('change_note'),
      verified: f.boolean('verified'),
      resolution: f.str('resolution'),
      resolvedBy: f.str('resolved_by'),
      resolvedAt: f.date('resolved_at'),
      assignee: f.str('assignee'),
    );
  }

  final String matter;
  final String source;
  final String plan;
  final String step;
  final String key;
  final String topic;
  final String title;
  final String description;
  final Severity severity;
  final IssueStatus status;
  final ConsentRequired consentRequired;
  final String counterparty;
  final String section;
  final String playbookRef;
  final String playbookPosition;
  final String deviation;
  final String recommendation;
  final String actionRequired;
  final List<Reading> readings;
  final CouncilReview? council;

  /// `checks.jev`; null when the check has not run.
  final SupportCheck? supportCheck;
  final IssueChange change;
  final String changeNote;

  /// Checked against the source document.
  final bool verified;
  final String resolution;
  final String resolvedBy;
  final DateTime? resolvedAt;
  final String assignee;
}
