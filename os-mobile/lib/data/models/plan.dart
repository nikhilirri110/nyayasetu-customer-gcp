import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum PlanKind implements WireEnum {
  objective('objective'),
  incremental('incremental'),
  followup('followup'),
  unknown('');

  const PlanKind(this.wire);

  @override
  final String wire;

  static PlanKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum PlanStatus implements WireEnum {
  compiling('compiling'),
  proposed('proposed'),
  approved('approved'),
  running('running'),
  paused('paused'),
  completed('completed'),
  cancelled('cancelled'),
  failed('failed'),
  unknown('');

  const PlanStatus(this.wire);

  @override
  final String wire;

  static PlanStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Lisa's plan for a matter's objective (collection `plans`).
class Plan extends OsRecord {
  const Plan({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.kind = PlanKind.unknown,
    this.objective = '',
    this.status = PlanStatus.unknown,
    this.summary = '',
    this.assumptions = const [],
    this.questions = const [],
    this.version = 0,
    this.requestedBy = '',
    this.approvedBy = '',
    this.approvedAt,
    this.completedAt,
    this.error = '',
    this.costUsd = 0,
  });

  factory Plan.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Plan(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      kind: PlanKind.fromWire(f.data['kind']),
      objective: f.str('objective'),
      status: PlanStatus.fromWire(f.data['status']),
      summary: f.str('summary'),
      assumptions: f.strings('assumptions'),
      questions: f.strings('questions'),
      version: f.integer('version'),
      requestedBy: f.str('requested_by'),
      approvedBy: f.str('approved_by'),
      approvedAt: f.date('approved_at'),
      completedAt: f.date('completed_at'),
      error: f.str('error'),
      costUsd: f.number('cost_usd'),
    );
  }

  final String matter;
  final PlanKind kind;
  final String objective;
  final PlanStatus status;
  final String summary;
  final List<String> assumptions;

  /// Questions Lisa needs answered before she can go further.
  final List<String> questions;
  final int version;
  final String requestedBy;
  final String approvedBy;
  final DateTime? approvedAt;
  final DateTime? completedAt;
  final String error;
  final double costUsd;
}
