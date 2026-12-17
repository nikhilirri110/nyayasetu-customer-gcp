import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/lifecycle.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/severity_badge.dart';
import '../../ui/skeleton.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../matters/matter_controller.dart';
import '../matters/matter_ui.dart' show countOf;
import '../today/today_common.dart';
import 'issue_bits.dart';
import 'issue_detail.dart';
import 'matter_tab_data.dart';
import 'tab_kit.dart';

/// Issues: the evidence-linked issue register, by severity, with what needs a
/// lawyer first. Each opens its full analysis and the lawyer's call. A link
/// with `?issue=` opens that issue; `?view=changed` (from "Show in register")
/// shows what moved since the last version, `?view=judgment` what waits on a lawyer.
class IssuesTab extends ConsumerStatefulWidget {
  const IssuesTab({super.key, required this.matterId, this.issue, this.view});

  final String matterId;

  /// An issue the link points at (`?issue=`).
  final String? issue;

  /// `?view=`: how the register is filtered (`changed` for what moved since the last version). Read when the tab is built.
  final String? view;

  @override
  ConsumerState<IssuesTab> createState() => _IssuesTabState();
}

class _IssuesTabState extends ConsumerState<IssuesTab> {
  late bool _judgment;
  late bool _changed;
  var _unresolved = false;
  String? _linked;

  @override
  void initState() {
    super.initState();
    _fromView();
    _openLinked();
  }

  @override
  void didUpdateWidget(IssuesTab old) {
    super.didUpdateWidget(old);
    if (old.view != widget.view) _fromView();
    if (old.issue != widget.issue) _openLinked();
  }

  void _fromView() {
    _judgment = widget.view == 'judgment';
    _changed = widget.view == 'changed';
  }

  /// A link to an issue opens it once, over the register.
  void _openLinked() {
    final id = widget.issue;
    if (id == null || id.isEmpty || id == _linked) return;
    _linked = id;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) unawaited(IssueDetail.show(context, matterId: widget.matterId, issueId: id));
    });
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final part = ref.watch(matterIssuesProvider(widget.matterId));
    final refs = ref.watch(issueRefsProvider(widget.matterId));
    final titles = ref.watch(sourceTitlesProvider(widget.matterId));
    final all = part.data;

    if (part.loading && all.isEmpty) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [for (var i = 0; i < 6; i++) const Padding(padding: EdgeInsets.only(bottom: 8), child: Skeleton(height: 64, radius: 12))],
      );
    }
    if (part.failed && all.isEmpty) {
      return TabList(children: [const SizedBox(height: Space.stack), FailedLine(error: part.error!, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll())]);
    }
    if (all.isEmpty) {
      return const TabList(
        children: [
          EmptyState(
            icon: Icons.flag_outlined,
            title: 'No issues yet',
            body: 'Lisa’s findings land here with the clause, the verified quote and her recommendation.',
          ),
        ],
      );
    }

    final judgmentCount = all.where((i) => i.status == IssueStatus.needsJudgment).length;
    final changedCount = all.where(isChanged).length;
    final unresolvedCount = all.where((i) => i.status.isActive).length;
    final shown = [
      for (final i in all)
        if ((!_judgment || i.status == IssueStatus.needsJudgment) && (!_changed || isChanged(i)) && (!_unresolved || i.status.isActive)) i,
    ]..sort((a, b) {
        final byStatus = issueStatusRank(a.status).compareTo(issueStatusRank(b.status));
        return byStatus != 0 ? byStatus : (refs[a.id] ?? '').compareTo(refs[b.id] ?? '');
      });
    final anyFilter = _judgment || _changed || _unresolved;

    return TabList(
      waitFor: matterIssuesQuery(widget.matterId),
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              if (judgmentCount > 0 || _judgment)
                _Toggle(label: 'Needs judgment', count: judgmentCount, on: _judgment, tone: Tone.judgment, onTap: () => setState(() => _judgment = !_judgment)),
              if (changedCount > 0 || _changed)
                _Toggle(label: 'Changed', count: changedCount, on: _changed, tone: Tone.run, onTap: () => setState(() => _changed = !_changed)),
              _Toggle(label: 'Unresolved', count: unresolvedCount, on: _unresolved, tone: Tone.primary, onTap: () => setState(() => _unresolved = !_unresolved)),
            ],
          ),
        ),
        Padding(
          padding: EdgeInsets.only(top: anyFilter ? 0 : 6, bottom: anyFilter ? 0 : 4),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  '${shown.length == all.length ? countOf(all.length, 'issue') : '${shown.length} of ${countOf(all.length, 'issue')}'} · quotes checked against source',
                  style: text.meta.copyWith(fontSize: 13),
                ),
              ),
              if (anyFilter)
                TextButton(
                  style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                  onPressed: () => setState(() => _judgment = _changed = _unresolved = false),
                  child: const Text('Clear'),
                ),
            ],
          ),
        ),
        if (shown.isEmpty)
          EmptyState(
            icon: Icons.filter_alt_off_outlined,
            title: 'No issues match these filters',
            action: TextButton(onPressed: () => setState(() => _judgment = _changed = _unresolved = false), child: const Text('Clear filters')),
          )
        else
          for (final severity in Severity.values)
            if (shown.any((i) => i.severity == severity))
              TodaySection(
                title: switch (severity) {
                  Severity.high => 'High',
                  Severity.medium => 'Medium',
                  Severity.low => 'Low',
                },
                count: shown.where((i) => i.severity == severity).length,
                topGap: 16,
                child: TodayCard(
                  children: [
                    for (final i in shown)
                      if (i.severity == severity)
                        IssueRow(
                          issue: i,
                          reference: refs[i.id] ?? '',
                          document: titles[i.source] ?? '',
                          onTap: () => IssueDetail.show(context, matterId: widget.matterId, issueId: i.id),
                        ),
                  ],
                ),
              ),
      ],
    );
  }
}

class _Toggle extends StatelessWidget {
  const _Toggle({required this.label, required this.count, required this.on, required this.tone, required this.onTap});

  final String label;
  final int count;
  final bool on;
  final Tone tone;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final colors = ToneColors.of(context, tone);
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: FilterChip(
        selected: on,
        showCheckmark: false,
        materialTapTargetSize: MaterialTapTargetSize.padded,
        selectedColor: colors.background,
        side: BorderSide(color: on ? colors.foreground.withValues(alpha: 0.35) : StatusColors.of(context).border),
        label: Text('$label $count', style: TextStyle(color: on ? colors.foreground : null)),
        onSelected: (_) => onTap(),
      ),
    );
  }
}

/// One register row: reference, what changed, status, the title, and where it sits.
class IssueRow extends StatelessWidget {
  const IssueRow({super.key, required this.issue, required this.reference, required this.document, required this.onTap});

  final Issue issue;
  final String reference;
  final String document;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final i = issue;
    final decided = isDecided(i.status);
    final (statusLabel, _) = issueStatusView(i.status);
    return TodayRowTap(
      onTap: onTap,
      label: '$reference, ${i.severity.name} severity, $statusLabel: ${i.title}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 6,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (reference.isNotEmpty) Text(reference, style: text.mono.copyWith(fontSize: 12, color: status.mutedFg)),
              SeverityBadge(severity: i.severity),
              ChangeBadge(change: i.change),
              IssueStatusPill(status: i.status),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            dedash(i.title),
            style: text.body.copyWith(color: decided ? status.mutedFg : null).weight(500),
            maxLines: 3,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: 4),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(topicLabel(i.topic), style: text.meta.copyWith(fontSize: 12.5)),
              if (document.isNotEmpty)
                ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 220),
                  child: Text(dedash(document), style: text.meta.copyWith(fontSize: 12.5), maxLines: 1, overflow: TextOverflow.ellipsis),
                ),
              if (i.section.isNotEmpty) Text(i.section, style: text.mono.copyWith(fontSize: 12, color: Theme.of(context).colorScheme.primary)),
              ConsentPill(value: i.consentRequired),
            ],
          ),
        ],
      ),
    );
  }
}
