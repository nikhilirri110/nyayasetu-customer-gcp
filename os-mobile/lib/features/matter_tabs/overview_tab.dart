import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../data/citations.dart' show dedash;
import '../../data/lisa_text.dart' show cleanRefs, humanize, plainSummary;
import '../../data/models.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/pill.dart';
import '../../ui/severity_badge.dart';
import '../../ui/skeleton.dart';
import '../../ui/status_dot.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../ui/motion.dart' show withRefreshHaptic;
import '../../app/theme/spacing.dart';
import '../listening/gaps_panel.dart' show ClientCallsSection;
import '../matters/matter_controller.dart';
import '../matters/matter_ui.dart';
import '../matters/objective_sheet.dart';
import '../today/today_common.dart';
import '../today/today_data.dart' show Part, todayClockProvider;
import 'matter_tab_scope.dart';
import 'overview_brief.dart';

/// Overview: where the matter stands. The objective and what Lisa is doing
/// about it, the numbers, what needs a lawyer, what is coming up and what
/// happened last. Answers the web Overview's questions in one scroll.
class OverviewTab extends ConsumerWidget {
  const OverviewTab({super.key, required this.matterId});

  final String matterId;

  Future<void> _refresh(WidgetRef ref) async {
    ref.read(liveRefreshProvider.notifier).refreshAll();
    try {
      await Future.wait([
        ref.read(liveListProvider(matterPlansQuery(matterId)).future),
        Future<void>.delayed(const Duration(milliseconds: 600)),
      ]).timeout(const Duration(seconds: 6));
    } catch (_) {
      // Offline or slow: whatever arrives later still shows.
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final matter = ref.watch(matterProvider(matterId)).value;
    if (matter == null) return const SizedBox.shrink();
    final now = ref.watch(todayClockProvider)();
    final today = calendarToday(now);
    final bottom = MediaQuery.paddingOf(context).bottom;
    void retry() => ref.read(liveRefreshProvider.notifier).refreshAll();
    return RefreshIndicator.adaptive(
      onRefresh: withRefreshHaptic(() => _refresh(ref)),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.fromLTRB(16, 4, 16, bottom + 32),
        children: [
          ObjectiveSection(matter: matter, today: today, onRetry: retry),
          LisaSection(matter: matter),
          StandingSection(matter: matter, today: today),
          // India: the client's phone, Lisa's calls to them and what is still needed.
          if (ref.watch(indiaSiteProvider)) ClientCallsSection(matterId: matterId),
          MatterBriefSection(matterId: matterId, now: now, onRetry: retry),
          WhatChangedSection(matterId: matterId, now: now, onRetry: retry),
          JudgmentsSection(matterId: matterId, onRetry: retry),
          ApprovalsSection(matterId: matterId, onRetry: retry),
          ComingUpSection(matterId: matterId, today: today, onRetry: retry),
          RecentActivitySection(matterId: matterId, now: now, onRetry: retry),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- objective

/// The roles the server lets give Lisa an objective (`POST .../objective`).
bool canGiveObjective(Role role) => role == Role.partner || role == Role.associate || role == Role.admin || role == Role.unknown;

/// The matter's objective, with the way to set or change it.
class ObjectiveSection extends ConsumerWidget {
  const ObjectiveSection({super.key, required this.matter, required this.today, required this.onRetry});

  final Matter matter;
  final CalendarDay today;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final plans = ref.watch(matterPlansProvider(matter.id));
    final plan = currentPlan(plans.data);
    final role = ref.watch(meProvider.select((u) => u?.role ?? Role.unknown));
    final pending = ref.watch(pendingObjectivesProvider.select((m) => m[matter.id]));
    // The web's rule for showing the composer: the first plan, or one that has ended.
    final planDone = plan == null || const {PlanStatus.completed, PlanStatus.cancelled, PlanStatus.failed}.contains(plan.status);
    // Until the plans are known the composer waits: with the query failed there may be a plan underway.
    final plansKnown = !plans.loading && !plans.failed;
    final pendingShows = pending != null && pending.planId.isNotEmpty && !plans.data.any((p) => p.id == pending.planId);
    final canSet = plansKnown && !pendingShows && planDone && matter.status != MatterStatus.archived && canGiveObjective(role);
    final objective = dedash(matter.objective).trim();
    final target = matter.targetDay;
    final days = target == null ? null : daysBetween(today, target);
    return TodaySection(
      title: 'Objective',
      topGap: 8,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TodayCard(
            padding: const EdgeInsets.all(16),
            children: [
              if (objective.isEmpty)
                Text('No objective yet', style: text.title.copyWith(fontSize: 19, color: status.mutedFg))
              else
                ClampedText(objective, style: text.title.copyWith(fontSize: 18, height: 1.35), maxLines: 4),
              if (target != null)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Row(
                    children: [
                      Icon(Icons.event_outlined, size: 16, color: status.mutedFg),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text.rich(
                          TextSpan(
                            text: 'Target ${calendarDayLabel(target)}',
                            children: [
                              if (days != null)
                                TextSpan(
                                  text: days >= 0 ? ' · ${countOf(days, 'day')} to go' : ' · ${countOf(-days, 'day')} past',
                                  style: TextStyle(color: days < 0 ? status.blocked : (days <= 14 ? status.judgment : null)),
                                ),
                            ],
                          ),
                          style: text.meta.copyWith(fontSize: 13.5),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
          if (plans.failed) ...[const SizedBox(height: Space.x3), FailedLine(error: plans.error!, onRetry: onRetry)],
          if (canSet) ...[
            const SizedBox(height: Space.x3),
            if (objective.isEmpty)
              FilledButton(onPressed: () => _open(context, ref), child: const Text('Give Lisa the objective'))
            else
              OutlinedButton(onPressed: () => _open(context, ref), child: const Text('Change objective')),
          ],
        ],
      ),
    );
  }

  Future<void> _open(BuildContext context, WidgetRef ref) async {
    final sent = await ObjectiveSheet.show(context, matter: matter);
    if (sent == null || !context.mounted) return;
    ref.read(pendingObjectivesProvider.notifier).add(matter.id, PendingObjective(planId: sent.planId, objective: sent.objective));
    AppToast.show(context, 'Lisa is drafting a plan. You approve it before anything runs.', tone: ToastTone.success);
  }
}

/// Text cut to [maxLines] with "More" when it does not fit, "Less" to fold it again.
class ClampedText extends StatefulWidget {
  const ClampedText(this.data, {super.key, required this.style, this.maxLines = 4});

  final String data;
  final TextStyle style;
  final int maxLines;

  @override
  State<ClampedText> createState() => _ClampedTextState();
}

class _ClampedTextState extends State<ClampedText> {
  var _open = false;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return LayoutBuilder(
      builder: (context, box) {
        final painter = TextPainter(
          text: TextSpan(text: widget.data, style: widget.style),
          maxLines: widget.maxLines,
          textDirection: Directionality.of(context),
          textScaler: MediaQuery.textScalerOf(context),
        )..layout(maxWidth: box.maxWidth);
        final overflows = painter.didExceedMaxLines;
        painter.dispose();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.data, style: widget.style, maxLines: _open ? null : widget.maxLines, overflow: _open ? null : TextOverflow.ellipsis),
            if (overflows || _open)
              Semantics(
                button: true,
                child: InkWell(
                  onTap: () => setState(() => _open = !_open),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: kMinTouchTarget, minWidth: kMinTouchTarget),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      widthFactor: 1,
                      child: Text(_open ? 'Less' : 'More', style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary, fontSize: 14).weight(500)),
                    ),
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

// ---------------------------------------------------------------- Lisa

/// What Lisa is doing on this matter: her state and note, and the plan.
class LisaSection extends ConsumerWidget {
  const LisaSection({super.key, required this.matter});

  final Matter matter;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final plans = ref.watch(matterPlansProvider(matter.id));
    final plan = currentPlan(plans.data);
    final pending = ref.watch(pendingObjectivesProvider.select((m) => m[matter.id]));
    final pendingShows = pending != null && pending.planId.isNotEmpty && !plans.data.any((p) => p.id == pending.planId);
    final lisa = lisaStateView(matter.lisaState);
    final note = cleanRefs(matter.lisaNote);
    final compiling = pendingShows || plan?.status == PlanStatus.compiling;
    final compilingObjective = pendingShows ? pending.objective : (plan?.objective ?? '');

    final Widget plan_;
    if (compiling) {
      plan_ = PlanCompiling(objective: compilingObjective);
    } else if (plan == null) {
      plan_ = Text(plans.loading || plans.failed ? '' : 'No plan yet. Give Lisa the objective.', style: text.meta.copyWith(fontSize: 14));
    } else {
      plan_ = _PlanLine(plan: plan);
    }

    return TodaySection(
      title: 'Lisa',
      icon: LisaMark(size: 16, working: lisa.working || compiling),
      child: TodayCard(
        padding: const EdgeInsets.all(16),
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  StatusDot(tone: lisa.tone, pulse: lisa.pulse),
                  const SizedBox(width: 8),
                  Text(lisa.label, style: text.body.weight(500)),
                ],
              ),
              // Lisa's note only when no plan line follows: "Plan ready for
              // your review" under "Waiting on you" over "A plan is ready"
              // said one thing three times.
              if (note.isNotEmpty && plan == null && !compiling) ...[const SizedBox(height: 6), Text(note, style: text.body.copyWith(height: 1.4))],
              if (compiling || plan != null || (!plans.loading && !plans.failed)) ...[const SizedBox(height: Space.stack), plan_],
            ],
          ),
        ],
      ),
    );
  }
}

/// Lisa is drafting a plan for an objective just given.
class PlanCompiling extends StatelessWidget {
  const PlanCompiling({super.key, required this.objective});

  final String objective;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Semantics(
      liveRegion: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Lisa is drafting a plan…', style: text.body.weight(500)),
          if (objective.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text('“${dedash(objective)}”', style: text.meta.copyWith(fontSize: 14), maxLines: 2, overflow: TextOverflow.ellipsis),
          ],
          const SizedBox(height: Space.stack),
          for (final w in const [0.7, 0.55, 0.62, 0.48])
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Row(
                children: [
                  const Skeleton.circle(size: 14),
                  const SizedBox(width: 10),
                  Expanded(child: FractionallySizedBox(alignment: Alignment.centerLeft, widthFactor: w, child: const Skeleton(height: 10))),
                ],
              ),
            ),
          Text('Nothing runs until you approve the plan.', style: text.meta.copyWith(fontSize: 13)),
        ],
      ),
    );
  }
}

class _PlanLine extends StatelessWidget {
  const _PlanLine({required this.plan});

  final Plan plan;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final summary = dedash(plan.summary).trim();
    final (String line, bool action) = switch (plan.status) {
      PlanStatus.proposed => ('A plan is ready for your review.', true),
      PlanStatus.approved || PlanStatus.running => ('Working through the plan.', true),
      PlanStatus.paused => ('The plan is paused.', true),
      PlanStatus.failed => ('The last plan did not finish.', false),
      PlanStatus.completed => ('The last plan is done.', false),
      _ => ('', false),
    };
    if (line.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(line, style: text.body.weight(500)),
        if (summary.isNotEmpty) ...[const SizedBox(height: 4), Text(summary, style: text.meta.copyWith(fontSize: 14), maxLines: 4, overflow: TextOverflow.ellipsis)],
        if (plan.status == PlanStatus.failed && plan.error.isNotEmpty) ...[
          const SizedBox(height: 4),
          Text(dedash(plan.error), style: text.meta.copyWith(fontSize: 14, color: status.blocked), maxLines: 3, overflow: TextOverflow.ellipsis),
        ],
        if (action) ...[
          const SizedBox(height: Space.x3),
          plan.status == PlanStatus.proposed
              ? FilledButton(onPressed: () => MatterTabScope.go(context, 'plan'), child: const Text('Review plan'))
              : OutlinedButton(onPressed: () => MatterTabScope.go(context, 'plan'), child: const Text('Open plan')),
        ],
      ],
    );
  }
}

// ---------------------------------------------------------------- where it stands

/// The numbers, as tiles: high priority, judgments, approvals, documents
/// reviewed and the next deadline. Counts follow the live lists; until those
/// arrive, the matter's own health numbers stand in.
class StandingSection extends ConsumerWidget {
  const StandingSection({super.key, required this.matter, required this.today});

  final Matter matter;
  final CalendarDay today;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final standing = ref.watch(matterStandingProvider(matter.id));
    final issues = ref.watch(matterIssuesProvider(matter.id));
    final open = standing.openIssues;
    final high = standing.highIssues;
    final judgments = standing.judgments;
    final held = standing.approvalsPending;
    final total = standing.sourcesTotal;
    final reviewed = standing.sourcesReviewed;
    final pct = total == 0 ? 0 : (reviewed / total * 100).round();
    final String nextTitle = standing.nextTitle;
    final CalendarDay? nextDay = standing.nextDay;
    final h = matter.health;

    Widget tile(String label, Widget value, {String? hint, VoidCallback? onTap, String? semantics}) => Expanded(
      child: _StatTile(label: label, value: value, hint: hint, onTap: onTap, semantics: semantics),
    );
    final loadingFirst = issues.loading && h.openIssues == 0 && h.judgments == 0;
    return TodaySection(
      title: 'Where it stands',
      child: loadingFirst
          ? const SectionSkeleton(rows: 2)
          : Column(
              children: [
                IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      tile(
                        'High priority',
                        _Number(high, tone: Tone.blocked),
                        hint: open == 0 ? null : '$open open',
                        onTap: () => MatterTabScope.go(context, 'issues'),
                        semantics: '$high high priority, $open open',
                      ),
                      const SizedBox(width: 10),
                      tile(
                        'Needs your judgment',
                        _Number(judgments, tone: Tone.judgment),
                        onTap: () => MatterTabScope.go(context, 'issues'),
                        semantics: '${countOf(judgments, 'issue')} needs your judgment',
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: Space.x3),
                IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      tile(
                        'Approvals',
                        _Number(held, tone: Tone.judgment),
                        hint: held > 0 ? 'Held for you' : null,
                        onTap: () => context.go(AppRoutes.approvals),
                        semantics: held == 0 ? 'No approvals waiting' : '${countOf(held, 'approval')} waiting for you',
                      ),
                      const SizedBox(width: 10),
                      tile(
                        'Documents reviewed',
                        total == 0 ? const _Number(0, none: true) : _Number(pct, suffix: '%', tone: pct >= 100 ? Tone.ok : Tone.run, always: true),
                        hint: total == 0 ? null : '$reviewed of $total',
                        onTap: () => MatterTabScope.go(context, 'documents'),
                        semantics: total == 0 ? 'No documents yet' : '$reviewed of $total documents reviewed',
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: Space.x3),
                Row(
                  children: [
                    tile(
                      'Next deadline',
                      nextDay == null
                          ? const _Number(0, none: true)
                          : Text(shortMonthDay(nextDay, today), style: AppText.of(context).title.copyWith(fontSize: 24)),
                      hint: nextDay == null ? null : [if (nextTitle.isNotEmpty) dedash(nextTitle), dayPhrase(nextDay, today)].join(' · '),
                      semantics: nextDay == null ? 'No upcoming deadline' : 'Next deadline ${calendarDayLabel(nextDay)}, ${dayPhrase(nextDay, today)}',
                    ),
                  ],
                ),
              ],
            ),
    );
  }
}

/// A number that goes quiet at zero (a zero is not news).
class _Number extends StatelessWidget {
  const _Number(this.n, {this.tone = Tone.muted, this.suffix = '', this.none = false, this.always = false});

  final int n;
  final Tone tone;
  final String suffix;

  /// Show a dash: there is nothing to count.
  final bool none;

  /// Keep the tone even at zero.
  final bool always;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final quiet = none || (n == 0 && !always);
    final color = quiet ? status.mutedFg.withValues(alpha: 0.6) : ToneColors.of(context, tone).foreground;
    return ExcludeSemantics(
      child: Text(none ? '–' : '$n$suffix', style: text.body.copyWith(fontSize: 26, height: 1.15, color: color, fontFeatures: const [FontFeature.tabularFigures()]).weight(600)),
    );
  }
}

class _StatTile extends StatelessWidget {
  const _StatTile({required this.label, required this.value, this.hint, this.onTap, this.semantics});

  final String label;
  final Widget value;
  final String? hint;
  final VoidCallback? onTap;
  final String? semantics;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final body = Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(label.toUpperCase(), style: text.section, maxLines: 2, overflow: TextOverflow.ellipsis),
          const SizedBox(height: 6),
          value,
          if (hint != null) ...[const SizedBox(height: 4), Text(hint!, style: text.meta.copyWith(fontSize: 13), maxLines: 2, overflow: TextOverflow.ellipsis)],
        ],
      ),
    );
    return Semantics(
      button: onTap != null,
      label: semantics,
      excludeSemantics: semantics != null,
      child: Material(
        color: scheme.surfaceContainerLowest,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: status.border)),
        clipBehavior: Clip.antiAlias,
        child: onTap == null ? body : InkWell(onTap: onTap, child: body),
      ),
    );
  }
}

// ---------------------------------------------------------------- judgments

/// The text after "Why this needs you:" in an issue's action, which is what the
/// lawyer needs to hear first.
String whyThisNeedsYou(String actionRequired) {
  final parts = actionRequired.split(RegExp(r'\n+\s*Why this needs you:\s*', caseSensitive: false));
  return parts.skip(1).join(' ').trim();
}

/// Issues Lisa has put to a lawyer, most serious first.
class JudgmentsSection extends ConsumerWidget {
  const JudgmentsSection({super.key, required this.matterId, required this.onRetry});

  final String matterId;
  final VoidCallback onRetry;

  static const int shown = 4;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final issues = ref.watch(matterIssuesProvider(matterId));
    final list = [for (final i in issues.data) if (i.status == IssueStatus.needsJudgment) i]
      ..sort((a, b) {
        final bySeverity = _rank(a.severity).compareTo(_rank(b.severity));
        return bySeverity != 0 ? bySeverity : b.readings.length.compareTo(a.readings.length);
      });
    return TodaySection(
      title: 'Needs your judgment',
      count: issues.loading || issues.failed ? null : list.length,
      action: list.length > shown
          ? TextButton(
              onPressed: () => MatterTabScope.go(context, 'issues'),
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: const EdgeInsets.symmetric(horizontal: 8)),
              child: Text('All ${list.length}', style: AppText.of(context).meta.copyWith(color: Theme.of(context).colorScheme.primary).weight(500)),
            )
          : null,
      child: PartBody<List<Issue>>(
        part: Part<List<Issue>>(list, loading: issues.loading, error: issues.error),
        skeletonRows: 1,
        onRetry: onRetry,
        builder: (data) => data.isEmpty
            ? const QuietLine('Nothing is waiting on a lawyer.')
            : TodayCard(children: [for (final i in data.take(shown)) _JudgmentRow(issue: i)]),
      ),
    );
  }

  static int _rank(Severity s) => switch (s) {
    Severity.high => 0,
    Severity.medium => 1,
    Severity.low => 2,
  };
}

class _JudgmentRow extends StatelessWidget {
  const _JudgmentRow({required this.issue});

  final Issue issue;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final i = issue;
    final why = whyThisNeedsYou(i.actionRequired);
    final reason = cleanRefs(why.isNotEmpty ? why : (i.council?.verdict == CouncilVerdict.disputed ? 'The two reviewers disagree on this point.' : i.deviation));
    final under = [if (i.counterparty.isNotEmpty) i.counterparty];
    return TodayRowTap(
      onTap: () => MatterTabScope.go(context, 'issues', issue: i.id),
      label: 'Judgment: ${i.title}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const StatusDot(tone: Tone.judgment),
              const SizedBox(width: 8),
              Text('Judgment', style: text.meta.copyWith(color: ToneColors.of(context, Tone.judgment).foreground).weight(600)),
              const SizedBox(width: 8),
              SeverityBadge(severity: i.severity),
              if (i.section.isNotEmpty) ...[const Spacer(), Flexible(child: Text(i.section, style: text.mono.copyWith(fontSize: 12.5, color: status.mutedFg), maxLines: 1, overflow: TextOverflow.ellipsis))],
            ],
          ),
          const SizedBox(height: 6),
          Text(dedash(i.title), style: text.body.weight(500), maxLines: 3, overflow: TextOverflow.ellipsis),
          if (under.isNotEmpty) ...[const SizedBox(height: 2), Text(under.join(' · '), style: text.meta, maxLines: 1, overflow: TextOverflow.ellipsis)],
          if (reason.isNotEmpty) ...[const SizedBox(height: 4), Text(reason, style: text.meta.copyWith(fontSize: 13.5, color: text.body.color?.withValues(alpha: 0.8)), maxLines: 2, overflow: TextOverflow.ellipsis)],
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- approvals

/// Approvals held for a lawyer on this matter. Each opens its own screen.
class ApprovalsSection extends ConsumerWidget {
  const ApprovalsSection({super.key, required this.matterId, required this.onRetry});

  final String matterId;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final approvals = ref.watch(matterPendingApprovalsProvider(matterId));
    // Nothing waiting is already said by the approvals tile; the section steps aside.
    if (!approvals.loading && !approvals.failed && approvals.data.isEmpty) return const SizedBox.shrink();
    return TodaySection(
      title: 'Approvals waiting',
      count: approvals.loading || approvals.failed ? null : approvals.data.length,
      child: PartBody<List<Approval>>(
        part: approvals,
        skeletonRows: 1,
        onRetry: onRetry,
        builder: (data) => TodayCard(children: [for (final a in data) _ApprovalRow(approval: a)]),
      ),
    );
  }
}

class _ApprovalRow extends StatelessWidget {
  const _ApprovalRow({required this.approval});

  final Approval approval;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final a = approval;
    final why = cleanRefs(a.reason.isNotEmpty ? a.reason : a.summary);
    final unresolved = a.unresolvedCount > 0 ? countOf(a.unresolvedCount, 'unresolved issue') : 'No unresolved issues';
    return TodayRowTap(
      onTap: () => context.push(AppRoutes.approval(a.id)),
      label: 'Approval: ${a.title}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.lock_outline, size: 16, color: ToneColors.of(context, Tone.judgment).foreground),
              const SizedBox(width: 8),
              Expanded(child: Text(dedash(a.title), style: text.body.weight(500), maxLines: 2, overflow: TextOverflow.ellipsis)),
              if (a.requiredRole == RequiredRole.partner) ...[const SizedBox(width: 8), const Pill(label: 'Partner approval', tone: Tone.judgment)],
            ],
          ),
          if (why.isNotEmpty) ...[const SizedBox(height: 4), Text(why, style: text.meta.copyWith(fontSize: 13.5), maxLines: 2, overflow: TextOverflow.ellipsis)],
          const SizedBox(height: 4),
          Text('Basis: ${countOf(a.basisCount, 'source')} · $unresolved', style: text.meta.copyWith(fontSize: 12.5)),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- coming up

class ComingUpSection extends ConsumerWidget {
  const ComingUpSection({super.key, required this.matterId, required this.today, required this.onRetry});

  final String matterId;
  final CalendarDay today;
  final VoidCallback onRetry;

  static const int shown = 5;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final deadlines = ref.watch(matterDeadlinesProvider(matterId));
    // Dates are the earliest first. Overdue ones stay (they are the most urgent).
    final dated = [for (final d in deadlines.data) if (d.dueDay != null) d];
    return TodaySection(
      title: 'Coming up',
      child: PartBody<List<Deadline>>(
        part: Part<List<Deadline>>(dated, loading: deadlines.loading, error: deadlines.error),
        skeletonRows: 1,
        onRetry: onRetry,
        builder: (data) => data.isEmpty
            ? const QuietLine('No upcoming deadlines.')
            : TodayCard(children: [for (final d in data.take(shown)) _DeadlineRow(deadline: d, today: today)]),
      ),
    );
  }
}

class _DeadlineRow extends StatelessWidget {
  const _DeadlineRow({required this.deadline, required this.today});

  final Deadline deadline;
  final CalendarDay today;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final d = deadline;
    final day = d.dueDay!;
    final n = daysBetween(today, day);
    final late = n < 0;
    final soon = n >= 0 && n <= 7;
    final color = late ? status.blocked : (soon ? status.judgment : status.mutedFg);
    final when = [
      shortDay(day),
      if (!d.allDay && d.due != null) clockTime(d.due!),
    ].join(' · ');
    final kind = d.kind == DeadlineKind.unknown ? '' : humanize(d.kind.wire);
    return TodayRowTap(
      onTap: null,
      child: Row(
        children: [
          Icon(Icons.event_outlined, size: 18, color: color),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(dedash(d.title), style: text.body, maxLines: 2, overflow: TextOverflow.ellipsis),
                const SizedBox(height: 2),
                Text([when, if (kind.isNotEmpty) kind].join(' · '), style: text.meta.copyWith(fontSize: 13), maxLines: 1, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Text(late ? 'Overdue' : (n == 0 ? 'Today' : '${n}d'), style: text.meta.copyWith(color: color, fontSize: 13).weight(late || soon ? 600 : 400)),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- activity

class RecentActivitySection extends ConsumerWidget {
  const RecentActivitySection({super.key, required this.matterId, required this.now, required this.onRetry});

  final String matterId;
  final DateTime now;
  final VoidCallback onRetry;

  static const int shown = 5;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final events = ref.watch(matterRecentEventsProvider(matterId));
    return TodaySection(
      title: 'Recent activity',
      action: TextButton(
        onPressed: () => MatterTabScope.go(context, 'activity'),
        style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: const EdgeInsets.symmetric(horizontal: 8)),
        child: Text('Audit trail', style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary).weight(500)),
      ),
      child: PartBody<List<AuditEvent>>(
        part: events,
        skeletonRows: 2,
        onRetry: onRetry,
        builder: (data) => data.isEmpty
            ? const QuietLine('No activity yet.')
            : TodayCard(
                children: [
                  for (final e in data.take(shown))
                    TodayRowTap(
                      onTap: null,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(plainSummary(e.summary, model: e.model), style: text.body.copyWith(fontSize: 14.5), maxLines: 3, overflow: TextOverflow.ellipsis),
                          const SizedBox(height: 2),
                          Text(
                            [if (e.actorLabel.isNotEmpty) e.actorLabel, agoAt(e.created, now: now)].join(' · '),
                            style: text.meta.copyWith(fontSize: 12.5),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}
