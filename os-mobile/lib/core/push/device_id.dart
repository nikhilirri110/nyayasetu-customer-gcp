import 'package:flutter_riverpod/flutter_riverpod.dart';

/// The id of this phone's row in `devices` (from `POST /api/os/devices`), or
/// null while the phone is not registered for notifications.
///
/// Push registration (Task M23) sets it after the person allows notifications
/// and clears it when the row is gone. Settings reads it for the notification
/// switches, and signing out deletes the row first.
final currentDeviceIdProvider = NotifierProvider<CurrentDeviceId, String?>(CurrentDeviceId.new);

class CurrentDeviceId extends Notifier<String?> {
  @override
  String? build() => null;

  void set(String? id) => state = (id == null || id.isEmpty) ? null : id;
}
