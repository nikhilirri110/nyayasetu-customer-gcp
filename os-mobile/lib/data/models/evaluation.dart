import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

/// One run of a quality test set (collection `evaluations`). Not named Evaluation,
/// which Flutter's test library already uses.
/// The per-case results are large and not modelled; ask the server for [metrics] only.
class EvaluationRun extends OsRecord {
  const EvaluationRun({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.name = '',
    this.dataset = '',
    this.model = '',
    this.metrics = const {},
    this.runAt,
    this.notes = '',
  });

  factory EvaluationRun.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return EvaluationRun(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      name: f.str('name'),
      dataset: f.str('dataset'),
      model: f.str('model'),
      metrics: f.map('metrics'),
      runAt: f.date('run_at'),
      notes: f.str('notes'),
    );
  }

  final String firm;
  final String name;
  final String dataset;
  final String model;

  /// Metric name to a number or a string.
  final Map<String, dynamic> metrics;
  final DateTime? runAt;
  final String notes;
}
