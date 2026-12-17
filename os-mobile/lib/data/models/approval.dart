import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'common.dart';
import 'policy.dart';
import 'record_reader.dart';

enum ApprovalStatus implements WireEnum {
  pending('pending'),
  approved('approved'),
  rejected('rejected'),
  returned('returned'),
  expired('expired'),
  unknown('');

  const ApprovalStatus(this.wire);

  @override
  final String wire;

  static ApprovalStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);

  /// Waiting for a decision. Everything else is final.
  bool get isPending => this == pending;
}

/// What an approval would send, for an email-shaped action.
@immutable
class ApprovalPayload {
  const ApprovalPayload({this.to = const [], this.cc = const [], this.subject = '', this.body = '', this.raw = const {}});

  factory ApprovalPayload.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return ApprovalPayload(
      to: f.strings('to'),
      cc: f.strings('cc'),
      subject: f.str('subject'),
      body: f.str('body'),
      raw: f.data.isEmpty ? const {} : Map.unmodifiable(f.data),
    );
  }

  final List<String> to;
  final List<String> cc;
  final String subject;
  final String body;

  /// Every field the action carries, for actions that are not email.
  final Map<String, dynamic> raw;
}

/// A step that needs a lawyer's yes before it runs (collection `approvals`).
class Approval extends OsRecord {
  const Approval({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.plan = '',
    this.step = '',
    this.workProduct = '',
    this.action = '',
    this.riskClass = RiskClass.unknown,
    this.title = '',
    this.summary = '',
    this.reason = '',
    this.policy = '',
    this.payload = const ApprovalPayload(),
    this.payloadHash = '',
    this.basisCount = 0,
    this.unresolvedCount = 0,
    this.status = ApprovalStatus.unknown,
    this.requiredRole = RequiredRole.unknown,
    this.decidedBy = '',
    this.decidedAt,
    this.decisionNote = '',
  });

  factory Approval.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Approval(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      plan: f.str('plan'),
      step: f.str('step'),
      workProduct: f.str('work_product'),
      action: f.str('action'),
      riskClass: RiskClass.fromLevel(f.data['risk_class']),
      title: f.str('title'),
      summary: f.str('summary'),
      reason: f.str('reason'),
      policy: f.str('policy'),
      payload: ApprovalPayload.fromJson(f.data['payload']),
      payloadHash: f.str('payload_hash'),
      basisCount: f.integer('basis_count'),
      unresolvedCount: f.integer('unresolved_count'),
      status: ApprovalStatus.fromWire(f.data['status']),
      requiredRole: RequiredRole.fromWire(f.data['required_role']),
      decidedBy: f.str('decided_by'),
      decidedAt: f.date('decided_at'),
      decisionNote: f.str('decision_note'),
    );
  }

  final String matter;
  final String plan;
  final String step;
  final String workProduct;
  final String action;
  final RiskClass riskClass;
  final String title;
  final String summary;
  final String reason;
  final String policy;
  final ApprovalPayload payload;

  /// SHA-256 of the approved email text, bound when the decision is recorded.
  final String payloadHash;

  /// How many pieces of evidence the approval rests on.
  final int basisCount;

  /// Open issues that could change the decision.
  final int unresolvedCount;
  final ApprovalStatus status;
  final RequiredRole requiredRole;
  final String decidedBy;
  final DateTime? decidedAt;
  final String decisionNote;
}
