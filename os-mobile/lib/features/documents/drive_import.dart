import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/typography.dart';
import '../../core/pb/pb_client.dart';
import '../../core/pb/secure_auth_store.dart';
import '../../core/site.dart';
import '../../ui/error_state.dart';

/// What the Google Drive page handed back (`councilgptos://drive-done?count=N`
/// or `?error=...`, see lib/os/drive-handoff.ts on the web).
class DriveResult {
  const DriveResult.added(this.count) : error = null;
  const DriveResult.failed(this.error) : count = 0;

  /// Documents added to the matter.
  final int count;

  /// What went wrong, in the page's own words, or null.
  final String? error;
}

/// The result in a `councilgptos://drive-done` address, or null when [uri] is
/// anything else.
DriveResult? parseDriveDone(Uri uri) {
  if (uri.scheme != 'councilgptos' || uri.host != 'drive-done') return null;
  final error = uri.queryParameters['error'];
  if (error != null && error.trim().isNotEmpty) return DriveResult.failed(error.trim());
  final count = int.tryParse(uri.queryParameters['count'] ?? '');
  if (count == null || count < 0) return const DriveResult.failed('Nothing was added');
  return DriveResult.added(count);
}

/// The address of the hosted Drive picker page. The session token travels in
/// the fragment only: it is never sent to a server and never reaches a log.
Uri driveImportUri(String baseUrl, {required String token, required String matterId}) {
  return Uri.parse('$baseUrl/m/drive-picker#t=${Uri.encodeQueryComponent(token)}&matter=${Uri.encodeQueryComponent(matterId)}');
}

/// Whether the Drive page may go to [uri]. The page carries the session token
/// in its first address, so a page of ours may only ever stay on our own site:
/// a main-frame move anywhere else (a link, a script, a pop-up, which arrives
/// here as a main-frame load) is refused. Google's picker is a frame inside our
/// page and needs no top-level address of its own, so frames are left alone.
bool driveNavigationAllowed(Uri uri, Uri site, {required bool mainFrame}) {
  if (!mainFrame) return true;
  if (uri.scheme == 'about') return uri.toString() == 'about:blank';
  return uri.scheme == site.scheme && uri.host == site.host && uri.port == site.port;
}

/// Asked before each page load. False stops it. [mainFrame] is false for frames inside the page.
typedef DriveNavigation = bool Function(Uri uri, {required bool mainFrame});

/// Builds the browser pane. [onLoaded] is called when the page has loaded and
/// [onFailed] when the page itself could not be loaded.
typedef DriveWebViewBuilder = Widget Function(
  BuildContext context,
  Uri start, {
  required DriveNavigation onNavigate,
  required VoidCallback onLoaded,
  required VoidCallback onFailed,
});

final driveWebViewBuilderProvider = Provider<DriveWebViewBuilder>((ref) => _realWebView);

/// Wipes what the Drive page left in the web view: its local storage, cache and
/// cookies. The page is handed the session token, so nothing it kept may
/// outlive it. This is the app's only web view, so wiping all of it is safe.
final driveWebDataCleanerProvider = Provider<Future<void> Function()>((ref) => clearDriveWebData);

Future<void> clearDriveWebData() async {
  try {
    final c = WebViewController();
    await c.clearLocalStorage();
    await c.clearCache();
  } catch (_) {
    // Nothing to clear on this platform.
  }
  try {
    await WebViewCookieManager().clearCookies();
  } catch (_) {
    // Nothing to clear on this platform.
  }
}

/// Google Drive import: Google's own file picker, in a page of ours inside the
/// app (Google's picker needs a web page). Closes by itself when the page says
/// it is done, with a [DriveResult]; closing it by hand returns null.
class DriveImportScreen extends ConsumerStatefulWidget {
  const DriveImportScreen({super.key, required this.matterId});

  final String matterId;

  /// Opens the picker over everything. Completes with what was added, or null if closed by hand.
  static Future<DriveResult?> show(BuildContext context, String matterId) {
    final scope = ProviderScope.containerOf(context);
    return Navigator.of(context, rootNavigator: true).push<DriveResult>(
      MaterialPageRoute<DriveResult>(
        fullscreenDialog: true,
        builder: (_) => UncontrolledProviderScope(
          container: scope,
          child: DriveImportScreen(matterId: matterId),
        ),
      ),
    );
  }

  @override
  ConsumerState<DriveImportScreen> createState() => _DriveImportScreenState();
}

class _DriveImportScreenState extends ConsumerState<DriveImportScreen> {
  late final Future<void> Function() _clearWebData;
  Uri? _start;
  var _loading = true;
  var _closed = false;
  var _failed = false;
  var _attempt = 0;
  String? _problem;

  @override
  void initState() {
    super.initState();
    _clearWebData = ref.read(driveWebDataCleanerProvider); // read now: ref is gone by dispose
    _prepare();
  }

  @override
  void dispose() {
    // Closed by hand or by the hand-back: wipe what the page stored.
    _clearWebData();
    super.dispose();
  }

  Future<void> _prepare() async {
    final site = ref.read(siteProvider);
    final store = ref.read(authStoreProvider);
    // A token about to expire would lapse mid-import: renew it first. A session
    // the server no longer accepts ends here; not being able to reach it does not.
    var alive = true;
    try {
      alive = await refreshPbAuth(ref.read(pbProvider));
    } catch (_) {
      // Offline: carry on with the token we have.
    }
    if (!mounted) return;
    final token = alive && store.site == site.baseUrl ? store.token : '';
    setState(() {
      if (token.isEmpty) {
        _problem = 'Your session ended. Sign in again.';
      } else {
        _start = driveImportUri(site.baseUrl, token: token, matterId: widget.matterId);
      }
    });
  }

  /// False stops the page from going to [uri]. The hand-back closes the screen;
  /// everything else follows [driveNavigationAllowed].
  bool _navigate(Uri uri, {required bool mainFrame}) {
    if (mainFrame) {
      final done = parseDriveDone(uri);
      if (done != null) {
        if (!_closed) {
          _closed = true;
          Navigator.of(context).pop(done);
        }
        return false;
      }
    }
    return driveNavigationAllowed(uri, Uri.parse(ref.read(siteProvider).baseUrl), mainFrame: mainFrame);
  }

  void _loadFailed() {
    if (mounted && !_closed) {
      setState(() {
        _failed = true;
        _loading = false;
      });
    }
  }

  void _retry() => setState(() {
    _failed = false;
    _loading = true;
    _attempt++;
  });

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final builder = ref.watch(driveWebViewBuilderProvider);
    return Scaffold(
      appBar: AppBar(
        centerTitle: Theme.of(context).platform == TargetPlatform.iOS,
        title: Text('Add from Google Drive', style: text.title.copyWith(fontSize: 17)),
        leading: IconButton(
          tooltip: 'Close',
          constraints: const BoxConstraints(minWidth: kMinTouchTarget, minHeight: kMinTouchTarget),
          icon: const Icon(Icons.close),
          onPressed: () => Navigator.of(context).pop(),
        ),
      ),
      body: _problem != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(_problem!, textAlign: TextAlign.center, style: text.body),
              ),
            )
          : _start == null
          ? const Center(child: CircularProgressIndicator())
          : _failed
          ? ErrorState(
              title: "Couldn't open Google Drive",
              message: 'Check your connection, then try again.',
              icon: Icons.cloud_off_outlined,
              onRetry: _retry,
            )
          : Stack(
              children: [
                KeyedSubtree(
                  key: ValueKey(_attempt),
                  child: builder(
                    context,
                    _start!,
                    onNavigate: _navigate,
                    onLoaded: () {
                      if (_loading && mounted) setState(() => _loading = false);
                    },
                    onFailed: _loadFailed,
                  ),
                ),
                if (_loading) const Align(alignment: Alignment.topCenter, child: LinearProgressIndicator()),
              ],
            ),
    );
  }
}

Widget _realWebView(
  BuildContext context,
  Uri start, {
  required DriveNavigation onNavigate,
  required VoidCallback onLoaded,
  required VoidCallback onFailed,
}) {
  return _RealWebView(start: start, onNavigate: onNavigate, onLoaded: onLoaded, onFailed: onFailed);
}

class _RealWebView extends StatefulWidget {
  const _RealWebView({required this.start, required this.onNavigate, required this.onLoaded, required this.onFailed});

  final Uri start;
  final DriveNavigation onNavigate;
  final VoidCallback onLoaded;
  final VoidCallback onFailed;

  @override
  State<_RealWebView> createState() => _RealWebViewState();
}

class _RealWebViewState extends State<_RealWebView> {
  late final WebViewController _controller;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(
        NavigationDelegate(
          // A pop-up (window.open, target=_blank) is loaded into this web view
          // on both phones and so comes through here as a main-frame request:
          // one to another site is refused like any other.
          onNavigationRequest: (request) {
            final uri = Uri.tryParse(request.url);
            if (uri == null) return NavigationDecision.prevent;
            return widget.onNavigate(uri, mainFrame: request.isMainFrame) ? NavigationDecision.navigate : NavigationDecision.prevent;
          },
          onPageFinished: (_) => widget.onLoaded(),
          // Only the page itself: a picture or script that fails inside it is its own business.
          onWebResourceError: (error) {
            if (error.isForMainFrame ?? true) widget.onFailed();
          },
          onHttpError: (error) {
            final status = error.response?.statusCode ?? 0;
            if (status >= 400 && error.request?.uri.path == widget.start.path) widget.onFailed();
          },
        ),
      )
      ..loadRequest(widget.start);
  }

  @override
  Widget build(BuildContext context) => WebViewWidget(controller: _controller);
}
