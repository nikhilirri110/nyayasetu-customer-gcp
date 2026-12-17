import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum DevicePlatform implements WireEnum {
  ios('ios'),
  android('android'),
  unknown('');

  const DevicePlatform(this.wire);

  @override
  final String wire;

  static DevicePlatform fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Which notices a phone gets. A kind is on unless it is explicitly switched off.
@immutable
class DevicePrefs {
  const DevicePrefs({
    this.approval = true,
    this.lisaReply = true,
    this.planStep = true,
    this.deadline = true,
    this.lead = true,
    this.browser = true,
    this.conversationReady = true,
    this.causelist = true,
    this.clientCall = true,
    this.mutedMatters = const [],
  });

  factory DevicePrefs.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    bool on(String k) => f.data[k] != false;
    return DevicePrefs(
      approval: on('approval'),
      lisaReply: on('lisa_reply'),
      planStep: on('plan_step'),
      deadline: on('deadline'),
      lead: on('lead'),
      browser: on('browser'),
      conversationReady: on('conversation_ready'),
      causelist: on('causelist'),
      clientCall: on('client_call'),
      mutedMatters: f.strings('muted_matters'),
    );
  }

  final bool approval;
  final bool lisaReply;
  final bool planStep;
  final bool deadline;
  final bool lead;
  final bool browser;

  /// Lisa has finished listening to a conversation.
  final bool conversationReady;

  /// Matters listed on the court's cause list, and changes to it.
  final bool causelist;

  /// Lisa spoke to (or could not reach) a client.
  final bool clientCall;
  final List<String> mutedMatters;
}

/// A phone signed in to the app (collection `devices`; written only through `/api/os/devices`).
class Device extends OsRecord {
  const Device({
    super.id,
    super.created,
    super.updated,
    this.user = '',
    this.platform = DevicePlatform.unknown,
    this.appVersion = '',
    this.locale = '',
    this.lastSeen,
    this.pushEnabled = true,
    this.prefs = const DevicePrefs(),
  });

  factory Device.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Device(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      user: f.str('user'),
      platform: DevicePlatform.fromWire(f.data['platform']),
      appVersion: f.str('app_version'),
      locale: f.str('locale'),
      lastSeen: f.date('last_seen'),
      // Push is on unless the server says it was switched off.
      pushEnabled: f.data['push_enabled'] != false,
      prefs: DevicePrefs.fromJson(f.data['prefs']),
    );
  }

  final String user;
  final DevicePlatform platform;
  final String appVersion;
  final String locale;
  final DateTime? lastSeen;
  final bool pushEnabled;
  final DevicePrefs prefs;
}
