import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/models.dart';
import 'pb/live.dart';
import 'pb/pb_client.dart';
import 'site.dart';

/// The signed-in person, or null when signed out.
final meProvider = Provider<OsUser?>((ref) {
  final record = ref.watch(authStateProvider);
  return record == null ? null : OsUser.fromRecord(record);
});

/// The signed-in person's own user record and whether it came from the server.
class FreshMe {
  const FreshMe(this.user, {required this.live});

  final OsUser user;

  /// True when [user] is the live record; false when the server could not be
  /// reached and [user] is the cached sign-in copy, which can be stale.
  final bool live;
}

/// The signed-in person's own user record, live from the server. The sign-in
/// copy ([meProvider]) is cached and can be stale: anything the person may have
/// changed on the web (cause-list names, enrolment number) reads this. Null
/// while it loads; the sign-in copy (not [FreshMe.live]) when the server cannot
/// be reached. Anything that writes back must require `live`.
final freshMeStateProvider = Provider<FreshMe?>((ref) {
  final me = ref.watch(meProvider);
  if (me == null || me.id.isEmpty) return null;
  final live = ref.watch(liveRecordProvider(LiveRecordQuery('users', me.id)));
  if (live.hasValue) return FreshMe(OsUser.fromRecord(live.value!), live: true);
  return live.hasError ? FreshMe(me, live: false) : null;
});

/// [freshMeStateProvider]'s person, live or cached (for display only).
final freshMeProvider = Provider<OsUser?>((ref) => ref.watch(freshMeStateProvider)?.user);

/// The person's firm, once it has loaded (cached copy first). Null when signed
/// out, when the person has no firm, or while the first load is under way.
final firmProvider = Provider<Firm?>((ref) {
  final me = ref.watch(meProvider);
  if (me == null || me.firm.isEmpty) return null;
  final record = ref.watch(liveRecordProvider(LiveRecordQuery('firms', me.firm))).value;
  return record == null ? null : Firm.fromRecord(record);
});

/// The India site (`app.in.councilgpt.com`), or a firm whose data lives in
/// India on another server (a custom address in development): the advocate's
/// day with cause lists, client calls in Telugu and Hindi, and Today ordered
/// for court.
final indiaSiteProvider = Provider<bool>((ref) {
  if (ref.watch(siteProvider) == Site.india) return true;
  return ref.watch(firmProvider.select((f) => f?.region == Region.india));
});
