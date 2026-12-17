import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/spacing.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../data/lisa_text.dart';
import '../../data/models.dart';
import '../../ui/toast.dart';
import 'today_common.dart';
import 'today_data.dart';

/// The daily brief Lisa wrote for the person, with "Brief me now" to write one.
/// Only shown while the firm has the daily brief on.
class BriefSection extends ConsumerStatefulWidget {
  const BriefSection({super.key, required this.part, required this.now, required this.onRetry});

  final Part<Brief?> part;
  final DateTime now;
  final VoidCallback onRetry;

  @override
  ConsumerState<BriefSection> createState() => _BriefSectionState();
}

class _BriefSectionState extends ConsumerState<BriefSection> {
  bool _busy = false;

  Future<void> _run() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await ref.read(osApiProvider).post<Object?>('/briefs', {'kind': 'on_demand'});
    } catch (e) {
      if (mounted) AppToast.show(context, 'No brief this time. ${e is ApiError ? e.message : 'Try again.'}', tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return TodaySection(
      title: 'Your brief',
      child: PartBody<Brief?>(
        part: widget.part,
        skeletonRows: 1,
        onRetry: widget.onRetry,
        builder: (brief) => TodayCard(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
              child: brief == null ? _empty(text) : _filled(context, brief, text),
            ),
          ],
        ),
      ),
    );
  }

  Widget _empty(AppText text) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Text('Lisa can sum up what is due, what waits for you and what came in.', style: text.body.copyWith(height: 1.45)),
      const SizedBox(height: Space.stack),
      FilledButton(
        onPressed: _busy ? null : _run,
        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(kMinTouchTarget)),
        child: _busy ? const _Busy('Writing your brief') : const Text('Brief me now'),
      ),
      const SizedBox(height: 6),
    ],
  );

  Widget _filled(BuildContext context, Brief b, AppText text) {
    final kindText = switch (b.kind) {
      BriefKind.evening => 'End-of-day brief',
      BriefKind.morning => 'Morning brief',
      _ => 'Brief',
    };
    // A brief stamped a moment ahead of the phone's clock reads "just now".
    final at = b.created;
    final age = agoAt(at, now: at != null && at.isAfter(widget.now) ? at : widget.now);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (b.text.isNotEmpty) Text(b.text, style: text.body.copyWith(height: 1.5)),
        if (b.items.isNotEmpty) ...[
          const SizedBox(height: Space.x3),
          for (final i in b.items.take(8)) _BriefLine(item: i),
        ],
        const SizedBox(height: 4),
        Row(
          children: [
            Expanded(child: Text('$kindText, $age', style: text.meta.copyWith(fontSize: 12.5))),
            TextButton(
              onPressed: _busy ? null : _run,
              style: trailingTextButton(),
              child: _busy ? const _Busy('Writing') : const Text('Refresh'),
            ),
          ],
        ),
      ],
    );
  }
}

class _Busy extends StatelessWidget {
  const _Busy(this.label);

  final String label;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
      const SizedBox(width: 8),
      Text(label),
    ],
  );
}

class _BriefLine extends StatelessWidget {
  const _BriefLine({required this.item});

  final BriefItem item;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final dated = item.allDay || item.kind == BriefItemKind.task;
    final when = item.when == null
        ? null
        : (dated ? (item.day == null ? null : shortDay(item.day!)) : weekdayTime(item.when!));
    return InkWell(
      onTap: item.href.isEmpty ? null : () => openFromToday(context, item.href),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: kMinTouchTarget),
        child: Align(
          alignment: Alignment.centerLeft,
          child: Text.rich(
            TextSpan(
              style: text.body.copyWith(fontSize: 14, height: 1.35),
              children: [
                if (when != null) TextSpan(text: '$when · ', style: text.meta.copyWith(fontSize: 14)),
                TextSpan(text: item.title),
                if (item.note.isNotEmpty) TextSpan(text: ' · ${item.note}', style: text.meta.copyWith(fontSize: 14)),
              ],
            ),
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
        ),
      ),
    );
  }
}

/// Deadlines in the next three weeks, after tomorrow (those are in the agenda).
class ComingUpSection extends StatelessWidget {
  const ComingUpSection({super.key, required this.part, required this.today, required this.matterName, required this.onRetry});

  final Part<List<Deadline>> part;
  final CalendarDay today;
  final String Function(String matterId) matterName;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    if (!part.loading && !part.failed && part.data.isEmpty) return const SizedBox.shrink();
    return TodaySection(
      title: 'Coming up',
      count: part.loading || part.failed ? null : part.data.length,
      child: PartBody<List<Deadline>>(
        part: part,
        onRetry: onRetry,
        builder: (deadlines) {
          return TodayCard(children: [for (final d in deadlines) _DeadlineRow(deadline: d, today: today, matterName: matterName(d.matter))]);
        },
      ),
    );
  }
}

class _DeadlineRow extends StatelessWidget {
  const _DeadlineRow({required this.deadline, required this.today, required this.matterName});

  final Deadline deadline;
  final CalendarDay today;
  final String matterName;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final day = deadline.dueDay;
    final days = day == null ? null : daysUntil(today, day);
    final urgent = days != null && days <= 3;
    final under = [matterName, if (deadline.dueText.isNotEmpty) deadline.dueText].join(' · ');
    return TodayRowTap(
      onTap: () => openFromToday(context, '/matters/${Uri.encodeComponent(deadline.matter)}?tab=deadlines'),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        children: [
          Container(
            width: 48,
            padding: const EdgeInsets.symmetric(vertical: 5),
            decoration: BoxDecoration(
              color: urgent ? status.judgmentSoft : null,
              border: Border.all(color: urgent ? status.judgment.withValues(alpha: 0.4) : status.border),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Column(
              children: [
                Text(day == null ? '' : monthAbbrev(day).toUpperCase(), style: text.meta.copyWith(fontSize: 10.5, height: 1.1).weight(600)),
                const SizedBox(height: 2),
                Text(day == null ? '-' : '${day.day}', style: text.body.copyWith(fontSize: 17, height: 1.1).weight(600)),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(cleanRefs(deadline.title), style: text.body.weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
                if (under.isNotEmpty) Text(under, style: text.meta, maxLines: 1, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          if (days != null) ...[
            const SizedBox(width: 8),
            Text(
              days == 0 ? 'Today' : (days == 1 ? 'Tomorrow' : '$days days'),
              style: text.meta.copyWith(fontSize: 12.5, color: urgent ? status.judgment : null).weight(urgent ? 600 : 400),
            ),
          ],
        ],
      ),
    );
  }
}
