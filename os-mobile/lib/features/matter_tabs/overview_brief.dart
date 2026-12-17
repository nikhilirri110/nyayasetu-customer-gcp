import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/spacing.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../core/terms.dart';
import '../../data/citations.dart' show dedash;
import '../../data/lisa_text.dart' show cleanRefs;
import '../../data/models.dart';
import '../../ui/lisa_markdown.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../../ui/tone.dart';
import '../matters/matter_controller.dart';
import '../matters/matter_ui.dart' show countOf;
import '../today/today_common.dart';
import 'matter_tab_scope.dart';

/// Where the matter brief is cut off until the person asks for all of it.
const double _briefPeek = 232;

/// The brief Lisa wrote after reading the whole file: where things stand, the
/// key facts, the dates, what is open. Shown cut short, with the way to read it
/// all; the section steps aside when there is no brief (the web's `MatterBrief`).
class MatterBriefSection extends ConsumerStatefulWidget {
  const MatterBriefSection({super.key, required this.matterId, required this.now, required this.onRetry});

  final String matterId;
  final DateTime now;
  final VoidCallback onRetry;

  @override
  ConsumerState<MatterBriefSection> createState() => _MatterBriefSectionState();
}

class _MatterBriefSectionState extends ConsumerState<MatterBriefSection> {
  var _open = false;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final part = ref.watch(matterBriefProvider(widget.matterId));
    if (part.failed && part.data == null) {
      return TodaySection(
        title: '${terms.Matter} brief',
        child: FailedLine(error: part.error!, onRetry: widget.onRetry),
      );
    }
    final brief = part.data;
    if (brief == null || brief.content.trim().isEmpty) return const SizedBox.shrink();
    // A short brief has nothing to unfold.
    final long = brief.content.length > 420;
    final body = LisaMarkdown(brief.content, dense: true);
    return TodaySection(
      title: '${terms.Matter} brief',
      action: TextButton(
        onPressed: () => context.push(AppRoutes.workProduct(brief.id)),
        style: TextButton.styleFrom(
          minimumSize: const Size(kMinTouchTarget, kMinTouchTarget),
          padding: const EdgeInsets.symmetric(horizontal: 8),
        ),
        child: Text('Open', style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary).weight(500)),
      ),
      child: TodayCard(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (_open || !long)
                body
              else
                Stack(
                  children: [
                    SizedBox(
                      height: _briefPeek,
                      child: ClipRect(
                        child: OverflowBox(alignment: Alignment.topCenter, maxHeight: double.infinity, child: body),
                      ),
                    ),
                    Positioned(
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: 64,
                      child: IgnorePointer(
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            gradient: LinearGradient(
                              begin: Alignment.topCenter,
                              end: Alignment.bottomCenter,
                              colors: [
                                Theme.of(context).colorScheme.surfaceContainerLowest.withValues(alpha: 0),
                                Theme.of(context).colorScheme.surfaceContainerLowest,
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              const SizedBox(height: 4),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      [
                        'Lisa',
                        agoAt(brief.created, now: widget.now),
                        if (brief.briefDocuments > 0) 'from ${countOf(brief.briefDocuments, 'document')}',
                      ].where((p) => p.isNotEmpty).join(' · '),
                      style: text.meta.copyWith(fontSize: 12.5, color: status.mutedFg),
                    ),
                  ),
                  if (long)
                    TextButton(
                      onPressed: () => setState(() => _open = !_open),
                      style: TextButton.styleFrom(
                        minimumSize: const Size(kMinTouchTarget, kMinTouchTarget),
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                      ),
                      child: Text(
                        _open ? 'Show less' : 'Read full brief',
                        style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary).weight(500),
                      ),
                    ),
                ],
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// How many of the issues that changed are listed.
const int _changedShown = 6;

/// What moved since the last version of the documents: the change report and
/// the issues that are new or changed. Steps aside when nothing did (the web's `WhatChanged`).
class WhatChangedSection extends ConsumerWidget {
  const WhatChangedSection({super.key, required this.matterId, required this.now, required this.onRetry});

  final String matterId;
  final DateTime now;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final issues = ref.watch(matterIssuesProvider(matterId));
    final reportPart = ref.watch(matterChangeReportProvider(matterId));
    final report = reportPart.data;
    final changed = [
      for (final i in issues.data)
        if (i.change == IssueChange.added || i.change == IssueChange.changed) i,
    ];
    if (reportPart.failed && report == null) {
      return TodaySection(
        title: 'What changed',
        child: FailedLine(error: reportPart.error!, onRetry: onRetry),
      );
    }
    if (report == null && changed.isEmpty) return const SizedBox.shrink();
    return TodaySection(
      title: 'What changed',
      action: changed.isEmpty
          ? null
          : TextButton(
              onPressed: () => MatterTabScope.go(context, 'issues', view: 'changed'),
              style: TextButton.styleFrom(
                minimumSize: const Size(kMinTouchTarget, kMinTouchTarget),
                padding: const EdgeInsets.symmetric(horizontal: 8),
              ),
              child: Text('Show in register', style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary).weight(500)),
            ),
      child: TodayCard(
        children: [
          if (report != null)
            TodayRowTap(
              onTap: () => context.push(AppRoutes.workProduct(report.id)),
              label: 'Change report: ${report.title}',
              child: Row(
                children: [
                  ExcludeSemantics(child: Icon(Icons.difference_outlined, size: 18, color: status.run)),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(dedash(report.title), style: text.body.weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
                        Text('Change report · ${agoAt(report.created, now: now)}', style: text.meta.copyWith(fontSize: 12.5)),
                      ],
                    ),
                  ),
                  const SizedBox(width: Space.x3),
                  const Disclosure(),
                ],
              ),
            ),
          for (final i in changed.take(_changedShown))
            TodayRowTap(
              onTap: () => MatterTabScope.go(context, 'issues', issue: i.id),
              label: '${i.change == IssueChange.added ? 'New' : 'Changed'} issue: ${i.title}',
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 1, right: 10),
                    child: Pill(
                      label: i.change == IssueChange.added ? 'New' : 'Changed',
                      tone: i.change == IssueChange.added ? Tone.run : Tone.judgment,
                    ),
                  ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(dedash(i.title), style: text.body.copyWith(fontSize: 14.5), maxLines: 2, overflow: TextOverflow.ellipsis),
                        if (cleanRefs(i.changeNote).isNotEmpty)
                          Text(
                            cleanRefs(i.changeNote),
                            style: text.meta.copyWith(fontSize: 12.5),
                            maxLines: 2,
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
    );
  }
}
