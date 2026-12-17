import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../matters/matter_controller.dart' show matterFilter;
import '../matters/shell_matters.dart';
import '../today/today_data.dart' show Part, todayNowProvider;

// ---------------------------------------------------------------------------
// Cause lists (spec 2.4): what the courts listed for the person's matters,
// read through PocketBase; names and case numbers saved through /api/os.
// ---------------------------------------------------------------------------

/// The person's listed items today and tomorrow (India's days, IST).
LiveQuery courtDaysQuery(CalendarDay today, CalendarDay tomorrow) => LiveQuery(
  'causelist_items',
  filter: 'date >= "${today.iso} 00:00:00.000Z" && date <= "${tomorrow.iso} 23:59:59.999Z"',
  sort: 'date,court_code,court_hall',
  perPage: 200,
);

/// Every item listed for a matter, latest list first.
LiveQuery matterCauselistQuery(String matterId) => LiveQuery('causelist_items', filter: matterFilter(matterId), sort: '-date', perPage: 50);

/// The day Today's court card is about and what is listed on it.
@immutable
class CourtDay {
  const CourtDay({required this.day, required this.tomorrow, this.items = const []});

  final CalendarDay day;

  /// The card is about tomorrow (nothing is listed today and tomorrow's list is out).
  final bool tomorrow;

  /// Ordered by court, court hall and item number.
  final List<CauselistItem> items;

  String get title => tomorrow ? 'Court tomorrow' : 'Court today';
}

/// Today's items for the person, in court order; tomorrow's when today has
/// none (the list for the next day is published the evening before). An item
/// is the person's when it is on one of their matters or matched their name.
CourtDay buildCourtDay({required List<CauselistItem> items, required CalendarDay today, required CalendarDay tomorrow, required String meId, required Set<String> myMatters}) {
  bool mine(CauselistItem i) => i.users.contains(meId) || (i.matter.isNotEmpty && myMatters.contains(i.matter));
  List<CauselistItem> on(CalendarDay d) => [for (final i in items) if (i.day == d && mine(i)) i]..sort(compareCauselistItems);
  final todays = on(today);
  if (todays.isNotEmpty) return CourtDay(day: today, tomorrow: false, items: todays);
  final next = on(tomorrow);
  if (next.isNotEmpty) return CourtDay(day: tomorrow, tomorrow: true, items: next);
  return CourtDay(day: today, tomorrow: false);
}

/// The date in India (IST, UTC+05:30, no daylight saving): cause lists are the
/// Indian courts' days, whatever zone the phone is in (the web uses IST too).
CalendarDay istDayOf(DateTime instant) => CalendarDay.ofUtc(instant.toUtc().add(const Duration(hours: 5, minutes: 30)))!;

final courtDayProvider = Provider<Part<CourtDay>>((ref) {
  final now = ref.watch(todayNowProvider);
  final today = istDayOf(now);
  final tomorrow = istDayOf(now.add(const Duration(days: 1)));
  final meId = ref.watch(meProvider.select((u) => u?.id ?? ''));
  final shell = ref.watch(shellMattersProvider);
  final v = ref.watch(liveListProvider(courtDaysQuery(today, tomorrow)));
  final rows = v.value;
  if (rows == null) return Part(CourtDay(day: today, tomorrow: false), loading: !v.hasError, error: v.error);
  return Part(
    buildCourtDay(
      items: [for (final r in rows) CauselistItem.fromRecord(r)],
      today: today,
      tomorrow: tomorrow,
      meId: meId,
      myMatters: shell.all.keys.toSet(),
    ),
  );
});

final matterCauselistProvider = Provider.autoDispose.family<List<CauselistItem>, String>((ref, matterId) {
  final rows = ref.watch(liveListProvider(matterCauselistQuery(matterId))).value ?? const [];
  return [for (final r in rows) CauselistItem.fromRecord(r)];
});

/// `POST /matters/:id/case-numbers`: the court and the case numbers Lisa looks for.
Future<void> saveCaseNumbers(OsApi api, String matterId, {required CourtCode court, required List<String> caseNumbers}) =>
    api.post<Object?>('/matters/${Uri.encodeComponent(matterId)}/case-numbers', {'court_code': court.wire, 'case_numbers': caseNumbers});

/// "Hall 3 · Item 14".
String hallAndItem(CauselistItem i) => [
  if (i.courtHall.isNotEmpty) RegExp(r'^\d+$').hasMatch(i.courtHall) ? 'Court hall ${i.courtHall}' : i.courtHall,
  if (i.itemNo.isNotEmpty) 'Item ${i.itemNo}',
].join(' · ');
