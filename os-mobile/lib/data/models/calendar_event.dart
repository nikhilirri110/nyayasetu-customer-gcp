import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

enum CalendarEventStatus implements WireEnum {
  confirmed('confirmed'),
  tentative('tentative'),
  cancelled('cancelled'),
  unknown('');

  const CalendarEventStatus(this.wire);

  @override
  final String wire;

  /// An empty value is a plain, confirmed event.
  static CalendarEventStatus fromWire(Object? raw) =>
      (raw == null || raw == '') ? confirmed : wireEnum(values, raw, unknown);
}

/// An event synced from the lawyer's own calendar (collection `calendar_events`).
class CalendarEvent extends OsRecord {
  const CalendarEvent({
    super.id,
    super.created,
    super.updated,
    this.connector = '',
    this.title = '',
    this.start,
    this.end,
    this.allDay = false,
    this.location = '',
    this.meetingUrl = '',
    this.webLink = '',
    this.attendees = 0,
    this.status = CalendarEventStatus.confirmed,
    this.busy = false,
    this.private = false,
    this.matter = '',
    this.suggestedMatter = '',
  });

  factory CalendarEvent.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return CalendarEvent(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      connector: f.str('connector'),
      title: f.str('title'),
      start: f.date('start'),
      end: f.date('end'),
      allDay: f.boolean('all_day'),
      location: f.str('location'),
      meetingUrl: f.str('meeting_url'),
      webLink: f.str('web_link'),
      attendees: f.integer('attendees'),
      status: CalendarEventStatus.fromWire(f.data['status']),
      busy: f.boolean('busy'),
      private: f.boolean('private'),
      matter: f.str('matter'),
      suggestedMatter: f.str('suggested_matter'),
    );
  }

  final String connector;
  final String title;
  final DateTime? start;
  final DateTime? end;
  final bool allDay;
  final String location;
  final String meetingUrl;
  final String webLink;
  final int attendees;
  final CalendarEventStatus status;
  final bool busy;

  /// A private event shows only as busy time.
  final bool private;

  /// The matter the lawyer linked it to; empty when not linked.
  final String matter;

  /// The matter Lisa thinks it belongs to.
  final String suggestedMatter;

  /// The day it starts: the UTC date for an all-day event, else the phone's local date.
  CalendarDay? get startDay => dayOf(start, allDay: allDay);
}
