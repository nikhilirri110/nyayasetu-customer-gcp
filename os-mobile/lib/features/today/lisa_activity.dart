import 'package:flutter/material.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../core/terms.dart';
import '../../data/lisa_text.dart';
import '../../data/models.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/list_row.dart';
import '../../ui/motion.dart';
import '../../ui/pill.dart';
import '../../ui/step_glyph.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import 'today_common.dart';
import 'today_data.dart';

/// How many finished items show before "and N more".
const int kFinishedShown = 5;

/// What Lisa is doing and what she finished in the last day.
class LisaSection extends StatelessWidget {
  const LisaSection({super.key, required this.working, required this.workingLoading, required this.workingError, required this.finished, required this.now, required this.onRetry});

  final List<WorkingMatter> working;
  final bool workingLoading;

  /// Why her work could not be listed; the section says so instead of "ready".
  final Object? workingError;
  final Part<List<FinishedItem>> finished;
  final DateTime now;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final idle = !workingLoading && workingError == null && working.isEmpty && !finished.loading && !finished.failed && finished.data.isEmpty;
    // Nothing under way and nothing finished: no section (no "ready" filler).
    if (idle) return const SizedBox.shrink();
    return TodaySection(
      title: 'Lisa',
      count: working.isEmpty ? null : working.length,
      icon: LisaMark(size: 16, working: working.isNotEmpty),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (workingError != null && working.isEmpty)
            FailedLine(error: workingError!, onRetry: onRetry)
          else if (workingLoading && working.isEmpty)
            const SectionSkeleton(rows: 1)
          else
            for (final w in working) ...[WorkingCard(work: w, now: now), const SizedBox(height: Space.x3)],
          if (finished.failed)
            FailedLine(error: finished.error!, onRetry: onRetry)
          else if (finished.data.isNotEmpty) ...[
            Padding(
              padding: const EdgeInsets.only(top: 4, bottom: 6),
              child: Semantics(header: true, child: Text('Finished in the last 24 hours', style: text.meta.copyWith(fontSize: 13).weight(500))),
            ),
            FinishedCard(items: finished.data, now: now),
          ],
        ],
      ),
    );
  }
}

class WorkingCard extends StatelessWidget {
  const WorkingCard({super.key, required this.work, required this.now});

  final WorkingMatter work;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final running = work.running;
    final cur = running.firstOrNull;
    final started = cur?.startedAt;
    final mins = started == null ? null : (now.difference(started).inSeconds / 60).round().clamp(0, 1 << 30);
    final Widget body;
    if (work.drafting) {
      body = Text(
        work.objective.isEmpty ? 'Drafting a plan' : 'Drafting a plan for “${work.objective}”',
        style: text.meta.copyWith(fontSize: 14),
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
      );
    } else if (cur != null) {
      final note = cleanRefs(cur.progressNote);
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Padding(padding: EdgeInsets.only(top: 2), child: StepGlyph(status: StepStatus.running)),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(cleanRefs(cur.title), style: text.body.weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
                    const SizedBox(height: 2),
                    Text(note.isNotEmpty ? note : capabilityLabel(cur.capability), style: text.meta, maxLines: 2, overflow: TextOverflow.ellipsis),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: Space.x3),
          Row(
            children: [
              Expanded(child: _Bar(value: (cur.progress <= 0 ? 3 : cur.progress) / 100)),
              const SizedBox(width: 10),
              Text('${cur.progress.round()}%${mins != null ? ' · ${mins}m' : ''}', style: text.meta.copyWith(fontSize: 12.5)),
            ],
          ),
          if (running.length > 1)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('+${running.length - 1} more step${running.length > 2 ? 's' : ''} in parallel', style: text.meta.copyWith(fontSize: 12.5)),
            ),
        ],
      );
    } else {
      final note = cleanRefs(work.matter.lisaNote);
      body = Text(note.isNotEmpty ? note : 'Preparing the next step.', style: text.meta.copyWith(fontSize: 14), maxLines: 2, overflow: TextOverflow.ellipsis);
    }

    return Semantics(
      button: true,
      child: Material(
        color: Theme.of(context).colorScheme.surfaceContainerLowest,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: status.border)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => openFromToday(context, AppRoutes.matter(work.matter.id, tab: 'plan')),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(child: Text(work.matter.name, style: text.body.weight(500), maxLines: 1, overflow: TextOverflow.ellipsis)),
                    if (work.steps.isNotEmpty) ...[const SizedBox(width: 8), Text('${work.done} of ${work.steps.length} steps', style: text.meta.copyWith(fontSize: 12.5))],
                  ],
                ),
                const SizedBox(height: Space.x3),
                body,
                if (work.steps.isNotEmpty) ...[
                  const SizedBox(height: Space.stack),
                  ExcludeSemantics(
                    child: Row(
                      children: [
                        for (var i = 0; i < work.steps.length; i++) ...[
                          if (i > 0) const SizedBox(width: 2),
                          Expanded(child: Container(height: 4, decoration: BoxDecoration(color: _stepColor(context, work.steps[i].status), borderRadius: BorderRadius.circular(2)))),
                        ],
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Color _stepColor(BuildContext context, StepStatus s) {
    final status = StatusColors.of(context);
    return switch (s) {
      StepStatus.completed => status.ok,
      StepStatus.running => status.run,
      StepStatus.waitingApproval || StepStatus.waitingJudgment => status.judgment,
      StepStatus.failed || StepStatus.blocked => status.blocked,
      _ => status.muted,
    };
  }
}

class _Bar extends StatelessWidget {
  const _Bar({required this.value});

  final double value;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    return ExcludeSemantics(
      child: ClipRRect(
        borderRadius: BorderRadius.circular(2),
        child: Stack(
          children: [
            Container(height: 4, color: status.muted),
            FractionallySizedBox(widthFactor: value.clamp(0.03, 1), child: Container(height: 4, color: status.run)),
          ],
        ),
      ),
    );
  }
}

class FinishedCard extends StatelessWidget {
  const FinishedCard({super.key, required this.items, required this.now});

  final List<FinishedItem> items;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final shown = items.take(kFinishedShown).toList();
    // At accessibility sizes the time goes under the title, which keeps the row's width.
    final large = isLargeText(context);
    return TodayCard(
      children: [
        for (final f in shown)
          TodayRowTap(
            onTap: f.event.matter.isEmpty ? null : () => openFromToday(context, AppRoutes.matter(f.event.matter, tab: 'activity')),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(padding: const EdgeInsets.only(top: 2), child: _EventGlyph(type: f.event.type)),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(f.text, style: text.body.copyWith(fontSize: 14), maxLines: large ? 4 : 2, overflow: TextOverflow.ellipsis),
                      if (f.matterName.isNotEmpty) Text(f.matterName, style: text.meta.copyWith(fontSize: 12.5), maxLines: large ? 2 : 1, overflow: TextOverflow.ellipsis),
                      if (large) Text(agoAt(f.event.created, now: now), style: text.meta.copyWith(fontSize: 12.5)),
                    ],
                  ),
                ),
                if (!large) ...[
                  const SizedBox(width: 8),
                  Text(agoAt(f.event.created, now: now), style: text.meta.copyWith(fontSize: 12.5)),
                ],
              ],
            ),
          ),
        if (items.length > kFinishedShown)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Text('and ${items.length - kFinishedShown} more in ${terms.matter} activity', style: text.meta.copyWith(fontSize: 12.5)),
          ),
      ],
    );
  }
}

class _EventGlyph extends StatelessWidget {
  const _EventGlyph({required this.type});

  final String type;

  @override
  Widget build(BuildContext context) {
    final ok = StatusColors.of(context).ok;
    final icon = switch (type) {
      'workproduct.created' => Icons.description_outlined,
      'plan.completed' => Icons.checklist_rounded,
      'deadlines.updated' => Icons.event_outlined,
      _ => null,
    };
    if (icon == null) return const StepGlyph(status: StepStatus.completed);
    return ExcludeSemantics(child: Icon(icon, size: 16, color: ok));
  }
}

/// "Since yesterday": a collapsed row that opens to Lisa's change reports and
/// the findings that are new or changed.
class SinceYesterday extends StatefulWidget {
  const SinceYesterday({super.key, required this.part, required this.now, required this.onRetry});

  final Part<List<ChangeItem>> part;
  final DateTime now;
  final VoidCallback onRetry;

  @override
  State<SinceYesterday> createState() => _SinceYesterdayState();
}

class _SinceYesterdayState extends State<SinceYesterday> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final part = widget.part;
    final items = part.data;
    final canOpen = items.isNotEmpty;
    if (!part.loading && !part.failed && items.isEmpty) return const SizedBox.shrink();
    final subtitle = part.loading
        ? 'Looking'
        : part.failed
            ? "Couldn't load. Tap to try again"
            : items.isEmpty
                ? 'Nothing changed'
                : '${items.length} ${items.length == 1 ? 'change' : 'changes'}';
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: canOpen || part.failed,
            expanded: canOpen ? _open : null,
            child: InkWell(
              onTap: part.failed ? widget.onRetry : (canOpen ? () => setState(() => _open = !_open) : null),
              borderRadius: BorderRadius.circular(8),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                child: Row(
                  children: [
                    Text('SINCE YESTERDAY', style: text.section),
                    const SizedBox(width: 12),
                    Expanded(child: Text(subtitle, style: text.meta, textAlign: TextAlign.end)),
                    if (canOpen) ...[
                      const SizedBox(width: 4),
                      AnimatedRotation(
                        turns: _open ? 0.25 : 0,
                        duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 180),
                        child: const Disclosure(),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
          if (_open && canOpen) ...[
            const SizedBox(height: 6),
            TodayCard(
              children: [
                for (final c in items)
                  TodayRowTap(
                    onTap: () => openFromToday(context, c.route),
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (c.isReport)
                          Padding(padding: const EdgeInsets.only(top: 2, right: 10), child: ExcludeSemantics(child: Icon(Icons.difference_outlined, size: 16, color: status.run)))
                        else
                          Padding(
                            padding: const EdgeInsets.only(top: 1, right: 10),
                            child: Pill(label: c.change == IssueChange.added ? 'New' : 'Changed', tone: c.change == IssueChange.added ? Tone.run : Tone.judgment),
                          ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(c.title, style: text.body.copyWith(fontSize: 14), maxLines: 2, overflow: TextOverflow.ellipsis),
                              Text(
                                c.isReport ? '${c.matterName} · ${agoAt(c.when, now: widget.now)}' : (c.note.isNotEmpty ? c.note : c.matterName),
                                style: text.meta.copyWith(fontSize: 12.5),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
