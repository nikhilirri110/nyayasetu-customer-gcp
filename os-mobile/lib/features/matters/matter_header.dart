import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/spacing.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/marquee_text.dart';
import '../matter_tabs/matter_tab_scope.dart';
import '../../ui/motion.dart';
import '../../ui/tone.dart';
import '../today/today_data.dart' show todayClockProvider;
import 'matter_controller.dart';
import 'matter_ui.dart';

/// The top of the matter screen, kept quiet: one line of facts (the firm's
/// number, the client, the next date), the name on one line (it scrolls
/// sideways when it does not fit), and at most one status: a pill that shows
/// only when something waits on the lawyer, and opens the tab where it is.
/// What Lisa is doing lives on the Lisa and Overview tabs. It scrolls up under
/// the pinned bar, which keeps the name.
class MatterHeader extends ConsumerWidget {
  const MatterHeader({super.key, required this.matterId});

  final String matterId;

  /// Called on every build; set by a test to prove that switching tabs leaves
  /// the header alone. Null in the app.
  @visibleForTesting
  static VoidCallback? debugOnBuild;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    debugOnBuild?.call();
    final matter = ref.watch(matterProvider(matterId)).value;
    if (matter == null) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final client = ref.watch(clientNameProvider(matter.client));
    final today = calendarToday(ref.watch(todayClockProvider)());
    final standing = ref.watch(matterStandingProvider(matterId));
    final next = standing.nextDay == null ? '' : 'Next ${shortMonthDay(standing.nextDay!, today)}';
    final meta = [matterRef(matter.number), client, matterStatusNote(matter.status), next].where((s) => s.isNotEmpty).join('  ·  ');
    final attention = matterAttention(matter, standing);
    return Padding(
      padding: const EdgeInsets.fromLTRB(Space.gutter, Space.x1, Space.gutter, Space.x4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (meta.isNotEmpty) ...[
            Text(meta, style: text.meta.copyWith(fontSize: 13, color: status.mutedFg), maxLines: 1, overflow: TextOverflow.ellipsis),
            const SizedBox(height: Space.x1),
          ],
          MarqueeText(matter.name, style: text.display, textScaler: headlineScaler(context), semanticsHeader: true),
          if (attention != null) ...[
            const SizedBox(height: Space.x3),
            AttentionPill(attention: attention, onTap: () => MatterTabScope.go(context, attention.tab)),
          ],
        ],
      ),
    );
  }
}

/// The one thing on a matter that waits on the lawyer, and the tab it is on.
@immutable
class MatterAttention {
  const MatterAttention(this.label, this.tab, this.tone);

  final String label;
  final String tab;
  final Tone tone;
}

/// What the header shows, most pressing first; null when nothing waits on the
/// lawyer (no "Idle", no "No open issues").
MatterAttention? matterAttention(Matter m, MatterStanding s) {
  if (m.lisaState == LisaState.blocked) return const MatterAttention('Lisa is blocked', 'lisa', Tone.blocked);
  if (m.lisaState == LisaState.waiting) {
    final note = dedash(m.lisaNote).trim();
    return MatterAttention(note.isEmpty ? 'Waiting on you' : note, 'plan', Tone.judgment);
  }
  if (s.judgments > 0) return MatterAttention('${s.judgments} to review', 'issues', Tone.judgment);
  if (s.approvalsPending > 0) return MatterAttention('${s.approvalsPending} waiting for approval', 'overview', Tone.judgment);
  if (s.highIssues > 0) return MatterAttention('${s.highIssues} high priority', 'issues', Tone.blocked);
  return null;
}

/// The header's single status: a compact pill that opens its tab.
class AttentionPill extends StatelessWidget {
  const AttentionPill({super.key, required this.attention, required this.onTap});

  final MatterAttention attention;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final colors = ToneColors.of(context, attention.tone);
    final text = AppText.of(context);
    return Semantics(
      button: true,
      label: attention.label,
      excludeSemantics: true,
      child: Material(
        color: colors.background,
        shape: StadiumBorder(side: BorderSide(color: colors.foreground.withValues(alpha: 0.25))),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 36),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: Space.x3),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(width: 7, height: 7, decoration: BoxDecoration(shape: BoxShape.circle, color: colors.foreground)),
                  const SizedBox(width: Space.x2),
                  Flexible(
                    child: Text(attention.label, style: text.meta.copyWith(fontSize: 13.5, color: colors.foreground).weight(500), maxLines: 1, overflow: TextOverflow.ellipsis),
                  ),
                  const SizedBox(width: Space.x1),
                  Icon(Icons.chevron_right_rounded, size: 16, color: colors.foreground),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The name in the pinned bar. Shown once the header has
/// scrolled out of sight ([collapsed]); until then it only takes room.
class CompactMatterTitle extends ConsumerWidget {
  const CompactMatterTitle({super.key, required this.matterId, required this.collapsed});

  final String matterId;
  final ValueListenable<bool> collapsed;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final matter = ref.watch(matterProvider(matterId)).value;
    if (matter == null) return const SizedBox.shrink();
    final text = AppText.of(context);
    return ValueListenableBuilder<bool>(
      valueListenable: collapsed,
      builder: (context, shown, child) => ExcludeSemantics(
        excluding: !shown,
        child: IgnorePointer(
          child: AnimatedOpacity(
            opacity: shown ? 1 : 0,
            duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 150),
            child: child,
          ),
        ),
      ),
      child: MarqueeText(matter.name, style: text.title.copyWith(fontSize: 17), staticLines: 1),
    );
  }
}
