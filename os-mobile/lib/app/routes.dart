import 'package:go_router/go_router.dart';

/// Every place in the app a link can open, and how a link from outside (a
/// push, a universal link, `councilgptos://`) becomes one of them.
///
/// The paths are the web's, minus its `/m` prefix: a push for
/// `/m/approvals/abc` opens `/approvals/abc` here.
abstract final class AppRoutes {
  static const signIn = '/sign-in';

  /// Signed in with no firm (the platform owner): nothing to show on a phone.
  static const platformOnly = '/platform';

  static const today = '/today';
  static const matters = '/matters';
  static const newMatter = '/matters/new';
  static const approvals = '/approvals';
  static const inbox = '/inbox';
  static const calendar = '/calendar';
  static const work = '/work';
  static const library = '/library';
  static const browser = '/browser';
  static const admin = '/admin';
  static const settings = '/settings';

  /// The advocate's identity (names on cause lists, numbers, courts). The old
  /// "Name on cause lists" address, `/settings/causelist`, opens it too.
  static const identity = '/settings/identity';
  static const oldCauselistNames = '/settings/causelist';
  static const voice = '/voice';

  /// A conversation Lisa listened to (`/conversations/:id`).
  static const conversations = '/conversations';

  /// Every conversation the person recorded, and those discarded in the last
  /// 24 hours (restorable).
  static const recordings = '/recordings';
  static const discardedConversations = '/conversations/discarded';

  /// `councilgptos://drive-done`: the end of a Drive picker flow. Its web view
  /// normally catches it; if it reaches the router it simply closes.
  static const driveDone = '/drive-done';

  /// Every hearing of the day still waiting for its update (the evening push
  /// for more than one hearing, `/m/today?hearings=1`).
  static const hearings = '/hearings';

  /// "Is this you?" for cause-list entries Lisa matched by a guess at the name.
  static const causelistConfirm = '/causelist/confirm';

  /// An acknowledgement waiting for the advocate (`/acks/:id`).
  static const acks = '/acks';

  /// An invitation or reset link; the code is handled by the sign-in controller.
  static const invitePattern = '/invite/:code';

  static String matter(String id, {String? tab, String? issue, String? doc, String? view}) => _withQuery('$matters/${Uri.encodeComponent(id)}', {
    'tab': tab,
    'issue': issue,
    'doc': doc,
    'view': view,
  });

  /// The evening update for one hearing ([hearing] is its deadline id).
  static String hearingUpdate(String matterId, {String? hearing}) =>
      _withQuery('$matters/${Uri.encodeComponent(matterId)}/hearing-update', {'h': hearing});

  static String ack(String id) => '$acks/${Uri.encodeComponent(id)}';

  static String approval(String id) => '$approvals/${Uri.encodeComponent(id)}';
  static String inboxItem(String id) => '$inbox/${Uri.encodeComponent(id)}';
  static String workProduct(String id) => '$work/${Uri.encodeComponent(id)}';
  static String browserTask(String id) => '$browser/${Uri.encodeComponent(id)}';
  static String invite(String code) => '/invite/${Uri.encodeComponent(code)}';
  static String conversation(String id) => '$conversations/${Uri.encodeComponent(id)}';

  /// The paths a link may name, as patterns, in the order the router checks them.
  /// `deep_link_paths_resolve_to_routes` walks this list.
  static const linkPatterns = <String>[
    '/today',
    '/matters',
    '/matters/new',
    '/matters/:id',
    '/matters/:id/hearing-update',
    '/approvals',
    '/approvals/:id',
    '/inbox',
    '/inbox/:id',
    '/calendar',
    '/work',
    '/work/:id',
    '/library',
    '/browser',
    '/browser/:id',
    '/admin',
    '/settings',
    identity,
    oldCauselistNames,
    '/voice',
    '/recordings',
    '/conversations/discarded',
    '/conversations/:id',
    hearings,
    causelistConfirm,
    '/acks/:id',
    driveDone,
    invitePattern,
  ];
}

String _withQuery(String path, Map<String, String?> query) {
  final kept = {
    for (final e in query.entries)
      if (e.value != null && e.value!.isNotEmpty) e.key: e.value!,
  };
  return kept.isEmpty ? path : Uri(path: path, queryParameters: kept).toString();
}

/// The app's own location for a link from outside, or [uri] unchanged (as a
/// location) when it already is one.
///
///  * `councilgptos://approvals/abc?x=1` -> `/approvals/abc?x=1` (the first
///    word parses as a "host")
///  * `https://app.us.councilgpt.com/m/matters/abc?tab=lisa` -> `/matters/abc?tab=lisa`
///  * `/m/inbox` -> `/inbox`; `/m` alone -> `/today`
///
/// Null when [uri] is a web address that is not one of ours (it does not start
/// with `/m`), so the caller can ignore it.
Uri? appLocationFor(Uri uri) {
  var path = uri.path;
  if (uri.scheme == 'councilgptos') {
    // `councilgptos:///today` has no host; `councilgptos://today` has one.
    path = '/${uri.host}${uri.path}'.replaceAll(RegExp(r'/{2,}'), '/');
  } else if (uri.scheme == 'http' || uri.scheme == 'https') {
    if (!_hasMobilePrefix(path)) return null;
    path = _stripMobilePrefix(path);
  } else {
    path = _hasMobilePrefix(path) ? _stripMobilePrefix(path) : path;
  }
  if (path.length > 1 && path.endsWith('/')) path = path.substring(0, path.length - 1);
  if (path.isEmpty) path = '/';
  // An invitation link also says which site it is for; keep that so the sign-in
  // controller can switch region (or refuse an address that is not one of ours).
  final web = uri.scheme == 'http' || uri.scheme == 'https';
  if (web && path.startsWith('/invite/') && uri.host.isNotEmpty) {
    return Uri(path: path, queryParameters: {'at': uri.authority.toLowerCase()});
  }
  return Uri(path: path, query: uri.hasQuery ? uri.query : null);
}

bool _hasMobilePrefix(String path) => path == '/m' || path.startsWith('/m/');

String _stripMobilePrefix(String path) {
  final rest = path.substring(2);
  return rest.isEmpty ? '/today' : rest;
}

/// A `from` value from the sign-in address: only a path inside the app counts.
String? safeReturnPath(String? from) {
  if (from == null || from.isEmpty || !from.startsWith('/') || from.startsWith('//')) return null;
  final path = Uri.tryParse(from)?.path;
  if (path == null || path == AppRoutes.signIn || path == AppRoutes.platformOnly || path == '/') return null;
  return from;
}

/// Opens [path]: a tab's own pages with `go` (the tab switches and the screen
/// stacks on it), everything else with `push` so back returns to where the
/// person was.
void openPath(GoRouter router, String path) {
  final first = Uri.parse(path).pathSegments.firstOrNull;
  final tabOwned = const {'today', 'matters', 'approvals', 'inbox', 'calendar', 'work'}.contains(first) && Uri.parse(path).path != AppRoutes.newMatter;
  if (tabOwned) {
    router.go(path);
  } else {
    router.push(path);
  }
}

/// The location of the screen on top, with its query. The router's own `uri`
/// leaves out screens opened with `push` (Library, Settings, a new matter,
/// Lisa voice), so this looks at the last match, inside the tabs too.
String topLocation(GoRouter router) {
  final config = router.routerDelegate.currentConfiguration;
  RouteMatchBase? last = config.matches.isEmpty ? null : config.matches.last;
  while (last is ShellRouteMatch) {
    last = last.matches.isEmpty ? null : last.matches.last;
  }
  if (last is ImperativeRouteMatch) return last.matches.uri.toString();
  return config.uri.toString();
}
