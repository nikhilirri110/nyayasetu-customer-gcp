import 'dart:async';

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
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/grouped.dart';
import '../../ui/search_field.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/motion.dart' show withRefreshHaptic;
import '../../app/theme/spacing.dart';
import '../today/today_data.dart' show todayClockProvider;
import 'case_row.dart';
import 'matter_controller.dart';
import 'matter_ui.dart';

/// Which matters the status chip keeps.
enum MatterStatusFilter {
  any('Any status'),
  active('Active'),
  onboarding('Onboarding'),
  onHold('On hold'),
  closed('Closed'),
  working('Lisa working'),
  needsYou('Needs you');

  const MatterStatusFilter(this.label);

  final String label;
}

/// The chips above the list. Archived matters have their own chip and are left
/// out of everything else (like the web).
@immutable
class MatterFilters {
  const MatterFilters({this.mine = false, this.status = MatterStatusFilter.any, this.practice, this.archived = false});

  final bool mine;
  final MatterStatusFilter status;
  final String? practice;
  final bool archived;

  bool get any => mine || status != MatterStatusFilter.any || practice != null || archived;

  MatterFilters copyWith({bool? mine, MatterStatusFilter? status, Object? practice = _keep, bool? archived}) => MatterFilters(
    mine: mine ?? this.mine,
    status: status ?? this.status,
    practice: identical(practice, _keep) ? this.practice : practice as String?,
    archived: archived ?? this.archived,
  );
}

const Object _keep = Object();

bool _working(Matter m) => m.lisaState == LisaState.running || m.lisaState == LisaState.planning;
bool _needsYou(Matter m) => m.health.judgments + m.health.approvalsPending > 0 || m.lisaState == LisaState.waiting;

/// The matters to show: [filters] and [query] applied, in the order given.
List<Matter> filterMatters(
  List<Matter> all, {
  required MatterFilters filters,
  required String query,
  required String meId,
  required Map<String, String> clientNames,
}) {
  final q = query.trim().toLowerCase();
  bool statusOk(Matter m) => switch (filters.status) {
    MatterStatusFilter.any => true,
    MatterStatusFilter.active => m.status == MatterStatus.active,
    MatterStatusFilter.onboarding => m.status == MatterStatus.onboarding,
    MatterStatusFilter.onHold => m.status == MatterStatus.onHold,
    MatterStatusFilter.closed => m.status == MatterStatus.closed,
    MatterStatusFilter.working => _working(m),
    MatterStatusFilter.needsYou => _needsYou(m),
  };
  return [
    for (final m in all)
      if (m.status != MatterStatus.deleted &&
          (m.status == MatterStatus.archived) == filters.archived &&
          (!filters.mine || (meId.isNotEmpty && (m.team.contains(meId) || m.responsiblePartner == meId))) &&
          statusOk(m) &&
          (filters.practice == null || m.practice == filters.practice) &&
          (q.isEmpty || '${m.name} ${m.number} ${clientNames[m.client] ?? ''} ${m.practice}'.toLowerCase().contains(q)))
        m,
  ];
}

/// Matters: every matter you can see, with Lisa's live state and the numbers
/// that matter, and a way to narrow the list.
class MattersScreen extends ConsumerStatefulWidget {
  const MattersScreen({super.key});

  @override
  ConsumerState<MattersScreen> createState() => _MattersScreenState();
}

class _MattersScreenState extends ConsumerState<MattersScreen> {
  final _search = TextEditingController();
  var _filters = const MatterFilters();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    ref.read(liveRefreshProvider.notifier).refreshAll();
    try {
      await Future.wait([
        ref.read(liveListProvider(mattersListQuery).future),
        Future<void>.delayed(const Duration(milliseconds: 600)),
      ]).timeout(const Duration(seconds: 6));
    } catch (_) {
      // Offline or slow: whatever arrives later still shows.
    }
  }

  void _retry() => ref.read(liveRefreshProvider.notifier).refreshAll();

  void _set(MatterFilters f) => setState(() => _filters = f);

  // On iOS each filter is a native menu from its chip, with a checkmark on
  // the current choice; elsewhere the sheet of options, as before.
  Future<void> _pickStatus() async {
    final id = await showAdaptiveMenu(
      context,
      title: 'Status',
      actions: [for (final s in MatterStatusFilter.values) SheetAction(s.name, Icons.check_rounded, s.label, checked: s == _filters.status)],
      fallback: () async => (await AppSheet.show<MatterStatusFilter>(
        context,
        useRootNavigator: true,
        title: 'Status',
        child: _Options<MatterStatusFilter>(values: MatterStatusFilter.values, current: _filters.status, label: (s) => s.label),
      ))?.name,
    );
    final picked = MatterStatusFilter.values.where((s) => s.name == id).firstOrNull;
    if (picked != null) _set(_filters.copyWith(status: picked));
  }

  Future<void> _pickPractice(List<String> practices) async {
    final current = _filters.practice ?? '';
    final picked = await showAdaptiveMenu(
      context,
      title: 'Practice',
      actions: [for (final p in ['', ...practices]) SheetAction(p, Icons.check_rounded, p.isEmpty ? 'Any practice' : p, checked: p == current)],
      fallback: () => AppSheet.show<String>(
        context,
        useRootNavigator: true,
        title: 'Practice',
        child: _Options<String>(values: ['', ...practices], current: current, label: (p) => p.isEmpty ? 'Any practice' : p),
      ),
    );
    if (picked != null) _set(_filters.copyWith(practice: picked.isEmpty ? null : picked));
  }

  Future<void> _filterMenu(BuildContext anchor, List<String> practices, int archivedCount) async {
    final f = _filters;
    final id = await showAdaptiveMenu(
      anchor,
      title: 'Show',
      actions: [
        SheetAction('mine', Icons.person_outline, 'Mine', checked: f.mine, symbol: 'person'),
        SheetAction('status', Icons.adjust_rounded, 'Status', subtitle: f.status.label, symbol: 'circle.dashed'),
        if (practices.isNotEmpty || f.practice != null) SheetAction('practice', Icons.work_outline, 'Practice', subtitle: f.practice ?? 'Any practice', symbol: 'briefcase'),
        if (archivedCount > 0 || f.archived) SheetAction('archived', Icons.inventory_2_outlined, archivedCount > 0 ? 'Archived ($archivedCount)' : 'Archived', checked: f.archived, symbol: 'archivebox'),
        if (f.any) const SheetAction('clear', Icons.close_rounded, 'Clear filters', symbol: 'xmark.circle'),
      ],
    );
    if (!mounted) return;
    switch (id) {
      case 'mine':
        _set(_filters.copyWith(mine: !_filters.mine));
      case 'status':
        await _pickStatus();
      case 'practice':
        await _pickPractice(practices);
      case 'archived':
        _set(_filters.copyWith(archived: !_filters.archived));
      case 'clear':
        _set(const MatterFilters());
    }
  }

  @override
  Widget build(BuildContext context) {
    final list = ref.watch(mattersListProvider);
    final names = ref.watch(clientNamesProvider);
    final meId = ref.watch(meProvider.select((u) => u?.id ?? ''));
    final today = calendarToday(ref.watch(todayClockProvider)());
    final bottom = MediaQuery.paddingOf(context).bottom;

    final practices = ({for (final m in list.matters) if (m.practice.isNotEmpty && m.status != MatterStatus.deleted) m.practice}.toList()..sort());
    final archivedCount = list.matters.where((m) => m.status == MatterStatus.archived).length;
    final shown = filterMatters(list.matters, filters: _filters, query: _search.text, meId: meId, clientNames: names);

    Widget body;
    if (list.loading) {
      body = const SkeletonList(count: 5);
    } else if (list.error != null) {
      final err = list.error;
      body = err is ApiError && err.isForbidden
          ? const ErrorState.noAccess()
          : ErrorState(title: "Couldn't load ${terms.matters}", message: err is ApiError ? err.message : null, onRetry: _retry);
    } else if (shown.isEmpty) {
      body = _Empty(
        everything: list.matters.where((m) => m.status != MatterStatus.deleted).isEmpty,
        filtered: _filters.any || _search.text.trim().isNotEmpty,
        archived: _filters.archived,
        onClear: () {
          _search.clear();
          _set(const MatterFilters());
        },
        onNew: () => context.push(AppRoutes.newMatter),
      );
    } else {
      body = ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        padding: EdgeInsets.fromLTRB(Space.gutter, Space.x2, Space.gutter, bottom + 24),
        itemCount: shown.length,
        itemBuilder: (_, i) => GroupedSlice(
          index: i,
          count: shown.length,
          child: CaseRow(matter: shown[i], clientName: names[shown[i].client] ?? '', today: today),
        ),
      );
    }

    return TabScreen(
      title: terms.Matters,
      actions: [
        IconButton(
          tooltip: 'New ${terms.matter}',
          icon: const Icon(Icons.add_rounded),
          onPressed: () => context.push(AppRoutes.newMatter),
        ),
      ],
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          Padding(
            padding: const EdgeInsets.fromLTRB(Space.gutter, Space.x1, Space.x2, 0),
            child: Row(
              children: [
                Expanded(
                  child: AppSearchField(controller: _search, hint: 'Search ${terms.matters}', onChanged: (_) => setState(() {})),
                ),
                Builder(
                  builder: (anchor) => IconButton(
                    key: const Key('matters-filter'),
                    tooltip: 'Filter',
                    onPressed: () => _filterMenu(anchor, practices, archivedCount),
                    icon: Icon(Icons.filter_list_rounded, color: _filters.any ? Theme.of(context).colorScheme.primary : null),
                    style: IconButton.styleFrom(backgroundColor: _filters.any ? Theme.of(context).colorScheme.primary.withValues(alpha: 0.12) : null),
                  ),
                ),
              ],
            ),
          ),
          if (_filters.any) _ActiveFilters(filters: _filters, onClear: () => _set(const MatterFilters())),
          const SizedBox(height: Space.x1),
          Expanded(child: RefreshIndicator.adaptive(onRefresh: withRefreshHaptic(_refresh), child: body is ListView ? body : _Scrollable(child: body))),
        ],
      ),
    );
  }
}

/// Lets pull to refresh work over a state that is not a list.
class _Scrollable extends StatelessWidget {
  const _Scrollable({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (_, box) => SingleChildScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      child: ConstrainedBox(constraints: BoxConstraints(minHeight: box.maxHeight), child: child),
    ),
  );
}

class _Empty extends StatelessWidget {
  const _Empty({required this.everything, required this.filtered, required this.archived, required this.onClear, required this.onNew});

  final bool everything;
  final bool filtered;
  final bool archived;
  final VoidCallback onClear;
  final VoidCallback onNew;

  @override
  Widget build(BuildContext context) {
    if (everything) {
      return EmptyState(
        icon: Icons.work_outline,
        title: 'No ${terms.matters} yet',
        body: 'Set the team, walls and sources, then give Lisa the objective.',
        action: FilledButton(onPressed: onNew, child: Text('New ${terms.matter}')),
      );
    }
    if (archived && !filtered) {
      return EmptyState(icon: Icons.inventory_2_outlined, title: 'No archived ${terms.matters}');
    }
    return EmptyState(
      icon: Icons.search_off_rounded,
      title: 'No ${terms.matters} match',
      body: archived ? 'Archived ${terms.matters} are listed on their own. Archive a ${terms.matter} from its page to hide it from lists, Today and Lisa.' : null,
      action: filtered ? OutlinedButton(onPressed: onClear, child: const Text('Clear filters')) : null,
    );
  }
}

/// The filters that are on, in one line under the search, with Clear.
class _ActiveFilters extends StatelessWidget {
  const _ActiveFilters({required this.filters, required this.onClear});

  final MatterFilters filters;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final on = [
      if (filters.archived) 'Archived',
      if (filters.mine) 'Mine',
      if (filters.status != MatterStatusFilter.any) filters.status.label,
      ?filters.practice,
    ].join(' · ');
    return Padding(
      padding: const EdgeInsets.fromLTRB(Space.gutter, Space.x1, Space.gutter, 0),
      child: Row(
        children: [
          Expanded(child: Text(on, key: const Key('matters-active-filters'), style: text.meta.copyWith(fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis)),
          TextButton(onPressed: onClear, style: trailingTextButton(), child: const Text('Clear')),
        ],
      ),
    );
  }
}

/// A rounded filter button: filled when it is on. At least 44 points to touch.
class FilterPill extends StatelessWidget {
  const FilterPill({super.key, required this.label, required this.selected, required this.onTap, this.menu = false});

  final String label;
  final bool selected;
  final VoidCallback onTap;

  /// Opens a list to choose from (shows a small arrow).
  final bool menu;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final color = selected ? scheme.primary : text.body.color;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: Semantics(
        button: true,
        selected: selected,
        label: menu ? '$label, choose' : label,
        excludeSemantics: true,
        onTap: onTap,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: kMinTouchTarget, minWidth: kMinTouchTarget),
            child: Center(
              child: Container(
                height: 34,
                padding: const EdgeInsets.symmetric(horizontal: 14),
                decoration: BoxDecoration(
                  color: selected ? scheme.primary.withValues(alpha: 0.1) : scheme.surfaceContainerLowest,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: selected ? scheme.primary.withValues(alpha: 0.5) : status.border),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(label, style: text.meta.copyWith(color: color, fontSize: 14).weight(selected ? 500 : 400)),
                    if (menu) ...[const SizedBox(width: 2), Icon(Icons.expand_more_rounded, size: 18, color: selected ? scheme.primary : status.mutedFg)],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A list of choices in a sheet; the one chosen is returned.
class _Options<T> extends StatelessWidget {
  const _Options({required this.values, required this.current, required this.label});

  final List<T> values;
  final T current;
  final String Function(T) label;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Column(
      children: [
        for (final v in values)
          Semantics(
            button: true,
            selected: v == current,
            child: InkWell(
              onTap: () => Navigator.of(context).pop(v),
              child: Container(
                constraints: const BoxConstraints(minHeight: kMinTouchTarget + 4),
                decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
                child: Row(
                  children: [
                    Expanded(child: Text(label(v), style: text.body.weight(v == current ? 500 : 400))),
                    if (v == current) Icon(Icons.check_rounded, size: 18, color: Theme.of(context).colorScheme.primary),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}
