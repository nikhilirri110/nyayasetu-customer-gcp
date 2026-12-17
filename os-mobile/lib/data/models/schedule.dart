import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum ScheduleKind implements WireEnum {
  briefMorning('brief_morning'),
  briefEvening('brief_evening'),
  deadlineReminders('deadline_reminders'),
  unknown('');

  const ScheduleKind(this.wire);

  @override
  final String wire;

  static ScheduleKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum ScheduleChannel implements WireEnum {
  app('app'),
  email('email'),
  unknown('');

  const ScheduleChannel(this.wire);

  @override
  final String wire;

  static ScheduleChannel fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// When a brief or reminder goes out (collection `schedules`).
class Schedule extends OsRecord {
  const Schedule({
    super.id,
    super.created,
    super.updated,
    this.user = '',
    this.kind = ScheduleKind.unknown,
    this.enabled = false,
    this.at = '',
    this.tz = '',
    this.weekdays = const [],
    this.channels = const [],
    this.lastRun,
    this.nextRun,
  });

  factory Schedule.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Schedule(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      user: f.str('user'),
      kind: ScheduleKind.fromWire(f.data['kind']),
      enabled: f.boolean('enabled'),
      at: f.str('at'),
      tz: f.str('tz'),
      weekdays: List.unmodifiable(f.list('weekdays').whereType<num>().where((n) => n.isFinite).map((n) => n.toInt())),
      channels: List.unmodifiable(
        f.strings('channels').map(ScheduleChannel.fromWire).where((c) => c != ScheduleChannel.unknown),
      ),
      lastRun: f.date('last_run'),
      nextRun: f.date('next_run'),
    );
  }

  final String user;
  final ScheduleKind kind;
  final bool enabled;

  /// Local time of day, `HH:MM`, in [tz].
  final String at;

  /// IANA zone.
  final String tz;

  /// Days it runs (0 is Sunday); empty means every day.
  final List<int> weekdays;
  final List<ScheduleChannel> channels;
  final DateTime? lastRun;
  final DateTime? nextRun;

  bool runsOn(int weekday) => weekdays.isEmpty || weekdays.contains(weekday);
}
