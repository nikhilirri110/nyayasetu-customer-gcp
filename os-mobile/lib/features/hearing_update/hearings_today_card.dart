import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/spacing.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../../ui/list_row.dart';
import '../causelist/causelist_data.dart' show istDayOf;
import '../today/today_common.dart';
import '../today/today_data.dart' show todayNowProvider;
import 'hearing_update_logic.dart';
import 'hearing_update_screen.dart' show recentHearingsQuery;

/// Hearings still waiting for "what happened": the last few days', and
/// today's once the court day is under way (from 13:00 in India).
List<Deadline> hearingsWaiting(List<Deadline> recent, DateTime now) {
  final today = istDayOf(now);
  final ist = now.toUtc().add(const Duration(hours: 5, minutes: 30));
  return hearingsToUpdate([
    for (final d in recent)
      if (d.status == DeadlineStatus.open && d.dueDay != null && (d.dueDay!.compareTo(today) < 0 || (d.dueDay == today && ist.hour >= 13))) d,
  ]);
}

/// Today's card for the evening update: "2 hearings today: add what happened".
class HearingsTodayCard extends ConsumerWidget {
  const HearingsTodayCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(indiaSiteProvider)) return const SizedBox.shrink();
    final now = ref.watch(todayNowProvider);
    final rows = ref.watch(liveListProvider(recentHearingsQuery(today: istDayOf(now)))).value ?? const [];
    final waiting = hearingsWaiting([for (final r in rows) Deadline.fromRecord(r)], now);
    if (waiting.isEmpty) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final n = waiting.length;
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: TodayCard(
        children: [
          TodayRowTap(
            key: const Key('hearings-today-card'),
            onTap: () => context.push(n == 1 ? AppRoutes.hearingUpdate(waiting.single.matter, hearing: waiting.single.id) : AppRoutes.hearings),
            child: Row(
              children: [
                Icon(Icons.edit_calendar_outlined, color: status.judgment),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(n == 1 ? "How did today's hearing go?" : '$n hearings: how did they go?', style: text.body.weight(600)),
                      Text('Add the outcome and the next date.', style: text.meta),
                    ],
                  ),
                ),
                const SizedBox(width: Space.x3),
                const Disclosure(),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
