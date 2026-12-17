import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

/// How firm-friendly a clause is.
enum ClausePosition implements WireEnum {
  favorable('favorable'),
  balanced('balanced'),
  concessive('concessive'),
  fallback('fallback'),
  unknown('');

  const ClausePosition(this.wire);

  @override
  final String wire;

  static ClausePosition fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A clause in the firm's library (collection `clauses`).
class Clause extends OsRecord {
  const Clause({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.key = '',
    this.title = '',
    this.category = '',
    this.jurisdiction = '',
    this.position = ClausePosition.unknown,
    this.body = '',
    this.guidance = '',
    this.tags = const [],
    this.source = '',
    this.approved = false,
    this.usageCount = 0,
    this.variants = const [],
  });

  factory Clause.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Clause(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      key: f.str('key'),
      title: f.str('title'),
      category: f.str('category'),
      jurisdiction: f.str('jurisdiction'),
      position: ClausePosition.fromWire(f.data['position']),
      body: f.str('body'),
      guidance: f.str('guidance'),
      tags: f.strings('tags'),
      source: f.str('source'),
      approved: f.boolean('approved'),
      usageCount: f.integer('usage_count'),
      variants: f.objects('variants', (v) => (label: v.str('label'), text: v.str('text'))),
    );
  }

  final String firm;
  final String key;
  final String title;
  final String category;
  final String jurisdiction;
  final ClausePosition position;
  final String body;
  final String guidance;
  final List<String> tags;
  final String source;

  /// A knowledge lawyer signed it off for use.
  final bool approved;
  final int usageCount;

  /// Fallback wordings, each with a label.
  final List<({String label, String text})> variants;
}
