import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

enum DeadlineKind implements WireEnum {
  signing('signing'),
  closing('closing'),
  internal('internal'),
  regulatory('regulatory'),
  contractual('contractual'),
  condition('condition'),
  hearing('hearing'),
  filing('filing'),
  other('other'),
  unknown('');

  const DeadlineKind(this.wire);

  @override
  final String wire;

  static DeadlineKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum DeadlineStatus implements WireEnum {
  open('open'),
  met('met'),
  missed('missed'),
  waived('waived'),
  unknown('');

  const DeadlineStatus(this.wire);

  @override
  final String wire;

  static DeadlineStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Where a date came from. Anything but manual is unconfirmed until a lawyer verifies it.
enum DeadlineOrigin implements WireEnum {
  manual('manual'),
  extracted('extracted'),
  email('email'),
  hearingNote('hearing_note'),
  calendar('calendar'),

  /// From the court's own cause list: verified when it lands.
  causelist('causelist'),

  /// Recorded in the evening hearing update: verified, the lawyer gave it.
  hearingUpdate('hearing_update'),

  /// Worked out by Lisa when a matter was decided (appeal and follow-up dates):
  /// unconfirmed until the advocate confirms it ([Deadline.confirmed]).
  closing('closing'),
  unknown('');

  const DeadlineOrigin(this.wire);

  @override
  final String wire;

  /// An empty value is a date a person typed in.
  static DeadlineOrigin fromWire(Object? raw) =>
      (raw == null || raw == '') ? manual : wireEnum(values, raw, unknown);
}

/// A date that matters on a matter (collection `deadlines`).
///
/// A deadline with no time of day is stored at 12:00 UTC and has [allDay] set.
/// Show [dueDay] for it, never the local conversion of [due], or it can land on
/// the day before or after.
class Deadline extends OsRecord {
  const Deadline({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.title = '',
    this.due,
    this.dueText = '',
    this.kind = DeadlineKind.unknown,
    this.status = DeadlineStatus.unknown,
    this.source = '',
    this.note = '',
    this.createdByLisa = false,
    this.origin = DeadlineOrigin.manual,
    this.verifiedBy = '',
    this.verifiedAt,
    this.court = '',
    this.assignee = '',
    this.allDay = false,
    this.itemNo = '',
    this.courtHall = '',
    this.bench = const [],
    this.outcome = const [],
    this.updatedBy = '',
    this.confirmed = false,
    this.rule = '',
  });

  factory Deadline.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Deadline(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      title: f.str('title'),
      due: f.date('due'),
      dueText: f.str('due_text'),
      kind: DeadlineKind.fromWire(f.data['kind']),
      status: DeadlineStatus.fromWire(f.data['status']),
      source: f.str('source'),
      note: f.str('note'),
      createdByLisa: f.boolean('created_by_lisa'),
      origin: DeadlineOrigin.fromWire(f.data['origin']),
      verifiedBy: f.str('verified_by'),
      verifiedAt: f.date('verified_at'),
      court: f.str('court'),
      assignee: f.str('assignee'),
      allDay: f.boolean('all_day'),
      itemNo: f.str('item_no'),
      courtHall: f.str('court_hall'),
      bench: [
        for (final b in f.list('bench'))
          if (b is String && b.trim().isNotEmpty) b.trim(),
      ],
      outcome: [
        for (final o in f.list('outcome'))
          if (o is String && o.trim().isNotEmpty) o.trim(),
      ],
      updatedBy: f.str('updated_by'),
      confirmed: f.boolean('confirmed'),
      rule: f.str('rule'),
    );
  }

  final String matter;
  final String title;

  /// The instant, in UTC.
  final DateTime? due;

  /// The date as the document words it, when Lisa read it from one.
  final String dueText;
  final DeadlineKind kind;
  final DeadlineStatus status;
  final String source;
  final String note;
  final bool createdByLisa;
  final DeadlineOrigin origin;
  final String verifiedBy;
  final DateTime? verifiedAt;
  final String court;
  final String assignee;
  final bool allDay;

  /// A listed hearing's item number and court hall, from the cause list.
  final String itemNo;
  final String courtHall;

  /// The judges, from the cause list.
  final List<String> bench;

  /// The outcomes recorded for a hearing (empty until the hearing update).
  final List<String> outcome;
  final String updatedBy;

  /// A date Lisa computed (an appeal deadline) that the advocate confirmed.
  final bool confirmed;

  /// The rules-table id that produced a computed date.
  final String rule;

  /// Lisa computed this date from the rules table and the advocate has not
  /// confirmed it: shown as her calculation, to check before relying on it.
  bool get isLisaCalculation => (origin == DeadlineOrigin.closing || rule.isNotEmpty) && !confirmed;

  /// The date to show: the UTC date for an all-day deadline, else the phone's local date.
  CalendarDay? get dueDay => dayOf(due, allDay: allDay);

  /// Lisa found the date and no lawyer has confirmed it yet.
  bool get unconfirmed => origin != DeadlineOrigin.manual && verifiedBy.isEmpty;
}
