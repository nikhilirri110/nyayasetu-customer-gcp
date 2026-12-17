import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

enum HearingNoteOrigin implements WireEnum {
  typed('typed'),
  dictated('dictated'),
  voice('voice'),
  phone('phone'),
  none(''),
  unknown('?');

  const HearingNoteOrigin(this.wire);

  @override
  final String wire;

  static HearingNoteOrigin fromWire(Object? raw) => raw == null ? none : wireEnum(values, raw, unknown);
}

enum HearingNoteStatus implements WireEnum {
  saved('saved'),
  extracting('extracting'),
  extracted('extracted'),
  failed('failed'),
  unknown('');

  const HearingNoteStatus(this.wire);

  @override
  final String wire;

  static HearingNoteStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// What Lisa took from a note: the outcome and the next date.
@immutable
class HearingExtract {
  const HearingExtract({this.outcome = '', this.nextDate = '', this.proposals = 0});

  factory HearingExtract.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return HearingExtract(outcome: f.str('outcome'), nextDate: f.str('next_date'), proposals: f.integer('proposals'));
  }

  final String outcome;
  final String nextDate;

  /// How many changes Lisa suggested from the note.
  final int proposals;
}

/// A lawyer's note from a hearing (collection `hearing_notes`).
class HearingNote extends OsRecord {
  const HearingNote({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.user = '',
    this.hearing = '',
    this.heldOn,
    this.text = '',
    this.origin = HearingNoteOrigin.none,
    this.status = HearingNoteStatus.unknown,
    this.extracted,
    this.error = '',
  });

  factory HearingNote.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return HearingNote(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      user: f.str('user'),
      hearing: f.str('hearing'),
      heldOn: f.date('held_on'),
      text: f.str('text'),
      origin: HearingNoteOrigin.fromWire(f.data['origin']),
      status: HearingNoteStatus.fromWire(f.data['status']),
      extracted: f.sub('extracted') == null ? null : HearingExtract.fromJson(f.data['extracted']),
      error: f.str('error'),
    );
  }

  final String matter;
  final String user;

  /// The hearing deadline this note belongs to.
  final String hearing;
  final DateTime? heldOn;
  final String text;
  final HearingNoteOrigin origin;
  final HearingNoteStatus status;
  final HearingExtract? extracted;
  final String error;

  /// The hearing date as a calendar day. Stored at 12:00 UTC when the lawyer
  /// gives only a date; shown as the UTC date, like the web.
  CalendarDay? get heldDay => CalendarDay.ofUtc(heldOn);
}
