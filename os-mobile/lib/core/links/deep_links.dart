import 'package:go_router/go_router.dart';

import '../../app/routes.dart';

/// Links from outside the app: a tapped notice, a universal or app link
/// (`https://<site>/m/...`) and the app's own scheme (`councilgptos://...`).
///
/// All of them go through [appLocationFor] (`lib/app/routes.dart`), the one
/// resolver the router's redirect also uses, so a link means the same place
/// whichever way it arrived: `/m/approvals/abc` from a notice,
/// `https://app.us.councilgpt.com/m/approvals/abc` from Mail and
/// `councilgptos://approvals/abc` all open `/approvals/abc`.
abstract final class DeepLinks {
  /// The app location [raw] opens, or null when it is not a link to a place in
  /// the app (a web address that is not under `/m`, a path the app does not
  /// have, something that does not parse).
  static Uri? resolve(String raw) {
    final text = raw.trim();
    if (text.isEmpty) return null;
    final uri = Uri.tryParse(text);
    if (uri == null) return null;
    if (uri.hasScheme && !const {'http', 'https', 'councilgptos'}.contains(uri.scheme)) return null;
    // A bare path from a notice must be one of ours, behind `/m`.
    if (!uri.hasScheme && !(uri.path == '/m' || uri.path.startsWith('/m/'))) return null;
    final local = appLocationFor(uri);
    if (local == null) return null;
    // `/m/` is the front door, as the router treats `/`.
    if (local.path == '/') return Uri(path: AppRoutes.today);
    return isAppPath(local.path) ? local : null;
  }

  /// Where a tapped notice opens. Its `link` (from the server's
  /// `engine/src/workflow/push.ts`) when that is a place in the app; otherwise
  /// the record it names, by kind; otherwise Today. Never throws.
  static String forNotice(Map<String, String> data) {
    final link = resolve(data['link'] ?? '');
    if (link != null) return link.toString();
    final record = data['record'] ?? '';
    final matter = data['matter'] ?? '';
    bool ok(String id) => RegExp(r'^[A-Za-z0-9_-]{1,64}$').hasMatch(id);
    return switch (data['kind']) {
      'approval' when ok(record) => AppRoutes.approval(record),
      'lisa_reply' when ok(matter) => AppRoutes.matter(matter, tab: 'lisa'),
      'plan_step' when ok(matter) => AppRoutes.matter(matter, tab: 'plan'),
      'deadline' when ok(matter) => AppRoutes.matter(matter, tab: 'court'),
      'lead' => AppRoutes.inbox,
      'browser' when ok(record) => AppRoutes.browserTask(record),
      // India pilot: the cause list is on Today; a conversation opens its
      // review; a call to the client lands on the matter's overview.
      'causelist' => AppRoutes.today,
      'conversation_ready' when ok(record) => AppRoutes.conversation(record),
      'client_call' when ok(matter) => AppRoutes.matter(matter, tab: 'overview'),
      // India pilot round 2.
      'hearing_update' when ok(matter) => AppRoutes.hearingUpdate(matter, hearing: ok(record) ? record : null),
      'hearing_update' => AppRoutes.hearings,
      'causelist_confirm' => AppRoutes.causelistConfirm,
      'ack_needed' when ok(record) => AppRoutes.ack(record),
      'closing_followup' when ok(matter) => AppRoutes.matter(matter, tab: 'closing'),
      'browser_needs_you' when ok(record) => AppRoutes.browserTask(record),
      _ => AppRoutes.today,
    };
  }

  /// Opens [location]. Signed in, a tab's pages switch the tab and anything
  /// else stacks on the current screen ([openPath]), so back returns to where
  /// the person was. Signed out, the router sends it through sign-in, which
  /// opens it afterwards.
  static void open(GoRouter router, String location, {required bool signedIn}) {
    if (signedIn) {
      openPath(router, location);
    } else {
      router.go(location);
    }
  }
}

/// True when [path] is one of the places a link may name
/// ([AppRoutes.linkPatterns]; `:name` matches one non-empty segment).
bool isAppPath(String path) {
  final segs = [for (final s in path.split('/')) if (s.isNotEmpty) s];
  for (final pattern in AppRoutes.linkPatterns) {
    final want = [for (final s in pattern.split('/')) if (s.isNotEmpty) s];
    if (want.length != segs.length) continue;
    var match = true;
    for (var i = 0; i < want.length && match; i++) {
      match = want[i].startsWith(':') || want[i] == segs[i];
    }
    if (match) return true;
  }
  return false;
}
