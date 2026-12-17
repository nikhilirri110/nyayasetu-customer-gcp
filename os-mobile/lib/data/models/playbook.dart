import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../ui/severity_badge.dart' show Severity;
import 'calendar_day.dart';
import 'record_reader.dart';

/// The firm's stance on one topic.
@immutable
class PlaybookPosition {
  const PlaybookPosition({
    this.topic = '',
    this.preferred = '',
    this.fallback = '',
    this.escalate = '',
    this.severity = Severity.low,
  });

  factory PlaybookPosition.fromFields(Fields f) => PlaybookPosition(
    topic: f.str('topic'),
    preferred: f.str('preferred'),
    fallback: f.str('fallback'),
    escalate: f.str('escalate'),
    severity: Severity.fromWire(f.str('severity')),
  );

  final String topic;
  final String preferred;
  final String fallback;
  final String escalate;
  final Severity severity;
}

/// The firm's positions for a kind of work (collection `playbooks`).
class Playbook extends OsRecord {
  const Playbook({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.name = '',
    this.practice = '',
    this.description = '',
    this.content = '',
    this.positions = const [],
    this.owner = '',
    this.effectiveDate,
  });

  factory Playbook.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Playbook(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      name: f.str('name'),
      practice: f.str('practice'),
      description: f.str('description'),
      content: f.str('content'),
      positions: f.objects('positions', PlaybookPosition.fromFields),
      owner: f.str('owner'),
      effectiveDate: f.date('effective_date'),
    );
  }

  final String firm;
  final String name;
  final String practice;
  final String description;
  final String content;
  final List<PlaybookPosition> positions;
  final String owner;
  final DateTime? effectiveDate;

  /// The effective date as a calendar day (UTC date, like the web's `shortDate`).
  CalendarDay? get effectiveDay => CalendarDay.ofUtc(effectiveDate);
}
