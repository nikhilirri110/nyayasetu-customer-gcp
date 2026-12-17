import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum ActorType implements WireEnum {
  user('user'),
  lisa('lisa'),
  system('system'),
  integration('integration'),
  unknown('');

  const ActorType(this.wire);

  @override
  final String wire;

  static ActorType fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// One line of the audit trail (collection `events`).
class AuditEvent extends OsRecord {
  const AuditEvent({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.matter = '',
    this.actorType = ActorType.unknown,
    this.actor = '',
    this.actorLabel = '',
    this.type = '',
    this.summary = '',
    this.resourceType = '',
    this.resourceId = '',
    this.model = '',
    this.costUsd = 0,
  });

  factory AuditEvent.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return AuditEvent(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      matter: f.str('matter'),
      actorType: ActorType.fromWire(f.data['actor_type']),
      actor: f.str('actor'),
      actorLabel: f.str('actor_label'),
      type: f.str('type'),
      summary: f.str('summary'),
      resourceType: f.str('resource_type'),
      resourceId: f.str('resource_id'),
      model: f.str('model'),
      costUsd: f.number('cost_usd'),
    );
  }

  final String firm;
  final String matter;
  final ActorType actorType;
  final String actor;

  /// Who or what did it, as the web shows it ("Lisa", a person's name).
  final String actorLabel;

  /// Dotted name such as `tabular.started`.
  final String type;
  final String summary;
  final String resourceType;
  final String resourceId;
  final String model;
  final double costUsd;
}
