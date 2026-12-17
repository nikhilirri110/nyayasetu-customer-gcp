import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/typography.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/tone.dart';
import '../matters/case_row.dart';
import '../matters/matter_controller.dart' show clientNamesProvider;
import '../matters/shell_matters.dart';
import 'today_common.dart';

/// How many matters Today offers.
const int kCaseShortcuts = 4;

/// The matters Today offers, so any one is a tap away: those waiting on the
/// lawyer first, then the most recently active, at most [kCaseShortcuts].
List<Matter> caseShortcuts(List<Matter> live, CalendarDay today) {
  bool waits(Matter m) {
    final t = caseTrailing(m, today);
    return t != null && t.day == null && (t.tone == Tone.judgment || t.tone == Tone.blocked);
  }

  final waiting = [for (final m in live) if (waits(m)) m];
  final rest = [for (final m in live) if (!waits(m)) m];
  return [...waiting, ...rest].take(kCaseShortcuts).toList();
}

/// Today's matters: one inset grouped card of rows, and "All" for the list.
class CaseShortcutsSection extends ConsumerWidget {
  const CaseShortcutsSection({super.key, required this.today});

  final CalendarDay today;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final shell = ref.watch(shellMattersProvider);
    if (shell.live.isEmpty) return const SizedBox.shrink();
    final names = ref.watch(clientNamesProvider);
    final shown = caseShortcuts(shell.live, today);
    final text = AppText.of(context);
    return TodaySection(
      key: const Key('today-cases'),
      title: terms.Matters,
      action: shell.live.length > shown.length
          ? TextButton(
              onPressed: () => context.go(AppRoutes.matters),
              child: Text('All ${shell.live.length}', style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary).weight(500)),
            )
          : null,
      child: TodayCard(children: [for (final m in shown) CaseRow(matter: m, clientName: names[m.client] ?? '', today: today)]),
    );
  }
}
