import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../ui/empty_state.dart';
import '../../ui/search_field.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../app/theme/spacing.dart';
import '../matter_tabs/matter_tab_data.dart' show workListFields;
import '../matter_tabs/tab_kit.dart';
import '../matters/matter_controller.dart' show mattersListProvider;
import '../today/today_common.dart';
import 'work_ui.dart';

LiveQuery workListQuery({required bool superseded}) => LiveQuery(
  'work_products',
  filter: superseded ? '' : 'status != "superseded"',
  sort: '-updated',
  fields: workListFields,
  perPage: 200,
);

/// Work: everything Lisa has produced across the person's matters, with
/// citation verification at a glance. Archived matters' work stays out.
class WorkScreen extends ConsumerStatefulWidget {
  const WorkScreen({super.key});

  @override
  ConsumerState<WorkScreen> createState() => _WorkScreenState();
}

class _WorkScreenState extends ConsumerState<WorkScreen> {
  final _search = TextEditingController();
  var _query = '';
  var _older = false;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final q = workListQuery(superseded: _older);
    final value = ref.watch(liveListProvider(q));
    final matters = ref.watch(mattersListProvider).matters;
    final names = {for (final m in matters) m.id: m.name};
    final archived = {for (final m in matters) if (m.status == MatterStatus.archived) m.id};
    final records = value.value;

    Widget body;
    if (records == null && !value.hasError) {
      body = const SkeletonList();
    } else if (records == null) {
      body = TabList(children: [const SizedBox(height: Space.stack), FailedLine(error: value.error!, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll())]);
    } else {
      final items = [for (final r in records) WorkProduct.fromRecord(r)].where((w) => !archived.contains(w.matter)).toList();
      final needle = _query.trim().toLowerCase();
      final rows = needle.isEmpty
          ? items
          : [for (final w in items) if ('${w.title} ${names[w.matter] ?? ''} ${w.kind.label}'.toLowerCase().contains(needle)) w];
      body = TabList(
        waitFor: q,
        children: [
          const SizedBox(height: 4),
          Row(
            children: [
              Expanded(
                child: AppSearchField(controller: _search, hint: 'Search work', onChanged: (v) => setState(() => _query = v)),
              ),
              Builder(
                builder: (anchor) => IconButton(
                  key: const Key('work-filter'),
                  tooltip: 'Filter',
                  onPressed: () async {
                    final id = await showAdaptiveMenu(
                      anchor,
                      title: 'Show',
                      actions: [SheetAction('older', Icons.history_rounded, 'Earlier versions', checked: _older, symbol: 'clock.arrow.circlepath')],
                    );
                    if (id == 'older' && mounted) setState(() => _older = !_older);
                  },
                  icon: Icon(Icons.filter_list_rounded, color: _older ? Theme.of(context).colorScheme.primary : null),
                  style: IconButton.styleFrom(backgroundColor: _older ? Theme.of(context).colorScheme.primary.withValues(alpha: 0.12) : null),
                ),
              ),
            ],
          ),
          const SizedBox(height: Space.x3),
          if (rows.isEmpty)
            EmptyState(
              icon: Icons.article_outlined,
              title: items.isEmpty ? 'No work product yet' : 'Nothing matches',
              body: items.isEmpty ? 'Memos, matrices and registers appear here as Lisa drafts them.' : 'Nothing here matches "${_query.trim()}".',
            )
          else
            TodayCard(
              children: [
                for (final w in rows)
                  WorkRow(work: w, matterName: dedash(names[w.matter] ?? ''), onTap: () => context.push(AppRoutes.workProduct(w.id))),
              ],
            ),
        ],
      );
    }
    return TabScreen(
      title: 'Work',
      child: Column(children: [const ConnectivityBanner(), Expanded(child: body)]),
    );
  }
}
