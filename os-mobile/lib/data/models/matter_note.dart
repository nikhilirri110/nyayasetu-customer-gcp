import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

/// What a matter note is (`matter_notes.kind`).
enum MatterNoteKind implements WireEnum {
  note('note', 'Note'),
  hearing('hearing', 'Hearing note'),

  /// The advocate's own thinking for the case: law to use, evidence to
  /// collect, arguments. Lisa can use it later.
  idea('idea', 'Ideas for the case'),
  unknown('', 'Note');

  const MatterNoteKind(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static MatterNoteKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A rich note on a matter (collection `matter_notes`): Markdown with
/// attachments referenced as `attachment:<filename>`, the files on [files].
class MatterNote extends OsRecord {
  const MatterNote({
    super.id,
    super.created,
    super.updated,
    this.collectionId = '',
    this.collectionName = 'matter_notes',
    this.matter = '',
    this.author = '',
    this.kind = MatterNoteKind.note,
    this.title = '',
    this.body = '',
    this.files = const [],
    this.pinned = false,
    this.hearing = '',
    this.heldOn,
    this.outcomes = const [],
    this.nextDate,
    this.deletedAt,
    this.legacy = false,
  });

  factory MatterNote.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return MatterNote(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      collectionId: r.collectionId,
      collectionName: r.collectionName.isEmpty ? 'matter_notes' : r.collectionName,
      matter: f.str('matter'),
      author: f.str('author'),
      kind: MatterNoteKind.fromWire(f.data['kind']),
      title: f.str('title'),
      body: f.str('body'),
      files: f.strings('files'),
      pinned: f.boolean('pinned'),
      hearing: f.str('hearing'),
      heldOn: f.date('held_on'),
      outcomes: [
        for (final o in f.list('outcomes'))
          if (o is String && o.trim().isNotEmpty) o.trim(),
      ],
      nextDate: f.date('next_date'),
      deletedAt: f.date('deleted_at'),
    );
  }

  final String collectionId;
  final String collectionName;
  final String matter;
  final String author;
  final MatterNoteKind kind;
  final String title;

  /// Markdown.
  final String body;

  /// Stored file names on the record.
  final List<String> files;
  final bool pinned;

  /// The hearing deadline a hearing note is about.
  final String hearing;
  final DateTime? heldOn;
  final List<String> outcomes;
  final DateTime? nextDate;
  final DateTime? deletedAt;

  /// An older hearing note (collection `hearing_notes`), shown read-only.
  final bool legacy;

  CalendarDay? get heldDay => CalendarDay.ofUtc(heldOn);

  bool get deleted => deletedAt != null;

  /// The first line of text, for a list row.
  String get headline {
    if (title.trim().isNotEmpty) return title.trim();
    for (final line in body.split('\n')) {
      if (RegExp(r'^\s*!?\[[^\]]*\]\(attachment:').hasMatch(line)) continue;
      final t = line
          .replaceAll(RegExp(r'^\s*(#+|>|[-*+]\s*\[[ xX]\]|[-*+]|\d+[.)])\s*'), '')
          .replaceAllMapped(RegExp(r'!?\[([^\]]*)\]\([^)]*\)'), (m) => m[1] ?? '')
          .replaceAll(RegExp(r'[*_~`]'), '')
          .trim();
      if (t.isNotEmpty) return t;
    }
    return kind.label;
  }
}
