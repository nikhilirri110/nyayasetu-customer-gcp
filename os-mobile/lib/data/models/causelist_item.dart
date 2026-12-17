import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

/// The courts whose daily cause lists Lisa reads.
enum CourtCode implements WireEnum {
  tshc('TSHC'),
  aphc('APHC'),
  other('other'),
  none('');

  const CourtCode(this.wire);

  @override
  final String wire;

  static CourtCode fromWire(Object? raw) => wireEnum(values, raw, none);

  String get label => switch (this) {
    tshc => 'Telangana High Court',
    aphc => 'Andhra Pradesh High Court',
    other => 'Other court',
    none => '',
  };

  /// "TSHC", "APHC", for a tight line.
  String get short => switch (this) {
    tshc => 'TSHC',
    aphc => 'APHC',
    other => 'Other',
    none => '',
  };
}

/// One entry on a court's daily cause list that concerns the firm (collection `causelist_items`).
class CauselistItem extends OsRecord {
  const CauselistItem({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.day,
    this.court = CourtCode.none,
    this.courtHall = '',
    this.itemNo = '',
    this.caseNumber = '',
    this.bench = const [],
    this.heading = '',
    this.section = '',
    this.petitioner = '',
    this.respondent = '',
    this.petAdvocates = const [],
    this.resAdvocates = const [],
    this.hearing = '',
    this.matter = '',
    this.users = const [],
    this.removedAt,
    this.suggest = const [],
    this.confirmState = const {},
  });

  factory CauselistItem.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return CauselistItem(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      day: CalendarDay.tryParse(f.data['date']),
      court: CourtCode.fromWire(f.data['court_code']),
      courtHall: f.str('court_hall'),
      itemNo: f.str('item_no'),
      caseNumber: f.str('case_number'),
      bench: _texts(f.list('bench')),
      heading: f.str('heading'),
      section: f.str('section'),
      petitioner: f.str('petitioner'),
      respondent: f.str('respondent'),
      petAdvocates: _texts(f.list('pet_advocates')),
      resAdvocates: _texts(f.list('res_advocates')),
      hearing: f.str('hearing'),
      matter: f.str('matter'),
      users: f.strings('users'),
      removedAt: f.date('removed_at'),
      suggest: f.objects('suggest', CauselistSuggestion.fromJson),
      confirmState: {
        for (final e in f.map('confirm_state').entries)
          if (e.value is String) e.key: e.value as String,
      },
    );
  }

  final String firm;

  /// The day the list is for, as printed (no zone).
  final CalendarDay? day;
  final CourtCode court;
  final String courtHall;

  /// The serial number on the list.
  final String itemNo;
  final String caseNumber;

  /// The judges.
  final List<String> bench;
  final String heading;
  final String section;
  final String petitioner;
  final String respondent;
  final List<String> petAdvocates;
  final List<String> resAdvocates;

  /// The hybrid-hearing line, as printed.
  final String hearing;

  /// The matter it belongs to; empty when it matched only a name on the list.
  final String matter;

  /// The people it was matched to by name.
  final List<String> users;

  /// When a later read of the same court hall no longer had it. Nothing is
  /// deleted; the flag clears if it comes back.
  final DateTime? removedAt;

  /// Fuzzy name matches waiting for the advocate to say "that is me" or not.
  final List<CauselistSuggestion> suggest;

  /// Each person's answer: `me`, `not_me`, `my_case` or `added`.
  final Map<String, String> confirmState;

  /// The suggestion for [userId] still waiting for an answer, if any.
  CauselistSuggestion? pendingFor(String userId) {
    if (userId.isEmpty || (confirmState[userId] ?? '').isNotEmpty) return null;
    return suggest.where((s) => s.user == userId).firstOrNull;
  }

  /// Not in the latest list (`removed_at`, or the engine's older marker at the
  /// start of the hearing line: `removedPrefix`).
  bool get removed => removedAt != null || hearing.startsWith(removedPrefix);

  /// "Ravi Kumar v. State of Telangana".
  String get parties => [petitioner.trim(), respondent.trim()].where((s) => s.isNotEmpty).join(' v. ');

  /// The item number as a number, for ordering (unknown last).
  int get itemOrder => int.tryParse(RegExp(r'\d+').firstMatch(itemNo)?.group(0) ?? '') ?? 1 << 30;

  /// The court hall as a number when it is one, for ordering.
  int get hallOrder => int.tryParse(RegExp(r'\d+').firstMatch(courtHall)?.group(0) ?? '') ?? 1 << 30;
}

/// A name on a cause list that may be one of the firm's advocates: the exact
/// printed string and how close it is (0..1).
@immutable
class CauselistSuggestion {
  const CauselistSuggestion({required this.user, required this.printed, this.score = 0});

  factory CauselistSuggestion.fromJson(Fields f) => CauselistSuggestion(user: f.str('user'), printed: f.str('printed'), score: f.number('score'));

  final String user;
  final String printed;
  final double score;
}

/// How the engine marks a hearing line whose item left the list; must match
/// `REMOVED_PREFIX` in `engine/src/workflow/causelist.ts` and `lib/os/causelist.ts`.
const removedPrefix = 'Not in the latest list';

/// By court, then court hall, then item number: the order a day in court goes.
int compareCauselistItems(CauselistItem a, CauselistItem b) {
  final c = a.court.index.compareTo(b.court.index);
  if (c != 0) return c;
  final h = a.hallOrder.compareTo(b.hallOrder);
  if (h != 0) return h;
  final hallText = a.courtHall.compareTo(b.courtHall);
  if (hallText != 0) return hallText;
  return a.itemOrder.compareTo(b.itemOrder);
}

List<String> _texts(List<dynamic> raw) => [
  for (final x in raw)
    if (x is String && x.trim().isNotEmpty) x.trim() else if (x is Map && (x['name'] is String) && (x['name'] as String).trim().isNotEmpty) (x['name'] as String).trim(),
];

/// A case number as the server stores it: `W.P.No.1234 of 2026` and
/// `WP 1234/2026` both become `WP/1234/2026`. Text that does not read as a
/// case number comes back trimmed and upper-cased, for the server to judge.
String normalizeCaseNumber(String raw) {
  final s = raw.trim().toUpperCase();
  if (s.isEmpty) return '';
  final m = RegExp(r'^([A-Z][A-Z.()\s]*?)\s*(?:NO\.?|NOS\.?)?\s*[.:\-/ ]*\s*(\d+)\s*(?:OF|/|-|\s)\s*(\d{4})$').firstMatch(s);
  if (m == null) return s.replaceAll(RegExp(r'\s+'), ' ');
  final type = m[1]!.replaceAll(RegExp(r'[.()\s]'), '');
  if (type.isEmpty) return s;
  return '$type/${int.parse(m[2]!)}/${m[3]}';
}
