import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum LibraryDocumentKind implements WireEnum {
  template('template'),
  precedent('precedent'),
  form('form'),
  checklist('checklist'),
  guidance('guidance'),
  other('other'),
  unknown('');

  const LibraryDocumentKind(this.wire);

  @override
  final String wire;

  static LibraryDocumentKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A template, precedent or form in the firm's library (collection `library_documents`).
class LibraryDocument extends OsRecord {
  const LibraryDocument({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.title = '',
    this.kind = LibraryDocumentKind.unknown,
    this.practice = '',
    this.file = '',
    this.filename = '',
    this.chars = 0,
    this.summary = '',
    this.tags = const [],
    this.uploadedBy = '',
    this.approved = false,
    this.text = '',
  });

  factory LibraryDocument.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return LibraryDocument(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      title: f.str('title'),
      kind: LibraryDocumentKind.fromWire(f.data['kind']),
      practice: f.str('practice'),
      file: f.str('file'),
      filename: f.str('filename'),
      chars: f.integer('chars'),
      summary: f.str('summary'),
      tags: f.strings('tags'),
      uploadedBy: f.str('uploaded_by'),
      approved: f.boolean('approved'),
      text: f.str('text'),
    );
  }

  final String firm;
  final String title;
  final LibraryDocumentKind kind;
  final String practice;

  /// The stored file name, not a URL.
  final String file;
  final String filename;
  final int chars;
  final String summary;
  final List<String> tags;
  final String uploadedBy;
  final bool approved;

  /// The document's extracted text; empty when the list was read without it.
  final String text;
}
