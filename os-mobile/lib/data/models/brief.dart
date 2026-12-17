import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

enum BriefKind implements WireEnum {
  morning('morning'),
  evening('evening'),
  onDemand('on_demand'),
  unknown('');

  const BriefKind(this.wire);

  @override
  final String wire;

  static BriefKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum BriefItemKind implements WireEnum {
  hearing('hearing'),
  deadline('deadline'),
  task('task'),
  approval('approval'),
  proposal('proposal'),
  email('email'),
  event('event'),
  change('change'),
  stalled('stalled'),
  unknown('');

  const BriefItemKind(this.wire);

  @override
  final String wire;

  static BriefItemKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// One line of a brief.
@immutable
class BriefItem {
  const BriefItem({
    this.kind = BriefItemKind.unknown,
    this.title = '',
    this.when,
    this.allDay = false,
    this.matter = '',
    this.href = '',
    this.note = '',
  });

  factory BriefItem.fromFields(Fields f) => BriefItem(
    kind: BriefItemKind.fromWire(f.data['kind']),
    title: f.str('title'),
    when: f.date('when'),
    allDay: f.boolean('allDay'),
    matter: f.str('matter'),
    href: f.str('href'),
    note: f.str('note'),
  );

  final BriefItemKind kind;
  final String title;
  final DateTime? when;
  final bool allDay;
  final String matter;

  /// A web path such as `/matters/abc?tab=overview`.
  final String href;
  final String note;

  /// The date to show: the UTC date for an all-day item, else the phone's local date.
  CalendarDay? get day => dayOf(when, allDay: allDay);
}

/// A morning or evening brief (collection `briefs`).
class Brief extends OsRecord {
  const Brief({
    super.id,
    super.created,
    super.updated,
    this.kind = BriefKind.unknown,
    this.forDay,
    this.items = const [],
    this.text = '',
  });

  factory Brief.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Brief(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      kind: BriefKind.fromWire(f.data['kind']),
      forDay: CalendarDay.tryParse(f.data['for_date']),
      items: f.objects('items', BriefItem.fromFields),
      text: f.str('text'),
    );
  }

  final BriefKind kind;

  /// The day the brief is for. The server writes it as text (`2026-10-18`) in the
  /// user's own zone, so it is a calendar day, never an instant.
  final CalendarDay? forDay;
  final List<BriefItem> items;

  /// The brief written out, when Lisa wrote one.
  final String text;
}
