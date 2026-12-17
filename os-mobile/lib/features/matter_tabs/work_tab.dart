import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../core/lifecycle.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/skeleton.dart';
import '../../app/theme/spacing.dart';
import '../matters/matter_controller.dart';
import '../today/today_common.dart';
import '../work/work_ui.dart';
import 'matter_tab_data.dart';
import 'tab_kit.dart';

/// Work: the matter's work product (memos, matrices, registers, packs, drafts),
/// each opening the work product screen. Older versions sit underneath.
class WorkTab extends ConsumerWidget {
  const WorkTab({super.key, required this.matterId});

  final String matterId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final part = ref.watch(matterWorkProvider(matterId));
    final plan = currentPlan(ref.watch(matterPlansProvider(matterId)).data);
    final all = part.data;
    if (part.loading && all.isEmpty) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [for (var i = 0; i < 4; i++) const Padding(padding: EdgeInsets.only(bottom: 8), child: Skeleton(height: 72, radius: 12))],
      );
    }
    if (part.failed && all.isEmpty) {
      return TabList(children: [const SizedBox(height: Space.stack), FailedLine(error: part.error!, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll())]);
    }
    if (all.isEmpty) {
      final working = plan != null && (plan.status == PlanStatus.running || plan.status == PlanStatus.approved);
      return TabList(
        children: [
          EmptyState(
            icon: Icons.article_outlined,
            title: 'No work product yet',
            body: working
                ? 'Lisa is working through the plan. Drafts appear here as each step completes.'
                : 'Memos, matrices, registers and drafts land here, each tied to its sources.',
          ),
        ],
      );
    }
    final current = [for (final w in all) if (w.status != WorkProductStatus.superseded) w];
    final older = [for (final w in all) if (w.status == WorkProductStatus.superseded) w];
    void open(WorkProduct w) => context.push(AppRoutes.workProduct(w.id));
    return TabList(
      waitFor: matterWorkQuery(matterId),
      children: [
        if (current.isNotEmpty)
          TodaySection(
            title: 'Work product',
            count: current.length,
            topGap: 8,
            child: TodayCard(children: [for (final w in current) WorkRow(work: w, onTap: () => open(w))]),
          ),
        if (older.isNotEmpty)
          TodaySection(
            title: 'Earlier versions',
            count: older.length,
            child: TodayCard(children: [for (final w in older) WorkRow(work: w, onTap: () => open(w))]),
          ),
      ],
    );
  }
}
