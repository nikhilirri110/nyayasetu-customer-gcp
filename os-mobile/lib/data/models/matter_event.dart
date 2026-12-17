import 'package:pocketbase/pocketbase.dart';

import '../../core/terms.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

/// What happened on a matter's journey (`matter_events.kind`).
enum MatterEventKind implements WireEnum {
  opened('opened', 'Matter opened'),
  intake('intake', 'Intake'),
  conversation('conversation', 'Conversation'),
  clientCall('client_call', 'Client call'),
  filing('filing', 'Filing'),
  hearingListed('hearing_listed', 'Hearing listed'),
  hearingOutcome('hearing_outcome', 'Hearing'),
  nextDate('next_date', 'Next date'),
  adjournedSuggested('adjourned_suggested', 'Possibly adjourned'),
  order('order', 'Order'),
  judgment('judgment', 'Judgment'),
  deadlineSet('deadline_set', 'Deadline'),
  closed('closed', 'Closed'),
  reopened('reopened', 'Reopened'),
  note('note', 'Note'),
  portal('portal', 'Court portal'),
  other('other', 'Event'),
  unknown('', 'Event');

  const MatterEventKind(this.wire, this._label);

  @override
  final String wire;
  final String _label;

  /// What it is called, in this site's words ([terms]).
  String get label => terms.apply(_label);

  static MatterEventKind fromWire(Object? raw) => wireEnum(values, raw, unknown);

  /// The kinds an advocate can add by hand, in the order offered.
  static const addable = [hearingListed, hearingOutcome, nextDate, filing, order, judgment, clientCall, note, other];
}

/// Where an event came from (`matter_events.source`).
enum MatterEventSource implements WireEnum {
  lawyer('lawyer', 'You or your team'),
  causelist('causelist', 'Cause list'),
  courtSite('court_site', 'Court site'),
  lisa('lisa', 'Lisa'),
  system('system', 'CouncilGPT'),
  unknown('', '');

  const MatterEventSource(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static MatterEventSource fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Whether the advocate has accepted an event (`matter_events.status`).
enum MatterEventStatus implements WireEnum {
  confirmed('confirmed'),

  /// Lisa matched it by guess: shown until the advocate confirms or dismisses it.
  suggested('suggested'),
  dismissed('dismissed'),
  unknown('');

  const MatterEventStatus(this.wire);

  @override
  final String wire;

  /// A missing status reads as confirmed (older derived events).
  static MatterEventStatus fromWire(Object? raw) => (raw == null || raw == '') ? confirmed : wireEnum(values, raw, unknown);
}

/// One event on a matter's journey (collection `matter_events`).
class MatterEvent extends OsRecord {
  const MatterEvent({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.date,
    this.kind = MatterEventKind.unknown,
    this.title = '',
    this.detail = '',
    this.source = MatterEventSource.unknown,
    this.status = MatterEventStatus.confirmed,
    this.actor = '',
    this.refs = const {},
    this.data = const {},
  });

  factory MatterEvent.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return MatterEvent(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      date: f.date('date'),
      kind: MatterEventKind.fromWire(f.data['kind']),
      title: f.str('title'),
      detail: f.str('detail'),
      source: MatterEventSource.fromWire(f.data['source']),
      status: MatterEventStatus.fromWire(f.data['status']),
      actor: f.str('actor'),
      refs: f.map('refs'),
      data: f.map('data'),
    );
  }

  final String matter;

  /// Stored at 12:00 UTC for a date with no time.
  final DateTime? date;
  final MatterEventKind kind;
  final String title;
  final String detail;
  final MatterEventSource source;
  final MatterEventStatus status;

  /// Who recorded it.
  final String actor;

  /// Links to where it came from: conversation, deadline, note, causelist_item...
  final Map<String, dynamic> refs;

  /// Kind-specific: outcomes, next_date, court_hall, item_no.
  final Map<String, dynamic> data;

  /// The day it happened (or will), as the web shows it (the UTC date).
  CalendarDay? get day => CalendarDay.ofUtc(date);

  Fields get _data => Fields(data);

  String get courtHall => _data.str('court_hall');
  String get itemNo => _data.str('item_no');

  /// Outcomes recorded for a hearing, as stored (wire values or labels).
  List<String> get outcomes => [
    for (final o in _data.list('outcomes'))
      if (o is String && o.trim().isNotEmpty) o.trim(),
  ];

  /// The next date a hearing outcome gave, when it gave one.
  CalendarDay? get nextDate => CalendarDay.tryParse(_data.data['next_date']);

  String ref(String key) => Fields(refs).str(key);

  bool get suggested => status == MatterEventStatus.suggested;
  bool get dismissed => status == MatterEventStatus.dismissed;
}
