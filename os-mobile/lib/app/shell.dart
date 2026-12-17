import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/me.dart';
import '../features/approvals/pending_approvals.dart';
import '../features/auth/auth_controller.dart';
import '../features/inbox/inbox_badge.dart';
import '../features/listening/listening_bar.dart' show ListeningMiniBar;
import '../ui/toast.dart';
import '../core/ui/adaptive/native_ui.dart';
import 'lisa_orb.dart';
import 'native_tab_bar.dart';
import 'tab_bar.dart';

/// The signed-in frame: the four tabs (each keeps its own place when you leave
/// it) with the bar and the Lisa orb underneath.
class AppShell extends ConsumerStatefulWidget {
  const AppShell({super.key, required this.navigationShell, required this.location});

  final StatefulNavigationShell navigationShell;

  /// The path on screen, to tell which page of the fourth tab's branch it is.
  final String location;

  @override
  ConsumerState<AppShell> createState() => _AppShellState();
}

class _AppShellState extends ConsumerState<AppShell> {
  /// Today, Matters, Approvals, then Inbox, Calendar or Work as the firm has it.
  List<TabItem> _tabs() => [todayTab, mattersTab, approvalsTab, fourthTab(ref.watch(firmProvider.select((f) => f?.features)))];

  /// The fourth branch also holds Calendar and Work (they are tabs when the
  /// firm has no email sorting, and pages reached from the account sheet when it
  /// has). Only the page the bar names counts as its tab.
  int _selected(List<TabItem> tabs) {
    final index = widget.navigationShell.currentIndex;
    if (index < 3) return index;
    final root = tabs[3].path;
    return widget.location == root || widget.location.startsWith('$root/') ? 3 : -1;
  }

  void _select(int index, List<TabItem> tabs) {
    final shell = widget.navigationShell;
    final same = index == _selected(tabs);
    if (!same) HapticFeedback.selectionClick();
    if (index == 3) {
      // Always its first screen: the branch may be showing another page of it.
      context.go(tabs[3].path);
    } else {
      // Tapping the tab you are on goes back to its first screen.
      shell.goBranch(index, initialLocation: same);
    }
  }

  void _showNotice(String? notice) {
    if (notice == null) return;
    // A one-time line from signing in, such as how many recovery codes are left.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(signInNoticeProvider.notifier).set(null);
      AppToast.show(context, notice);
    });
  }

  @override
  void initState() {
    super.initState();
    _showNotice(ref.read(signInNoticeProvider));
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(signInNoticeProvider, (_, notice) => _showNotice(notice));
    final tabs = _tabs();
    final badges = [0, 0, ref.watch(pendingApprovalCountProvider), tabs[3] == inboxTab ? ref.watch(inboxBadgeProvider) : 0];
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    final flutterBar = AppTabBar(tabs: tabs, selected: _selected(tabs), onSelect: (i) => _select(i, tabs), orb: const LisaOrb(), badges: badges);
    final Widget bar = ios && NativeUi.nativeTabBar
        ? NativeTabBar(
            tabs: tabs,
            selected: _selected(tabs),
            onSelect: (i) => _select(i, tabs),
            onLisa: () => ref.read(lisaOrbTapProvider)(context, ref),
            onLisaLong: () => lisaLongPress(context, ref),
            badges: badges,
            placeholder: flutterBar,
          )
        : flutterBar;
    return Scaffold(
      extendBody: true,
      body: widget.navigationShell,
      bottomNavigationBar: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // While Lisa listens, one tap back to the conversation from any tab.
          const ListeningMiniBar(),
          bar,
        ],
      ),
    );
  }
}
