import 'package:pocketbase/pocketbase.dart';

import '../../ui/step_glyph.dart' show StepStatus;
import 'policy.dart';
import 'record_reader.dart';

/// One step of a plan (collection `plan_steps`).
class PlanStep extends OsRecord {
  const PlanStep({
    super.id,
    super.created,
    super.updated,
    this.plan = '',
    this.matter = '',
    this.key = '',
    this.seq = 0,
    this.title = '',
    this.description = '',
    this.capability = '',
    this.dependsOn = const [],
    this.riskClass = RiskClass.unknown,
    this.policyDecision,
    this.requiresApproval = false,
    this.status = StepStatus.queued,
    this.progress = 0,
    this.progressNote = '',
    this.startedAt,
    this.finishedAt,
    this.attempts = 0,
    this.error = '',
    this.costUsd = 0,
    this.approval = '',
  });

  factory PlanStep.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    final decision = f.sub('policy_decision');
    return PlanStep(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      plan: f.str('plan'),
      matter: f.str('matter'),
      key: f.str('key'),
      seq: f.integer('seq'),
      title: f.str('title'),
      description: f.str('description'),
      capability: f.str('capability'),
      dependsOn: f.strings('depends_on'),
      riskClass: RiskClass.fromLevel(f.data['risk_class']),
      policyDecision: decision == null ? null : PolicyDecision.fromFields(decision),
      requiresApproval: f.boolean('requires_approval'),
      // An unknown status reads as queued, exactly like the web.
      status: StepStatus.fromWire(f.str('status')),
      progress: f.number('progress'),
      progressNote: f.str('progress_note'),
      startedAt: f.date('started_at'),
      finishedAt: f.date('finished_at'),
      attempts: f.integer('attempts'),
      error: f.str('error'),
      costUsd: f.number('cost_usd'),
      approval: f.str('approval'),
    );
  }

  final String plan;
  final String matter;

  /// The step's name inside the plan; other steps list it in [dependsOn].
  final String key;
  final int seq;
  final String title;
  final String description;
  final String capability;
  final List<String> dependsOn;
  final RiskClass riskClass;
  final PolicyDecision? policyDecision;
  final bool requiresApproval;
  final StepStatus status;

  /// 0 to 100.
  final double progress;
  final String progressNote;
  final DateTime? startedAt;
  final DateTime? finishedAt;
  final int attempts;
  final String error;
  final double costUsd;

  /// The approval record this step is waiting on, if any.
  final String approval;
}
