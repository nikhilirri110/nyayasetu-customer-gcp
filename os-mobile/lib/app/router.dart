import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/api/api_client.dart' show UploadFile;
import '../core/me.dart';
import '../core/pb/pb_client.dart';
import '../features/acks/ack_sheet.dart';
import '../features/admin/admin_screen.dart';
import '../features/approvals/approval_screen.dart';
import '../features/approvals/approvals_screen.dart';
import '../features/auth/auth_controller.dart';
import '../features/auth/auth_flow_screen.dart';
import '../features/browser/browser_screen.dart';
import '../features/browser/browser_task_screen.dart';
import '../features/calendar/calendar_screen.dart';
import '../features/causelist/confirm_screen.dart';
import '../features/hearing_update/hearing_update_screen.dart';
import '../features/inbox/inbox_item_screen.dart';
import '../features/inbox/inbox_screen.dart';
import '../features/library/library_screen.dart';
import '../features/listening/conversation_screen.dart';
import '../features/listening/recordings_screen.dart';
import '../features/matters/matter_screen.dart';
import '../features/matters/matters_screen.dart';
import '../features/matters/new_matter_screen.dart';
import '../features/identity/identity_page.dart' show IdentityPage;
import '../features/settings/settings_screen.dart';
import '../features/today/today_screen.dart';
import '../features/voice/voice_screen.dart';
import '../features/work/work_product_screen.dart';
import '../features/work/work_screen.dart';
import '../ui/empty_state.dart';
import '../ui/gallery.dart';
import 'feature_gate.dart';
import 'invite_link_screen.dart';
import 'platform_only_screen.dart';
import 'root_navigator.dart';
import 'routes.dart';
import 'screen_frame.dart';
import 'shell.dart';

export 'root_navigator.dart' show rootNavigatorKey;


/// What the router needs to know about who is using the app.
@immutable
class SessionView {
  const SessionView({required this.signedIn, this.seeingRecoveryCodes = false, this.hasFirm = true});

  final bool signedIn;

  /// Signed in, but the one-time recovery codes are still on screen.
  final bool seeingRecoveryCodes;

  /// A signed-in person with no firm is the platform owner.
  final bool hasFirm;
}

/// Where [uri] must go instead, or null to show it as it is.
///
///  * a link from outside (`councilgptos://...`, `/m/...`) becomes the app's own path
///  * signed out: the sign-in flow, remembering where the person was headed
///  * recovery codes on screen: stay on them
///  * no firm: the "on the web" screen
///  * invitation links are open to everyone; their screen decides what they do
String? appRedirect(Uri uri, SessionView session, {bool gallery = false}) {
  final local = appLocationFor(uri);
  if (local == null) return AppRoutes.today;
  if (uri.hasScheme || uri.hasAuthority || local.path != uri.path || local.query != uri.query) return local.toString();

  final path = uri.path;
  if (gallery && path == UiGallery.route) return null;
  if (path.startsWith('/invite/') || path == AppRoutes.driveDone) return null;

  if (!session.signedIn) {
    if (path == AppRoutes.signIn) return null;
    return Uri(path: AppRoutes.signIn, queryParameters: _headedFor(uri)).toString();
  }
  if (session.seeingRecoveryCodes) {
    // Stay on the codes; a link that arrives meanwhile waits in `from`.
    if (path == AppRoutes.signIn) return null;
    return Uri(path: AppRoutes.signIn, queryParameters: _headedFor(uri)).toString();
  }
  if (!session.hasFirm) return path == AppRoutes.platformOnly ? null : AppRoutes.platformOnly;
  if (path == AppRoutes.signIn) return safeReturnPath(uri.queryParameters['from']) ?? AppRoutes.today;
  if (path == AppRoutes.platformOnly || path == '/') return AppRoutes.today;
  return null;
}

/// The `from` of a sign-in address: where the person was going, unless that is
/// just the front door.
Map<String, String>? _headedFor(Uri uri) => uri.path == '/' || uri.path == AppRoutes.today ? null : {'from': uri.toString()};

/// Tells the router to look at its redirect again.
class _RouterRefresh extends ChangeNotifier {
  void poke() => notifyListeners();
}

/// The app's router. Rebuilt never: it listens to the session and re-checks
/// where the person may be whenever it changes.
final routerProvider = Provider<GoRouter>((ref) {
  final refresh = _RouterRefresh();
  ref.onDispose(refresh.dispose);
  ref.listen(authStateProvider, (_, _) => refresh.poke());
  ref.listen(authControllerProvider.select((f) => f.stage == AuthStage.recoveryCodes), (_, _) => refresh.poke());
  ref.listen(meProvider.select((u) => u?.firm.isNotEmpty ?? true), (_, _) => refresh.poke());

  final gallery = kDebugMode && const bool.fromEnvironment('UI_GALLERY');
  final router = GoRouter(
    navigatorKey: rootNavigatorKey,
    initialLocation: gallery ? UiGallery.route : AppRoutes.today,
    refreshListenable: refresh,
    redirect: (context, state) => appRedirect(
      state.uri,
      SessionView(
        signedIn: ref.read(authStateProvider) != null,
        seeingRecoveryCodes: ref.read(authControllerProvider).stage == AuthStage.recoveryCodes,
        hasFirm: ref.read(meProvider)?.firm.isNotEmpty ?? true,
      ),
      gallery: kDebugMode,
    ),
    errorBuilder: (context, state) => const _NotFoundScreen(),
    routes: [
      GoRoute(path: '/', builder: (_, _) => const SizedBox.shrink()),
      GoRoute(path: AppRoutes.signIn, builder: (_, _) => const AuthFlowScreen()),
      GoRoute(path: AppRoutes.platformOnly, builder: (_, _) => const PlatformOnlyScreen()),
      GoRoute(
        path: AppRoutes.invitePattern,
        builder: (_, state) => InviteLinkScreen(code: state.pathParameters['code']!, at: state.uri.queryParameters['at']),
      ),
      if (kDebugMode) GoRoute(path: UiGallery.route, builder: (_, _) => const UiGallery()),
      StatefulShellRoute.indexedStack(
        builder: (context, state, shell) => AppShell(navigationShell: shell, location: state.uri.path),
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.today,
                // The evening push for several hearings (`/m/today?hearings=1`).
                redirect: (_, state) => state.uri.path == AppRoutes.today && state.uri.queryParameters['hearings'] == '1' ? AppRoutes.hearings : null,
                builder: (_, _) => const TodayScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.matters,
                builder: (_, _) => const MattersScreen(),
                routes: [
                  // `new` before `:id`, so it is not read as a matter.
                  GoRoute(path: 'new', parentNavigatorKey: rootNavigatorKey, builder: (_, state) => NewMatterScreen(
                      lead: state.uri.queryParameters['lead'],
                      files: state.extra is List<UploadFile> ? state.extra! as List<UploadFile> : const [],
                      caseNumber: state.uri.queryParameters['case_numbers'],
                      court: state.uri.queryParameters['court'],
                      name: state.uri.queryParameters['name'],
                    )),
                  GoRoute(
                    path: ':id',
                    parentNavigatorKey: rootNavigatorKey,
                    builder: (_, state) => MatterScreen(
                      id: state.pathParameters['id']!,
                      tab: state.uri.queryParameters['tab'],
                      issue: state.uri.queryParameters['issue'],
                      doc: state.uri.queryParameters['doc'],
                      view: state.uri.queryParameters['view'],
                    ),
                    routes: [
                      GoRoute(
                        path: 'hearing-update',
                        parentNavigatorKey: rootNavigatorKey,
                        builder: (_, state) => HearingUpdateScreen(matterId: state.pathParameters['id']!, hearing: state.uri.queryParameters['h']),
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.approvals,
                // The web's `/approvals?id=` opens one approval: here it is its own page.
                redirect: (_, state) {
                  final id = state.uri.queryParameters['id'];
                  return state.uri.path == AppRoutes.approvals && id != null && id.isNotEmpty ? AppRoutes.approval(id) : null;
                },
                builder: (_, state) => ApprovalsScreen(tab: state.uri.queryParameters['tab']),
                routes: [
                  GoRoute(
                    path: ':id',
                    parentNavigatorKey: rootNavigatorKey,
                    builder: (_, state) => ApprovalScreen(id: state.pathParameters['id']!),
                  ),
                ],
              ),
            ],
          ),
          // The fourth tab: Inbox, or Calendar or Work when the firm has no email
          // sorting (see `fourthTab`). One branch, so each keeps its place.
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.inbox,
                builder: (_, _) => inboxGate(asTab: true, child: const InboxScreen()),
                routes: [
                  GoRoute(
                    path: ':id',
                    parentNavigatorKey: rootNavigatorKey,
                    builder: (_, state) => inboxGate(asTab: false, child: InboxItemScreen(id: state.pathParameters['id']!)),
                  ),
                ],
              ),
              GoRoute(path: AppRoutes.calendar, builder: (_, _) => calendarGate(asTab: true, child: const CalendarScreen())),
              GoRoute(
                path: AppRoutes.work,
                builder: (_, _) => const WorkScreen(),
                routes: [
                  GoRoute(
                    path: ':id',
                    parentNavigatorKey: rootNavigatorKey,
                    builder: (_, state) => WorkProductScreen(id: state.pathParameters['id']!),
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
      GoRoute(path: AppRoutes.library, builder: (_, _) => const LibraryScreen()),
      GoRoute(
        path: AppRoutes.browser,
        builder: (_, _) => const BrowserScreen(),
        routes: [GoRoute(path: ':id', builder: (_, state) => BrowserTaskScreen(id: state.pathParameters['id']!))],
      ),
      GoRoute(path: AppRoutes.admin, builder: (_, _) => const AdminScreen()),
      GoRoute(path: AppRoutes.settings, builder: (_, _) => const SettingsScreen()),
      GoRoute(path: AppRoutes.identity, builder: (_, _) => const IdentityPage()),
      // The retired "Name on cause lists" page: its address opens the identity page.
      GoRoute(path: AppRoutes.oldCauselistNames, redirect: (_, _) => AppRoutes.identity),
      GoRoute(path: AppRoutes.voice, builder: (_, _) => const VoiceScreen()),
      GoRoute(path: AppRoutes.recordings, builder: (_, _) => const RecordingsScreen()),
      // Before `:id`, which would take "discarded" for an id.
      GoRoute(path: AppRoutes.discardedConversations, builder: (_, _) => const DiscardedScreen()),
      GoRoute(path: '${AppRoutes.conversations}/:id', builder: (_, state) => ConversationScreen(id: state.pathParameters['id']!)),
      GoRoute(path: AppRoutes.hearings, builder: (_, _) => const HearingUpdateScreen()),
      GoRoute(path: AppRoutes.causelistConfirm, builder: (_, _) => const CauselistConfirmScreen()),
      GoRoute(path: '${AppRoutes.acks}/:id', builder: (_, state) => AckScreen(id: state.pathParameters['id']!)),
      GoRoute(path: AppRoutes.driveDone, builder: (_, _) => const _DriveDoneScreen()),
    ],
  );
  ref.onDispose(router.dispose);
  return router;
});

/// `councilgptos://drive-done` reached the router: nothing to show, so go back
/// to wherever the person was (or Today), with no error page.
class _DriveDoneScreen extends StatefulWidget {
  const _DriveDoneScreen();

  @override
  State<_DriveDoneScreen> createState() => _DriveDoneScreenState();
}

class _DriveDoneScreenState extends State<_DriveDoneScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      context.canPop() ? context.pop() : context.go(AppRoutes.today);
    });
  }

  @override
  Widget build(BuildContext context) => const Scaffold();
}

/// A link that points at nothing in the app.
class _NotFoundScreen extends StatelessWidget {
  const _NotFoundScreen();

  @override
  Widget build(BuildContext context) {
    return DetailScreen(
      title: 'Not found',
      child: EmptyState(
        icon: Icons.explore_off_outlined,
        title: "That page isn't in the app",
        body: 'The link may be old. Today has everything that needs you.',
        action: FilledButton(onPressed: () => context.go(AppRoutes.today), child: const Text('Go to Today')),
      ),
    );
  }
}
