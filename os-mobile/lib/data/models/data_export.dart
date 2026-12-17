import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum ExportScope implements WireEnum {
  matter('matter'),
  firm('firm'),
  unknown('');

  const ExportScope(this.wire);

  @override
  final String wire;

  static ExportScope fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum ExportPurpose implements WireEnum {
  export('export'),
  offboarding('offboarding'),
  unknown('');

  const ExportPurpose(this.wire);

  @override
  final String wire;

  static ExportPurpose fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum ExportStatus implements WireEnum {
  queued('queued'),
  running('running'),
  ready('ready'),
  failed('failed'),
  expired('expired'),
  unknown('');

  const ExportStatus(this.wire);

  @override
  final String wire;

  static ExportStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A zip of one matter or the whole firm (collection `data_exports`).
class DataExport extends OsRecord {
  const DataExport({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.scope = ExportScope.unknown,
    this.purpose = ExportPurpose.unknown,
    this.requestedBy = '',
    this.status = ExportStatus.unknown,
    this.progress = 0,
    this.note = '',
    this.filename = '',
    this.size = 0,
    this.counts = const {},
    this.withheld = const [],
    this.expires,
    this.error = '',
    this.downloads = 0,
  });

  factory DataExport.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    final counts = f.map('counts');
    return DataExport(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      scope: ExportScope.fromWire(f.data['scope']),
      purpose: ExportPurpose.fromWire(f.data['purpose']),
      requestedBy: f.str('requested_by'),
      status: ExportStatus.fromWire(f.data['status']),
      progress: f.number('progress'),
      note: f.str('note'),
      filename: f.str('filename'),
      size: f.integer('size'),
      counts: Map.unmodifiable({
        for (final e in counts.entries)
          if (e.value is num && (e.value as num).isFinite) e.key: (e.value as num).toInt(),
      }),
      withheld: f.strings('withheld'),
      expires: f.date('expires'),
      error: f.str('error'),
      downloads: f.integer('downloads'),
    );
  }

  /// Empty for a whole-firm export.
  final String matter;
  final ExportScope scope;
  final ExportPurpose purpose;
  final String requestedBy;
  final ExportStatus status;

  /// 0 to 100 while building.
  final double progress;
  final String note;
  final String filename;
  final int size;

  /// What went in, by kind (`sources`, `issues` ...).
  final Map<String, int> counts;

  /// What was left out, and why.
  final List<String> withheld;
  final DateTime? expires;
  final String error;
  final int downloads;
}
