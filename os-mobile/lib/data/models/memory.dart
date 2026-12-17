import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum MemoryScope implements WireEnum {
  firm('firm'),
  matter('matter'),
  unknown('');

  const MemoryScope(this.wire);

  @override
  final String wire;

  static MemoryScope fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum MemoryKind implements WireEnum {
  preference('preference'),
  standard('standard'),
  fact('fact'),
  knowledgeCard('knowledge_card'),
  none(''),
  unknown('?');

  const MemoryKind(this.wire);

  @override
  final String wire;

  static MemoryKind fromWire(Object? raw) => raw == null ? none : wireEnum(values, raw, unknown);
}

/// Who wrote the memory.
enum MemoryOrigin implements WireEnum {
  manual('manual'),
  lisa('lisa'),
  none(''),
  unknown('?');

  const MemoryOrigin(this.wire);

  @override
  final String wire;

  static MemoryOrigin fromWire(Object? raw) => raw == null ? none : wireEnum(values, raw, unknown);
}

/// `suggested` is waiting for a lawyer to keep or drop it.
enum MemoryStatus implements WireEnum {
  active('active'),
  suggested('suggested'),
  none(''),
  unknown('?');

  const MemoryStatus(this.wire);

  @override
  final String wire;

  /// An empty status counts as active, like the web.
  static MemoryStatus fromWire(Object? raw) => raw == null ? none : wireEnum(values, raw, unknown);
}

/// What the redaction pass kept of a closed matter, for a knowledge card.
@immutable
class KnowledgeCard {
  const KnowledgeCard({
    this.title = '',
    this.jurisdiction = '',
    this.court = '',
    this.decided = '',
    this.practice = '',
    this.limitations = '',
    this.redactions = const [],
  });

  factory KnowledgeCard.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return KnowledgeCard(
      title: f.str('title'),
      jurisdiction: f.str('jurisdiction'),
      court: f.str('court'),
      decided: f.str('decided'),
      practice: f.str('practice'),
      limitations: f.str('limitations'),
      redactions: f.strings('redactions'),
    );
  }

  final String title;
  final String jurisdiction;
  final String court;
  final String decided;
  final String practice;
  final String limitations;

  /// What was removed before the card was shared.
  final List<String> redactions;
}

/// Something Lisa remembers for the firm or a matter (collection `memories`).
class Memory extends OsRecord {
  const Memory({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.scope = MemoryScope.unknown,
    this.matter = '',
    this.text = '',
    this.kind = MemoryKind.none,
    this.origin = MemoryOrigin.none,
    this.status = MemoryStatus.none,
    this.createdBy = '',
    this.body = '',
    this.sourceMatter = '',
    this.card,
  });

  factory Memory.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Memory(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      scope: MemoryScope.fromWire(f.data['scope']),
      matter: f.str('matter'),
      text: f.str('text'),
      kind: MemoryKind.fromWire(f.data['kind']),
      origin: MemoryOrigin.fromWire(f.data['origin']),
      status: MemoryStatus.fromWire(f.data['status']),
      createdBy: f.str('created_by'),
      body: f.str('body'),
      sourceMatter: f.str('source_matter'),
      card: f.sub('card') == null ? null : KnowledgeCard.fromJson(f.data['card']),
    );
  }

  final String firm;
  final MemoryScope scope;
  final String matter;
  final String text;
  final MemoryKind kind;
  final MemoryOrigin origin;
  final MemoryStatus status;
  final String createdBy;

  /// A knowledge card's full text.
  final String body;
  final String sourceMatter;
  final KnowledgeCard? card;

  /// In use. A memory with no status is active.
  bool get isActive => status == MemoryStatus.active || status == MemoryStatus.none;
}
