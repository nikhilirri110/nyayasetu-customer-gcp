import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum LeadStatus implements WireEnum {
  fresh('new'),
  infoRequested('info_requested'),
  converted('converted'),
  rejected('rejected'),
  unknown('');

  const LeadStatus(this.wire);

  @override
  final String wire;

  static LeadStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A possible new client found in the inbox (collection `leads`).
class Lead extends OsRecord {
  const Lead({
    super.id,
    super.created,
    super.updated,
    this.inboxItem = '',
    this.name = '',
    this.email = '',
    this.phone = '',
    this.summary = '',
    this.status = LeadStatus.unknown,
    this.convertedMatter = '',
    this.note = '',
  });

  factory Lead.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Lead(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      inboxItem: f.str('inbox_item'),
      name: f.str('name'),
      email: f.str('email'),
      phone: f.str('phone'),
      summary: f.str('summary'),
      status: LeadStatus.fromWire(f.data['status']),
      convertedMatter: f.str('converted_matter'),
      note: f.str('note'),
    );
  }

  final String inboxItem;
  final String name;
  final String email;
  final String phone;
  final String summary;
  final LeadStatus status;
  final String convertedMatter;
  final String note;
}
