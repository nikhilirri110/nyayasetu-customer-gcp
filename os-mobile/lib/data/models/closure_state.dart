import 'package:flutter/foundation.dart';

import 'record_reader.dart';

enum ClosureStatus implements WireEnum {
  checklist('checklist'),
  drafting('drafting'),
  review('review'),
  closed('closed'),
  reopened('reopened'),
  unknown('');

  const ClosureStatus(this.wire);

  @override
  final String wire;

  static ClosureStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Where a matter is in the closing workflow (`matters.closure`).
@immutable
class ClosureState {
  const ClosureState({
    this.status = ClosureStatus.unknown,
    this.checks = const {},
    this.note = '',
    this.reportWorkProduct = '',
    this.lessonsWorkProduct = '',
    this.error = '',
  });

  factory ClosureState.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    final checks = f.map('checks');
    final wps = Fields.fromJson(f.data['work_products']);
    return ClosureState(
      status: ClosureStatus.fromWire(f.data['status']),
      checks: Map.unmodifiable({for (final e in checks.entries) e.key: e.value == true}),
      note: f.str('note'),
      reportWorkProduct: wps.str('report'),
      lessonsWorkProduct: wps.str('lessons'),
      error: f.str('error'),
    );
  }

  final ClosureStatus status;

  /// Checklist item to ticked.
  final Map<String, bool> checks;
  final String note;
  final String reportWorkProduct;
  final String lessonsWorkProduct;
  final String error;
}
