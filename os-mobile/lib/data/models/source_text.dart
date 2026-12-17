import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

/// A stable, addressable span of a document (`Segment` on the web).
@immutable
class Segment {
  const Segment({this.id = '', this.locator = '', this.heading = '', this.start = 0, this.end = 0, this.page});

  factory Segment.fromFields(Fields f) => Segment(
    id: f.str('id'),
    locator: f.str('locator'),
    heading: f.str('heading'),
    start: f.integer('start'),
    end: f.integer('end'),
    page: f.has('page') ? f.integer('page') : null,
  );

  /// For example `s42`.
  final String id;

  /// For example `§11.2(a)`, `Recitals` or `p. 3`.
  final String locator;
  final String heading;

  /// Character offsets into [SourceText.text].
  final int start;
  final int end;
  final int? page;
}

/// A document's extracted text (collection `source_texts`).
class SourceText extends OsRecord {
  const SourceText({
    super.id,
    super.created,
    super.updated,
    this.source = '',
    this.matter = '',
    this.text = '',
    this.segments = const [],
  });

  factory SourceText.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return SourceText(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      source: f.str('source'),
      matter: f.str('matter'),
      text: f.str('text'),
      segments: f.objects('segments', Segment.fromFields),
    );
  }

  final String source;
  final String matter;
  final String text;
  final List<Segment> segments;

  /// The text of [segment], clamped to the document so a stale offset cannot throw.
  String textOf(Segment segment) {
    final a = segment.start.clamp(0, text.length);
    final b = segment.end.clamp(a, text.length);
    return text.substring(a, b);
  }
}
