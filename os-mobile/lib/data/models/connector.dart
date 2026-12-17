import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum ConnectorVendor implements WireEnum {
  google('google', 'Google'),
  microsoft('microsoft', 'Microsoft'),
  unknown('', 'Account');

  const ConnectorVendor(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static ConnectorVendor fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum ConnectorStatus implements WireEnum {
  active('active'),
  needsReconnect('needs_reconnect'),
  error('error'),
  disconnected('disconnected'),
  unknown('');

  const ConnectorStatus(this.wire);

  @override
  final String wire;

  static ConnectorStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// What a connected account is used for.
enum ConnectorFeature implements WireEnum {
  mail('mail'),
  calendar('calendar'),
  calendarWrite('calendar_write'),
  drive('drive'),
  unknown('');

  const ConnectorFeature(this.wire);

  @override
  final String wire;

  static ConnectorFeature fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A connected mail or calendar account (collection `connectors`).
class Connector extends OsRecord {
  const Connector({
    super.id,
    super.created,
    super.updated,
    this.user = '',
    this.vendor = ConnectorVendor.unknown,
    this.accountEmail = '',
    this.features = const [],
    this.status = ConnectorStatus.unknown,
    this.lastError = '',
    this.lastMailSync,
    this.lastCalSync,
    this.connectedAt,
  });

  factory Connector.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Connector(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      user: f.str('user'),
      vendor: ConnectorVendor.fromWire(f.data['vendor']),
      accountEmail: f.str('account_email'),
      features: List.unmodifiable([
        for (final s in f.strings('features')) ConnectorFeature.fromWire(s),
      ].where((x) => x != ConnectorFeature.unknown)),
      status: ConnectorStatus.fromWire(f.data['status']),
      lastError: f.str('last_error'),
      lastMailSync: f.date('last_mail_sync'),
      lastCalSync: f.date('last_cal_sync'),
      connectedAt: f.date('connected_at'),
    );
  }

  final String user;
  final ConnectorVendor vendor;
  final String accountEmail;
  final List<ConnectorFeature> features;
  final ConnectorStatus status;
  final String lastError;
  final DateTime? lastMailSync;
  final DateTime? lastCalSync;
  final DateTime? connectedAt;

  bool has(ConnectorFeature feature) => features.contains(feature);
}
