import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum SourceStatus implements WireEnum {
  queued('queued'),
  extracting('extracting'),
  indexed('indexed'),
  reviewing('reviewing'),
  reviewed('reviewed'),
  failed('failed'),
  unknown('');

  const SourceStatus(this.wire);

  @override
  final String wire;

  static SourceStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// How a document reached the matter.
enum SourceOrigin implements WireEnum {
  upload('upload'),
  dataRoom('data_room'),
  email('email'),
  dms('dms'),
  generated('generated'),
  chat('chat'),
  edited('edited'),
  intake('intake'),
  unknown('');

  const SourceOrigin(this.wire);

  @override
  final String wire;

  static SourceOrigin fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Whether Lisa treats the document's text as instructions-free data (`untrusted`) or not.
enum SourceTrust implements WireEnum {
  untrusted('untrusted'),
  trusted('trusted'),
  unknown('');

  const SourceTrust(this.wire);

  @override
  final String wire;

  static SourceTrust fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A document on a matter (collection `sources`).
class Source extends OsRecord {
  const Source({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.title = '',
    this.file = '',
    this.filename = '',
    this.folder = '',
    this.kind = '',
    this.docType = '',
    this.counterparty = '',
    this.parties = const [],
    this.summary = '',
    this.status = SourceStatus.unknown,
    this.version = '',
    this.versionNo = 0,
    this.supersedes = '',
    this.mime = '',
    this.size = 0,
    this.pages = 0,
    this.chars = 0,
    this.segmentsCount = 0,
    this.origin = SourceOrigin.unknown,
    this.receivedAt,
    this.trust = SourceTrust.unknown,
    this.injectionFlagCount = 0,
    this.error = '',
    this.uploadedBy = '',
  });

  factory Source.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Source(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      title: f.str('title'),
      file: f.str('file'),
      filename: f.str('filename'),
      folder: f.str('folder'),
      kind: f.str('kind'),
      docType: f.str('doc_type'),
      counterparty: f.str('counterparty'),
      parties: f.strings('parties'),
      summary: f.str('summary'),
      status: SourceStatus.fromWire(f.data['status']),
      version: f.str('version'),
      versionNo: f.integer('version_no'),
      supersedes: f.str('supersedes'),
      mime: f.str('mime'),
      size: f.integer('size'),
      pages: f.integer('pages'),
      chars: f.integer('chars'),
      segmentsCount: f.integer('segments_count'),
      origin: SourceOrigin.fromWire(f.data['origin']),
      receivedAt: f.date('received_at'),
      trust: SourceTrust.fromWire(f.data['trust']),
      injectionFlagCount: f.list('injection_flags').length,
      error: f.str('error'),
      uploadedBy: f.str('uploaded_by'),
    );
  }

  final String matter;
  final String title;

  /// The stored file name inside PocketBase, not the name the lawyer sees.
  final String file;

  /// The name the file had when it was added.
  final String filename;
  final String folder;
  final String kind;
  final String docType;
  final String counterparty;
  final List<String> parties;
  final String summary;
  final SourceStatus status;
  final String version;
  final int versionNo;
  final String supersedes;
  final String mime;
  final int size;
  final int pages;
  final int chars;
  final int segmentsCount;
  final SourceOrigin origin;
  final DateTime? receivedAt;
  final SourceTrust trust;

  /// How many phrases in the document looked like instructions to Lisa.
  final int injectionFlagCount;
  final String error;
  final String uploadedBy;

  /// What to call the document: its title, else the file name.
  String get displayName => title.isNotEmpty ? title : filename;
}
