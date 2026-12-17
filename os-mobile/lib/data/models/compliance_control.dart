import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum ControlPriority implements WireEnum {
  critical('Critical'),
  high('High'),
  medium('Medium'),
  low('Low'),
  unknown('');

  const ControlPriority(this.wire);

  @override
  final String wire;

  static ControlPriority fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum ControlStatus implements WireEnum {
  notStarted('Not Started'),
  inProgress('In Progress'),
  implemented('Implemented'),
  verified('Verified'),
  notApplicable('Not Applicable'),
  unknown('');

  const ControlStatus(this.wire);

  @override
  final String wire;

  static ControlStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// The result of an automatic check on a control.
@immutable
class ControlCheck {
  const ControlCheck({this.automated = false, this.passed, this.detail = '', this.checkedAt});

  factory ControlCheck.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return ControlCheck(
      automated: f.boolean('automated'),
      passed: f.has('passed') ? f.boolean('passed') : null,
      detail: f.str('detail'),
      checkedAt: f.date('checked_at'),
    );
  }

  final bool automated;

  /// Null when the check has not run.
  final bool? passed;
  final String detail;
  final DateTime? checkedAt;
}

/// A security or compliance control (collection `compliance_controls`).
class ComplianceControl extends OsRecord {
  const ComplianceControl({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.controlId = '',
    this.domain = '',
    this.priority = ControlPriority.unknown,
    this.requirement = '',
    this.target = '',
    this.verification = '',
    this.owner = '',
    this.status = ControlStatus.unknown,
    this.evidence = '',
    this.sourceUrl = '',
    this.check,
  });

  factory ComplianceControl.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return ComplianceControl(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      controlId: f.str('control_id'),
      domain: f.str('domain'),
      priority: ControlPriority.fromWire(f.data['priority']),
      requirement: f.str('requirement'),
      target: f.str('target'),
      verification: f.str('verification'),
      owner: f.str('owner'),
      status: ControlStatus.fromWire(f.data['status']),
      evidence: f.str('evidence'),
      sourceUrl: f.str('source_url'),
      check: f.sub('check') == null ? null : ControlCheck.fromJson(f.data['check']),
    );
  }

  final String firm;

  /// The framework's own number for the control.
  final String controlId;
  final String domain;
  final ControlPriority priority;
  final String requirement;
  final String target;
  final String verification;
  final String owner;
  final ControlStatus status;
  final String evidence;
  final String sourceUrl;
  final ControlCheck? check;
}
