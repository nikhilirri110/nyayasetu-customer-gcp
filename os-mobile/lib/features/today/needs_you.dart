import 'package:flutter/material.dart';

import '../../app/theme/spacing.dart';
import '../../app/theme/typography.dart';
import '../../data/models.dart';
import '../../ui/risk_badge.dart';
import '../../ui/status_dot.dart';
import '../../ui/tone.dart';
import '../../ui/trailing_time.dart';
import 'today_common.dart';
import 'today_data.dart';

/// How many rows show before "Show N more".
const int kNeedsYouShown = 5;

/// What waits for the lawyer: approvals and plans to review, judgments, and
/// questions from Lisa. Every row opens the record; opening decides nothing.
class NeedsYouSection extends StatefulWidget {
  const NeedsYouSection({super.key, required this.part, required this.now, required this.onRetry});

  final Part<List<NeedsYouItem>> part;
  final DateTime now;
  final VoidCallback onRetry;

  @override
  State<NeedsYouSection> createState() => _NeedsYouSectionState();
}

class _NeedsYouSectionState extends State<NeedsYouSection> {
  bool _all = false;

  @override
  Widget build(BuildContext context) {
    final part = widget.part;
    final items = part.data;
    final shown = _all ? items : items.take(kNeedsYouShown).toList();
    if (!part.loading && !part.failed && items.isEmpty) return const SizedBox.shrink();
    return TodaySection(
      title: 'Needs you',
      count: part.loading || part.failed ? null : items.length,
      topGap: Space.x3,
      child: PartBody<List<NeedsYouItem>>(
        part: part,
        skeletonRows: 3,
        onRetry: widget.onRetry,
        builder: (data) {
          // Nothing waiting: the line under the greeting says so, once.
          if (data.isEmpty) return const SizedBox.shrink();
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TodayCard(children: [for (final i in shown) NeedsYouRow(item: i, now: widget.now)]),
              if (data.length > kNeedsYouShown)
                TextButton(
                  onPressed: () => setState(() => _all = !_all),
                  style: TextButton.styleFrom(minimumSize: const Size.fromHeight(44)),
                  child: Text(_all ? 'Show fewer' : 'Show ${data.length - kNeedsYouShown} more'),
                ),
            ],
          );
        },
      ),
    );
  }
}

class NeedsYouRow extends StatelessWidget {
  const NeedsYouRow({super.key, required this.item, required this.now});

  final NeedsYouItem item;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final tone = item.tone;
    final kickerColor = ToneColors.of(context, tone).foreground;
    final under = [if (item.matterName.isNotEmpty) item.matterName, if (item.note.isNotEmpty) item.note].join(' · ');
    final externalRisk = item.risk != null && item.risk!.level >= RiskClass.externalCommunication.level;
    // Compact: what kind (a dot and a word or two) with the time on the
    // right of the same line, the title in at most two lines, and the matter
    // under it. The row itself opens the record, so there is no chevron.
    return TodayRowTap(
      onTap: () => openFromToday(context, item.route),
      padding: const EdgeInsets.fromLTRB(16, 11, 16, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              StatusDot(tone: tone, size: 7),
              const SizedBox(width: 7),
              Expanded(
                child: Text(item.label, style: text.meta.copyWith(fontSize: 13, color: kickerColor).weight(600), maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
              const SizedBox(width: Space.x2),
              TrailingTime(item.when, now: now),
            ],
          ),
          const SizedBox(height: 3),
          Text(item.title, style: text.body.copyWith(height: 1.3).weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
          if (under.isNotEmpty || externalRisk) ...[
            const SizedBox(height: 2),
            Row(
              children: [
                Flexible(child: Text(under, style: text.meta.copyWith(fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis)),
                // The risk class only where it changes the decision: something
                // that leaves the firm or binds the client.
                if (externalRisk) ...[const SizedBox(width: Space.x2), RiskBadge(risk: item.risk!)],
              ],
            ),
          ],
          // What stands in the way of approving, on one line.
          if (item.problems.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(item.problems.join(' · '), style: text.meta.copyWith(fontSize: 13, color: ToneColors.of(context, Tone.judgment).foreground), maxLines: 1, overflow: TextOverflow.ellipsis),
          ],
        ],
      ),
    );
  }
}
