import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/error_state.dart';
import '../../ui/nested_overlap.dart';
import '../../ui/segmented_tabs.dart';
import '../../ui/skeleton.dart';
import '../../app/theme/spacing.dart';
import '../../app/ask_sheet.dart';
import '../../ui/lisa_mark.dart';
import '../matter_tabs/matter_actions.dart';
import '../matter_tabs/matter_tab_scope.dart';
import '../matter_tabs/matter_tabs.dart';
import 'matter_controller.dart';
import 'matter_header.dart';

/// A matter: its header (name, client and number, Lisa's state, health) over a
/// row of tabs, and the tab's content below. `?tab=` picks the tab. A matter the
/// person may not open says so in place.
class MatterScreen extends ConsumerWidget {
  const MatterScreen({super.key, required this.id, this.tab, this.issue, this.doc, this.view});

  final String id;

  /// `?tab=` from the link; anything unknown opens Overview.
  final String? tab;

  /// `?issue=`: an issue to open in the Issues tab.
  final String? issue;

  /// `?doc=`: a document to open in the Documents tab.
  final String? doc;

  /// `?view=`: how the tab shows its list (the Issues tab reads `changed`).
  final String? view;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final matter = ref.watch(matterProvider(id));
    final error = matter.error;
    // Told it may not (or no longer can) see the matter: say so, in place,
    // whatever was on screen. The person stays signed in.
    if (matter.hasError && error is ApiError && (error.isForbidden || error.isNotFound)) {
      return _NoAccess(id: id);
    }
    if (matter.hasValue) {
      return _Cockpit(key: ValueKey(id), id: id, tab: tab, issue: issue, doc: doc, view: view);
    }
    if (matter.hasError) {
      final offline = error is ApiError && error.isNetwork;
      return DetailScreen(
        title: terms.Matter,
        fallback: AppRoutes.matters,
        child: ErrorState(
          title: offline ? "You're offline" : "Couldn't open this ${terms.matter}",
          message: offline ? 'Check your connection and try again.' : (error is ApiError ? error.message : null),
          onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
        ),
      );
    }
    return DetailScreen(title: terms.Matter, fallback: AppRoutes.matters, child: const _CockpitSkeleton());
  }
}

class _CockpitSkeleton extends StatelessWidget {
  const _CockpitSkeleton();

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading',
      liveRegion: true,
      child: const Padding(
        padding: EdgeInsets.fromLTRB(16, 12, 16, 0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Skeleton(width: 140, height: 12),
            SizedBox(height: Space.stack),
            Skeleton(height: 28),
            SizedBox(height: 8),
            Skeleton(width: 220, height: 28),
            SizedBox(height: 18),
            Skeleton(width: 180, height: 14),
            SizedBox(height: 14),
            Row(children: [Skeleton(width: 90, height: 22, radius: 11), SizedBox(width: 6), Skeleton(width: 110, height: 22, radius: 11)]),
            SizedBox(height: 28),
            Skeleton(height: 44),
            SizedBox(height: 24),
            Skeleton(height: 90),
          ],
        ),
      ),
    );
  }
}

/// The matter cannot be opened. The server says which boundary applies (it
/// returns nothing about the matter itself); this is the web's `AccessDenied`.
class _NoAccess extends ConsumerWidget {
  const _NoAccess({required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final denial = ref.watch(matterDenialProvider(id));
    void retry() {
      ref.invalidate(matterDenialProvider(id));
      ref.read(liveRefreshProvider.notifier).refreshAll();
    }

    final Widget body = denial.when(
      loading: () => const _CockpitSkeleton(),
      error: (_, _) => ErrorState(title: "Couldn't check your access", message: ApiError.offlineMessage, onRetry: retry),
      data: (kind) => switch (kind) {
        MatterDenialKind.missing => ErrorState.removed(message: 'This ${terms.matter} was deleted or never existed.'),
        MatterDenialKind.wall => ErrorState.noAccess(
          message:
              "An ethical wall separates you from this ${terms.matter}. You can't see its documents, work product or activity, and Lisa won't use it in anything you ask. This check was recorded in the firm audit trail. If you think this is wrong, contact the responsible partner or the conflicts team.",
        ),
        MatterDenialKind.team => ErrorState.noAccess(message: '${terms.Matters} are visible only to their team. Ask the responsible partner to add you if you need access.'),
        MatterDenialKind.unknown => ErrorState.noAccess(message: 'Ask the responsible partner if you need it.', onRetry: retry),
      },
    );
    return DetailScreen(title: terms.Matter, fallback: AppRoutes.matters, child: body);
  }
}

/// What is chosen in the tab bar: the tab, and the issue or document a link named.
typedef _Selection = ({String tab, String? issue, String? doc, String? view});

/// The matter screen proper. The header, the pinned bar and the tab bar are
/// built once; choosing a tab only changes the body (and the bar's highlight).
class _Cockpit extends ConsumerStatefulWidget {
  const _Cockpit({super.key, required this.id, this.tab, this.issue, this.doc, this.view});

  final String id;
  final String? tab;
  final String? issue;
  final String? doc;
  final String? view;

  @override
  ConsumerState<_Cockpit> createState() => _CockpitState();
}

class _CockpitState extends ConsumerState<_Cockpit> {
  /// The header has scrolled away enough that the pinned bar shows the name.
  static const double _collapseAt = 72;

  final _scroll = ScrollController();
  final _collapsed = ValueNotifier<bool>(false);
  late final ValueNotifier<_Selection> _selection;
  // Built once, so choosing a tab (which rebuilds this state) never rebuilds them.
  late final Widget _header = MatterHeader(matterId: widget.id);
  late final Widget _archived = ArchivedBanner(matterId: widget.id);
  late final Widget _tabsBar = _TabsBar(matterId: widget.id, selection: _selection, onSelect: _select);

  @override
  void initState() {
    super.initState();
    _selection = ValueNotifier(_fromWidget(widget));
    _scroll.addListener(_onScroll);
  }

  _Selection _fromWidget(_Cockpit w) => (tab: normalizeMatterTab(w.tab), issue: w.issue, doc: w.doc, view: w.view);

  @override
  void didUpdateWidget(_Cockpit old) {
    super.didUpdateWidget(old);
    // A new link to this same matter (a push, Today) changes the tab in place.
    if (old.tab != widget.tab || old.issue != widget.issue || old.doc != widget.doc || old.view != widget.view) _selection.value = _fromWidget(widget);
  }

  @override
  void dispose() {
    _scroll
      ..removeListener(_onScroll)
      ..dispose();
    _collapsed.dispose();
    _selection.dispose();
    super.dispose();
  }

  void _onScroll() {
    if (_scroll.hasClients) _collapsed.value = _scroll.offset > _collapseAt;
  }

  /// Switches tab. The tab changes at once, here; the address follows with
  /// `replace`, which swaps the top page for itself (same page, same state), so
  /// the pages underneath (Today, the list, Approvals) and Back are untouched.
  void _select(String tab, {String? issue, String? doc, String? view}) {
    final next = (tab: normalizeMatterTab(tab), issue: issue, doc: doc, view: view);
    if (next == _selection.value) return;
    _selection.value = next;
    final router = GoRouter.maybeOf(context);
    router?.replace(AppRoutes.matter(widget.id, tab: next.tab == 'overview' ? null : next.tab, issue: next.issue, doc: next.doc, view: next.view));
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final scale = MediaQuery.textScalerOf(context);
    final barHeight = math.max(56.0, scale.scale(40) + 16);
    return MatterTabScope(
      select: _select,
      child: Scaffold(
        backgroundColor: scheme.surface,
        // The title bar never scrolls away, so it sits above the scroll; only
        // the tab bar pins inside it, and its overlap is absorbed and given
        // back once, as a spacer at the top of the body, so no tab starts
        // under it.
        appBar: AppBar(
          toolbarHeight: barHeight,
          backgroundColor: scheme.surface,
          leading: IconButton(
            tooltip: 'Back',
            icon: Icon(Theme.of(context).platform == TargetPlatform.iOS ? Icons.arrow_back_ios_new_rounded : Icons.arrow_back_rounded, size: 22),
            onPressed: () => context.canPop() ? context.pop() : context.go(AppRoutes.matters),
          ),
          titleSpacing: 0,
          title: CompactMatterTitle(matterId: widget.id, collapsed: _collapsed),
          actions: [const _AskButton(), MatterActionsButton(matterId: widget.id)],
        ),
        body: NestedScrollView(
          controller: _scroll,
          headerSliverBuilder: (context, _) => [
            SliverToBoxAdapter(child: _header),
            SliverToBoxAdapter(child: _archived),
            SliverOverlapAbsorber(
              handle: NestedScrollView.sliverOverlapAbsorberHandleFor(context),
              sliver: SliverPersistentHeader(
                pinned: true,
                delegate: _TabsDelegate(child: _tabsBar),
              ),
            ),
          ],
          body: AbsorbedOverlapPadding(
            child: Column(
              children: [
                const ConnectivityBanner(),
                Expanded(
                  child: ValueListenableBuilder<_Selection>(
                    valueListenable: _selection,
                    builder: (context, sel, _) => _TabBody(matterId: widget.id, tab: sel.tab, issue: sel.issue, doc: sel.doc, view: sel.view),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Ask Lisa about this matter: the Ask sheet, scoped to it. A small capsule
/// with her mark and the words, so it reads as what it does.
class _AskButton extends StatelessWidget {
  const _AskButton();

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final text = AppText.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 2),
      child: Tooltip(
        message: 'Ask Lisa about this ${terms.matter}',
        child: TextButton.icon(
          key: const Key('matter-ask'),
          onPressed: () => AskSheet.show(context),
          icon: const LisaMark(size: 20),
          label: Text('Ask Lisa', style: text.body.copyWith(fontSize: 15).weight(600)),
          style: TextButton.styleFrom(
            foregroundColor: scheme.onSurface,
            backgroundColor: scheme.onSurface.withValues(alpha: 0.06),
            minimumSize: const Size(0, 36),
            padding: const EdgeInsets.fromLTRB(10, 0, 14, 0),
            shape: const StadiumBorder(),
            tapTargetSize: MaterialTapTargetSize.padded,
          ),
        ),
      ),
    );
  }
}

/// The tab chosen. A tab the firm has turned off says so instead of opening.
class _TabBody extends ConsumerWidget {
  const _TabBody({required this.matterId, required this.tab, this.issue, this.doc, this.view});

  final String matterId;
  final String tab;
  final String? issue;
  final String? doc;
  final String? view;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final features = ref.watch(firmProvider.select((f) => f?.features));
    final india = ref.watch(indiaSiteProvider);
    if (!matterTabAvailable(tab, features ?? const FirmFeatures(), india: india)) {
      // Until the firm has loaded, a tab that depends on its switches waits.
      if (features == null) return const _CockpitSkeleton();
      return _TabOff(message: matterTabOffMessage(tab) ?? 'This is turned off for your firm.');
    }
    return KeyedSubtree(key: ValueKey(tab), child: buildMatterTab(tab, matterId: matterId, issue: issue, doc: doc, view: view));
  }
}

class _TabOff extends StatelessWidget {
  const _TabOff({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return CustomScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverFillRemaining(
          hasScrollBody: false,
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(message, textAlign: TextAlign.center, style: text.body.weight(500)),
                  const SizedBox(height: 4),
                  Text('An admin can turn it on in Admin.', textAlign: TextAlign.center, style: text.meta),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// Overview, Lisa, Documents and Issues in the bar; the rest under "More". Counts
/// follow the matter live.
class _TabsBar extends ConsumerWidget {
  const _TabsBar({required this.matterId, required this.selection, required this.onSelect});

  final String matterId;
  final ValueListenable<_Selection> selection;
  final SelectMatterTab onSelect;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final features = ref.watch(firmProvider.select((f) => f?.features));
    final standing = ref.watch(matterStandingProvider(matterId));
    int? count(int n) => n > 0 ? n : null;
    final available = availableMatterTabs(features, india: ref.watch(indiaSiteProvider));
    TabSpec spec(String id) => TabSpec(
      id: id,
      label: matterTabLabels[id]!,
      count: switch (id) {
        'issues' => count(standing.openIssues),
        'documents' => count(standing.documents),
        _ => null,
      },
    );
    return ValueListenableBuilder<_Selection>(
      valueListenable: selection,
      builder: (context, sel, _) {
        // A link can open a tab the firm has switched off (it then says so): it
        // joins the list while it is open, so the bar shows where the lawyer is.
        final ids = available.contains(sel.tab) ? available : [for (final id in matterTabOrder) if (available.contains(id) || id == sel.tab) id];
        return SegmentedTabs(tabs: [for (final id in ids) spec(id)], visible: matterTabsVisible, current: sel.tab, dense: true, onSelect: (id) => onSelect(id));
      },
    );
  }
}

/// Pins the tab bar under the app bar.
class _TabsDelegate extends SliverPersistentHeaderDelegate {
  const _TabsDelegate({required this.child});

  final Widget child;

  static const double height = kMinTouchTarget + 8;

  @override
  double get minExtent => height;

  @override
  double get maxExtent => height;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlapsContent) => _TabsFrame(lined: overlapsContent || shrinkOffset > 0, child: child);

  @override
  bool shouldRebuild(_TabsDelegate old) => old.child != child;
}

/// The pinned tab bar's background and hairline. Its own widget, so it reads
/// the theme through its own element and repaints when the phone switches
/// between light and dark (the sliver header's builder is not re-run for that).
class _TabsFrame extends StatelessWidget {
  const _TabsFrame({required this.lined, required this.child});

  final bool lined;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surface,
        border: Border(bottom: BorderSide(color: lined ? status.border : Colors.transparent)),
      ),
      child: child,
    );
  }
}
