import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/error_state.dart';
import '../../ui/list_row.dart';
import '../../ui/skeleton.dart';
import '../matters/shell_matters.dart';
import 'browser_screen.dart' show browserGate;
import 'live_view.dart';
import 'task_panel.dart';

/// One browser task: the live view while Lisa is on it (take over to tap, type and scroll;
/// hand back when done), what she is waiting for, and what she found.
class BrowserTaskScreen extends ConsumerWidget {
  const BrowserTaskScreen({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final async = ref.watch(liveRecordProvider(LiveRecordQuery('browser_tasks', id)));
    final record = async.value;
    final bottom = MediaQuery.paddingOf(context).bottom;

    final Widget body;
    if (record == null && !async.hasError) {
      body = ListView(
        padding: const EdgeInsets.all(16),
        children: const [
          Skeleton(height: 220, radius: 12),
          SizedBox(height: 16),
          Skeleton(height: 120, radius: 12),
        ],
      );
    } else if (record == null) {
      final e = async.error;
      body = ListView(
        children: [
          if (e is ApiError && e.isForbidden)
            const ErrorState.noAccess()
          else if (e is ApiError && e.isNotFound)
            const ErrorState.removed(message: 'This browser task is no longer here.')
          else
            ErrorState(
              title: "Couldn't load this task",
              message: e is ApiError ? e.message : null,
              onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
            ),
        ],
      );
    } else {
      final task = BrowserTask.fromRecord(record);
      final matterId = task.matter.isEmpty ? null : task.matter;
      final matterName = matterId == null ? null : ref.watch(shellMattersProvider).all[matterId]?.name;
      body = ListView(
        padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 32),
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        children: [
          if (matterId != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: ListRow(
                title: matterName ?? 'Open the ${terms.matter}',
                subtitle: "In this ${terms.matter}'s browser",
                serifTitle: true,
                chevron: true,
                padding: EdgeInsets.zero,
                onTap: () => openPath(GoRouter.of(context), AppRoutes.matter(matterId, tab: 'browser')),
              ),
            ),
          if (task.status.isLive) ...[
            LiveView(matterId: matterId),
            const SizedBox(height: 8),
            Text('Tap Take over to click, type and scroll here yourself. Lisa waits until you hand back.', style: text.meta),
            const SizedBox(height: 16),
          ],
          TaskPanel(task: task),
        ],
      );
    }

    return browserGate(
      child: DetailScreen(
        title: "Lisa's browser",
        fallback: AppRoutes.browser,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [const ConnectivityBanner(), Expanded(child: body)],
        ),
      ),
    );
  }
}
