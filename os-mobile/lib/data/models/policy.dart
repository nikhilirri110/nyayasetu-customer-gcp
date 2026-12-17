import 'package:flutter/foundation.dart';

import 'record_reader.dart';

/// How consequential an action is (`RiskClass` in `lib/os/types.ts`).
enum RiskClass {
  readOnly(0, 'Read-only'),
  internalDerivation(1, 'Internal derivation'),
  internalChange(2, 'Internal system change'),
  externalCommunication(3, 'External communication / delivery'),
  legallyConsequential(4, 'Legally consequential'),
  unknown(-1, 'Unknown');

  const RiskClass(this.level, this.label);

  final int level;
  final String label;

  static RiskClass fromLevel(Object? raw) {
    final n = raw is num ? (raw.isFinite ? raw.toInt() : null) : (raw is String ? int.tryParse(raw) : null);
    for (final v in values) {
      if (v.level == n) return v;
    }
    return unknown;
  }
}

/// What a matter's policy does with one risk class.
enum ExecutionRule implements WireEnum {
  automatic('automatic'),
  approval('approval'),
  blocked('blocked'),
  unknown('');

  const ExecutionRule(this.wire);

  @override
  final String wire;

  static ExecutionRule fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A matter's rule for each risk class (`class_0` .. `class_4`).
@immutable
class ExecutionPolicy {
  const ExecutionPolicy([this.rules = const {}]);

  factory ExecutionPolicy.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return ExecutionPolicy({
      for (final c in RiskClass.values)
        if (c != RiskClass.unknown && f.has('class_${c.level}')) c: ExecutionRule.fromWire(f.data['class_${c.level}']),
    });
  }

  final Map<RiskClass, ExecutionRule> rules;

  /// The rule for [c]; unknown when the matter has none set.
  ExecutionRule ruleFor(RiskClass c) => rules[c] ?? ExecutionRule.unknown;
}

/// Why a step was allowed, held for approval or blocked.
@immutable
class PolicyDecision {
  const PolicyDecision({
    this.riskClass = RiskClass.unknown,
    this.rule = ExecutionRule.unknown,
    this.reason = '',
    this.policyRef = '',
    this.evaluatedAt,
  });

  factory PolicyDecision.fromFields(Fields f) => PolicyDecision(
    riskClass: RiskClass.fromLevel(f.data['risk_class']),
    rule: ExecutionRule.fromWire(f.data['rule']),
    reason: f.str('reason'),
    policyRef: f.str('policy_ref'),
    evaluatedAt: f.date('evaluated_at'),
  );

  final RiskClass riskClass;
  final ExecutionRule rule;
  final String reason;
  final String policyRef;
  final DateTime? evaluatedAt;
}
