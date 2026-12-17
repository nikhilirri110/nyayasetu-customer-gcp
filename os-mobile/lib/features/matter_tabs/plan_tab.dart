import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/me.dart';
import '../../core/lifecycle.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../data/citations.dart' show dedash;
import '../../data/lisa_text.dart' show capabilityLabel;
import '../../data/models.dart';
import '../../ui/decision_bar.dart';
import '../../ui/pill.dart';
import '../../ui/risk_badge.dart';
import '../../ui/skeleton.dart';
import '../../ui/step_glyph.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../evidence/evidence_data.dart' show lawyerWord, personNameProvider;
import '../matters/matter_controller.dart';
import '../matters/matter_ui.dart';
import '../today/today_common.dart';
import '../today/today_data.dart' show todayClockProvider;
import 'matter_tab_data.dart';
import 'matter_tab_scope.dart';
import 'overview_tab.dart' show ObjectiveSection, PlanCompiling;
import 'tab_kit.dart';

/// The plan's status in words and tone (the web's `PLAN_STATUS`).
(String, Tone) planStatusView(PlanStatus s) => switch (s) {
  PlanStatus.compiling => ('Drafting', Tone.run),
  PlanStatus.proposed => ('Awaiting your review', Tone.judgment),
  PlanStatus.approved => ('Approved', Tone.run),
  PlanStatus.running => ('Running', Tone.run),
  PlanStatus.paused => ('Paused', Tone.judgment),
  PlanStatus.completed => ('Complete', Tone.ok),
  PlanStatus.cancelled => ('Cancelled', Tone.muted),
  PlanStatus.failed => ('Failed', Tone.blocked),
  PlanStatus.unknown => ('Plan', Tone.muted),
};

/// Policy references as a lawyer reads them ("execution_policy.class_3" becomes
/// "matter policy, class 3"), the web's `humanPolicy`.
String humanPolicy(String s) => s
    .replaceAllMapped(
      RegExp(r'\(?\s*execution_policy\.class_(\d)\s*\)?'),
      (m) => m[0]!.startsWith('(') ? '(${terms.matter} policy, class ${m[1]})' : '${terms.matter} policy, class ${m[1]}',
    )
    .replaceAll('residency.single_region', 'single-region residency')
    .replaceAll('professional_supervision', 'professional supervision');

/// What the matter's policy says about a step, and its tone (the web's `policyText`).
(String, Tone) policyLine(PlanStep step, String lawyer) {
  final p = step.policyDecision;
  final reason = humanPolicy(dedash(p?.reason ?? '')).replaceFirst(RegExp(r'\.$'), '');
  if (p == null) {
    return step.requiresApproval ? ('Requires $lawyer approval', Tone.judgment) : ('Awaiting policy check', Tone.muted);
  }
  if (p.rule == ExecutionRule.blocked) return ('Blocked: ${reason.isEmpty ? 'not permitted under matter policy' : reason}', Tone.blocked);
  if (p.rule == ExecutionRule.approval || step.requiresApproval) {
    return ('Requires $lawyer approval: ${reason.isEmpty ? 'matter policy' : reason}', Tone.judgment);
  }
  return ('Automatic: ${reason.isEmpty ? 'permitted under matter policy' : reason}', Tone.muted);
}

/// "45s", "3m 12s", "1h 4m".
String stepDuration(DateTime? start, DateTime? end, DateTime now) {
  if (start == null) return '';
  final sec = ((end ?? now).difference(start).inSeconds).clamp(0, 1 << 31);
  if (sec < 60) return '${sec}s';
  final m = sec ~/ 60;
  return m < 60 ? '${m}m ${sec % 60}s' : '${m ~/ 60}h ${m % 60}m';
}

const _noModelCapabilities = {'source.ingest', 'deadlines.track', 'email.send_external', 'workproduct.approve'};

/// Plan: Lisa's plan for the objective. A proposed plan is reviewed here: steps
/// can be removed before approving, the plan revised or cancelled. A running
/// plan can be paused. The web's Plan tab.
class PlanTab extends ConsumerStatefulWidget {
  const PlanTab({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<PlanTab> createState() => _PlanTabState();
}

class _PlanTabState extends ConsumerState<PlanTab> {
  /// Steps the lawyer has taken out of a proposed plan, by plan.
  final _skip = <String>{};
  String? _skipPlan;
  final _flight = SingleFlight();

  OsApi get _api => ref.read(osApiProvider);

  Future<void> _approve(Plan plan, int active) async {
    if (active == 0) {
      AppToast.show(context, 'Keep at least one step to approve the plan.', tone: ToastTone.error);
      return;
    }
    await planAction(_api, plan.id, 'approve', skip: [..._skip]);
    if (!mounted) return;
    setState(_skip.clear);
    AppToast.show(context, 'Plan approved. Lisa is starting.', tone: ToastTone.success);
  }

  Future<void> _revise(Plan plan) async {
    var wording = '';
    final send = await confirmSheet(
      context,
      title: 'Revise the plan',
      body: 'Tell Lisa what to change. She drafts a new plan for you to review; nothing runs until you approve it.',
      confirmLabel: 'Send to Lisa',
      fieldLabel: 'What to change',
      fieldHint: 'Skip the email; add a regulatory approvals check.',
      onText: (t) => wording = t,
    );
    if (!send || !mounted) return;
    final change = wording.trim();
    final objective = change.isEmpty ? plan.objective : '${plan.objective}\n\nRevision from the lawyer: $change';
    await _flight.run(context, () async {
      await planAction(_api, plan.id, 'revise', objective: objective);
      if (mounted) AppToast.show(context, 'Lisa is revising the plan.', tone: ToastTone.success);
    }, onChange: () => setState(() {}));
  }

  Future<void> _cancel(Plan plan) async {
    final yes = await confirmSheet(
      context,
      title: 'Cancel this plan?',
      body: 'Lisa stops and nothing else in this plan runs. Work already done stays on the ${terms.matter}.',
      confirmLabel: 'Cancel plan',
      destructive: true,
    );
    if (!yes || !mounted) return;
    await _flight.run(context, () async {
      await planAction(_api, plan.id, 'cancel');
      if (mounted) AppToast.show(context, 'Plan cancelled.', tone: ToastTone.success);
    }, onChange: () => setState(() {}));
  }

  Future<void> _pauseOrResume(Plan plan) async {
    final pause = plan.status == PlanStatus.running;
    await _flight.run(context, () async {
      await planAction(_api, plan.id, pause ? 'pause' : 'resume');
      if (mounted) AppToast.show(context, pause ? 'Lisa is paused.' : 'Lisa is carrying on.', tone: ToastTone.success);
    }, onChange: () => setState(() {}));
  }

  @override
  Widget build(BuildContext context) {
    final matter = ref.watch(matterProvider(widget.matterId)).value;
    if (matter == null) return const SizedBox.shrink();
    final plans = ref.watch(matterPlansProvider(widget.matterId));
    final steps = ref.watch(matterStepsProvider(widget.matterId));
    final pending = ref.watch(pendingObjectivesProvider.select((m) => m[widget.matterId]));
    final role = ref.watch(meProvider.select((u) => u?.role ?? Role.unknown));
    final now = ref.watch(todayClockProvider)();
    final today = calendarToday(now);
    void retry() => ref.read(liveRefreshProvider.notifier).refreshAll();

    if (plans.loading && plans.data.isEmpty) return const _PlanSkeleton();
    if (plans.failed && plans.data.isEmpty) {
      return TabList(children: [const SizedBox(height: Space.stack), FailedLine(error: plans.error!, onRetry: retry)]);
    }

    final plan = currentPlan(plans.data);
    final pendingShows = pending != null && pending.planId.isNotEmpty && !plans.data.any((p) => p.id == pending.planId);
    if (pendingShows || plan?.status == PlanStatus.compiling) {
      return TabList(
        children: [
          const SizedBox(height: Space.stack),
          TabPanel(child: PlanCompiling(objective: pendingShows ? pending.objective : plan!.objective)),
        ],
      );
    }
    if (plan == null) {
      return TabList(
        waitFor: matterPlansQuery(widget.matterId),
        children: [
          ObjectiveSection(matter: matter, today: today, onRetry: retry),
          const SizedBox(height: 16),
          const QuietLine('No plan yet. Give Lisa the objective and she will propose one for your approval.'),
        ],
      );
    }

    // Steps the lawyer removed belong to the plan they were removed from.
    if (_skipPlan != plan.id) {
      _skipPlan = plan.id;
      _skip.clear();
    }
    final planSteps = [for (final s in steps.data) if (s.step.plan == plan.id) s];
    final proposed = plan.status == PlanStatus.proposed;
    final canAct = canRunPlans(role);
    final active = [for (final s in planSteps) if (!_skip.contains(s.step.id) && s.step.status != StepStatus.skipped) s];
    final byKey = {for (final s in planSteps) s.step.key: s.step};
    final previous = [for (final p in plans.data) if (p.id != plan.id) p];
    final lawyer = lawyerWord(ref.watch(siteProvider));

    final list = TabList(
      waitFor: matterPlansQuery(widget.matterId),
      bottomGap: proposed && canAct ? 140 : 32,
      children: [
        const SizedBox(height: 8),
        _PlanHeader(
          plan: plan,
          steps: planSteps,
          now: now,
          busy: _flight.busy,
          onPauseResume: canAct && (plan.status == PlanStatus.running || plan.status == PlanStatus.paused) ? () => _pauseOrResume(plan) : null,
        ),
        if (proposed) ...[
          const SizedBox(height: 16),
          _ReviewCard(
            steps: active.length,
            removed: _skip.length,
            calls: _estimateCalls(matter, active),
            canAct: canAct,
            onCancel: _flight.busy ? null : () => _cancel(plan),
          ),
        ],
        TodaySection(
          title: 'Steps',
          count: planSteps.isEmpty ? null : planSteps.length,
          child: steps.loading && planSteps.isEmpty
              ? const SectionSkeleton(rows: 3)
              : planSteps.isEmpty
              ? const QuietLine('No steps recorded.')
              : TodayCard(
                  children: [
                    for (var i = 0; i < planSteps.length; i++)
                      _StepRow(
                        key: ValueKey(planSteps[i].step.id),
                        view: planSteps[i],
                        index: i,
                        byKey: byKey,
                        now: now,
                        lawyer: lawyer,
                        proposed: proposed && canAct,
                        removed: _skip.contains(planSteps[i].step.id),
                        onToggle: () => setState(() {
                          final id = planSteps[i].step.id;
                          if (!_skip.remove(id)) _skip.add(id);
                        }),
                      ),
                  ],
                ),
        ),
        if (plan.status == PlanStatus.completed || plan.status == PlanStatus.failed) ObjectiveSection(matter: matter, today: today, onRetry: retry),
        if (previous.isNotEmpty)
          TodaySection(
            title: 'Earlier plans and update runs',
            child: TodayCard(
              children: [
                for (final p in previous) _PreviousPlan(plan: p, steps: [for (final s in steps.data) if (s.step.plan == p.id) s.step]),
              ],
            ),
          ),
      ],
    );

    if (!proposed || !canAct) return list;
    return Stack(
      children: [
        Positioned.fill(child: list),
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: DecisionBar(
            actions: [
              // The sheet asks first; the bar does not spin while it is open.
              DecisionAction(label: 'Revise', kind: DecisionKind.secondary, onPressed: () async => fire(() => _revise(plan))),
              DecisionAction(
                label: 'Approve and start',
                kind: DecisionKind.primary,
                onPressed: () => _approve(plan, active.length),
                onError: (e) => showFailure(context, e),
              ),
            ],
          ),
        ),
      ],
    );
  }

  /// About how many model calls the plan makes (the web's estimate).
  int _estimateCalls(Matter matter, List<StepView> active) {
    final modelSteps = active.where((s) => !_noModelCapabilities.contains(s.step.capability)).length;
    final docs = matter.health.sourcesTotal > 0 ? matter.health.sourcesTotal : ref.read(matterStandingProvider(matter.id)).documents;
    final est = ((docs > 0 ? docs : 20) * 2.2 + modelSteps * 3).round();
    return est < 10 ? 10 : est;
  }
}

class _PlanSkeleton extends StatelessWidget {
  const _PlanSkeleton();

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(16),
    children: const [Skeleton(height: 140, radius: 12), SizedBox(height: 16), Skeleton(height: 64, radius: 12), SizedBox(height: 8), Skeleton(height: 64, radius: 12)],
  );
}

/// The plan's status, objective, summary, assumptions and questions.
class _PlanHeader extends ConsumerWidget {
  const _PlanHeader({required this.plan, required this.steps, required this.now, required this.busy, this.onPauseResume});

  final Plan plan;
  final List<StepView> steps;
  final DateTime now;
  final bool busy;
  final VoidCallback? onPauseResume;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final (label, tone) = planStatusView(plan.status);
    final counted = steps.where((s) => s.step.status != StepStatus.skipped).length;
    final done = steps.where((s) => s.step.status == StepStatus.completed).length;
    final cost = steps.fold<double>(0, (a, s) => a + s.step.costUsd);
    final live = !const {PlanStatus.completed, PlanStatus.cancelled, PlanStatus.failed}.contains(plan.status);
    final approver = ref.watch(personNameProvider(plan.approvedBy));
    final summary = dedash(plan.summary).trim();
    return TabPanel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Pill(label: label, tone: tone),
              if (plan.kind == PlanKind.incremental) Text('Update run', style: text.meta),
              Text(
                [if (live && counted > 0) '$done of $counted done', '${usd(cost > 0 ? cost : plan.costUsd)} API-equivalent'].join(' · '),
                style: text.meta.copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
              ),
            ],
          ),
          if (plan.approvedBy.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text('Approved by ${approver.isEmpty ? 'a lawyer' : approver} ${relTimeAt(plan.approvedAt, now: now)}', style: text.meta),
          ],
          const SizedBox(height: 16),
          const CapsLabel('Objective'),
          const SizedBox(height: 6),
          Text(dedash(plan.objective), style: text.title.copyWith(fontSize: 19, height: 1.35)),
          if (summary.isNotEmpty) ...[
            const SizedBox(height: Space.x3),
            Text(summary, style: text.body.copyWith(fontFamily: text.title.fontFamily, fontSize: 15.5, height: 1.5)),
          ],
          if (plan.error.isNotEmpty && plan.status == PlanStatus.failed) ...[
            const SizedBox(height: Space.x3),
            Text(humanPolicy(dedash(plan.error)), style: text.meta.copyWith(color: status.blocked, fontSize: 14)),
          ],
          if (plan.assumptions.isNotEmpty) ...[
            const SizedBox(height: 16),
            _NoteBox(icon: Icons.checklist_rounded, label: 'Lisa’s assumptions', items: plan.assumptions),
          ],
          if (plan.questions.isNotEmpty) ...[
            const SizedBox(height: Space.stack),
            _NoteBox(
              icon: Icons.help_outline_rounded,
              label: 'Lisa’s questions for you',
              items: plan.questions,
              numbered: true,
              tone: Tone.judgment,
              footer: 'Answer in the Lisa tab, or when you revise the plan.',
            ),
          ],
          if (onPauseResume != null) ...[
            const SizedBox(height: 16),
            OutlinedButton.icon(
              style: compactButton(),
              onPressed: busy ? null : onPauseResume,
              icon: Icon(plan.status == PlanStatus.running ? Icons.pause_rounded : Icons.play_arrow_rounded, size: 18),
              label: Text(plan.status == PlanStatus.running ? 'Pause Lisa' : 'Resume'),
            ),
          ],
        ],
      ),
    );
  }
}

class _NoteBox extends StatelessWidget {
  const _NoteBox({required this.icon, required this.label, required this.items, this.numbered = false, this.tone, this.footer});

  final IconData icon;
  final String label;
  final List<String> items;
  final bool numbered;
  final Tone? tone;
  final String? footer;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final color = tone == null ? null : ToneColors.of(context, tone!).foreground;
    return TabPanel(
      tone: tone,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CapsLabel(label, icon: icon, color: color),
          const SizedBox(height: 8),
          for (var i = 0; i < items.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: 20,
                    child: Text(numbered ? '${i + 1}.' : '·', style: text.mono.copyWith(fontSize: 12.5, color: color ?? text.meta.color)),
                  ),
                  Expanded(child: Text(dedash(items[i]), style: text.body.copyWith(fontSize: 14, height: 1.45))),
                ],
              ),
            ),
          if (footer != null) Text(footer!, style: text.meta.copyWith(fontSize: 12.5)),
        ],
      ),
    );
  }
}

/// What approving means, with the way to cancel.
class _ReviewCard extends StatelessWidget {
  const _ReviewCard({required this.steps, required this.removed, required this.calls, required this.canAct, this.onCancel});

  final int steps;
  final int removed;
  final int calls;
  final bool canAct;
  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return TabPanel(
      tone: Tone.judgment,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Review Lisa’s plan', style: text.body.copyWith(fontSize: 16).weight(600)),
          const SizedBox(height: 4),
          Text(
            '${countOf(steps, 'step')}${removed > 0 ? ' ($removed removed)' : ''} · about $calls model calls, usually 8 to 15 minutes. '
            'Steps that need approval stop for you. Nothing runs until you approve.',
            style: text.meta.copyWith(fontSize: 13.5, height: 1.4),
          ),
          if (!canAct) ...[
            const SizedBox(height: 8),
            Text('A partner, associate or admin on the ${terms.matter} approves the plan.', style: text.meta.copyWith(fontSize: 13.5)),
          ],
          if (canAct) ...[
            const SizedBox(height: 4),
            TextButton(
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
              onPressed: onCancel,
              child: const Text('Cancel plan'),
            ),
          ],
        ],
      ),
    );
  }
}

/// One step: number, glyph, title, what kind of work, its risk, what the policy
/// says, progress while running, and the detail on tap.
class _StepRow extends StatefulWidget {
  const _StepRow({
    super.key,
    required this.view,
    required this.index,
    required this.byKey,
    required this.now,
    required this.lawyer,
    required this.proposed,
    required this.removed,
    required this.onToggle,
  });

  final StepView view;
  final int index;
  final Map<String, PlanStep> byKey;
  final DateTime now;
  final String lawyer;

  /// The plan is waiting for review and the person may change it.
  final bool proposed;
  final bool removed;
  final VoidCallback onToggle;

  @override
  State<_StepRow> createState() => _StepRowState();
}

class _StepRowState extends State<_StepRow> {
  late bool _open = const {StepStatus.running, StepStatus.failed, StepStatus.blocked}.contains(widget.view.step.status);

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final s = widget.view.step;
    final skipped = widget.removed || s.status == StepStatus.skipped;
    final (policy, policyTone) = policyLine(s, widget.lawyer);
    final deps = [for (final k in s.dependsOn) if (widget.byKey[k] != null) dedash(widget.byKey[k]!.title)];
    final title = dedash(s.title);
    return Opacity(
      opacity: skipped ? 0.55 : 1,
      child: Container(
        color: s.status == StepStatus.running ? status.runSoft.withValues(alpha: 0.4) : null,
        child: InkWell(
          onTap: () => setState(() => _open = !_open),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 14, 12, 14),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(
                  width: 22,
                  child: Text('${widget.index + 1}', textAlign: TextAlign.right, style: text.mono.copyWith(fontSize: 12, color: status.mutedFg)),
                ),
                const SizedBox(width: 8),
                Padding(padding: const EdgeInsets.only(top: 2), child: StepGlyph(status: widget.removed ? StepStatus.skipped : s.status)),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Semantics(
                        label: '${widget.removed ? 'Removed: ' : ''}$title',
                        excludeSemantics: true,
                        child: Text(
                          title,
                          style: text.body.copyWith(decoration: skipped ? TextDecoration.lineThrough : null).weight(500),
                        ),
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        children: [Pill(label: capabilityLabel(s.capability)), RiskBadge(risk: s.riskClass)],
                      ),
                      const SizedBox(height: 6),
                      Text(policy, style: text.meta.copyWith(fontSize: 12.5, color: policyTone == Tone.muted ? null : ToneColors.of(context, policyTone).foreground)),
                      if (s.status == StepStatus.running) ...[
                        const SizedBox(height: 8),
                        ThinProgress(value: s.progress),
                        const SizedBox(height: 4),
                        Text(
                          '${s.progressNote.isEmpty ? 'Working…' : dedash(s.progressNote)} · ${stepDuration(s.startedAt, null, widget.now)}',
                          style: text.meta.copyWith(fontSize: 12.5),
                        ),
                      ],
                      if (!_open && s.status == StepStatus.completed && s.progressNote.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(dedash(s.progressNote), style: text.meta.copyWith(fontSize: 13), maxLines: 2, overflow: TextOverflow.ellipsis),
                      ],
                      if (_open) _StepDetail(view: widget.view, deps: deps, now: widget.now),
                      const SizedBox(height: 6),
                      if (widget.proposed && s.status == StepStatus.queued)
                        OutlinedButton(
                          key: ValueKey('toggle-${s.id}'),
                          style: compactButton(),
                          onPressed: widget.onToggle,
                          child: Text(widget.removed ? 'Restore step' : 'Remove step'),
                        )
                      else
                        _StepStatusCell(step: s),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.only(left: 4),
                  child: Icon(_open ? Icons.expand_less_rounded : Icons.expand_more_rounded, size: 20, color: status.mutedFg),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StepDetail extends StatelessWidget {
  const _StepDetail({required this.view, required this.deps, required this.now});

  final StepView view;
  final List<String> deps;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final s = view.step;
    String stamp(DateTime d) => dateTime(d.toIso8601String());
    final facts = [
      if (s.startedAt != null) 'Started ${stamp(s.startedAt!)}',
      if (s.finishedAt != null) 'Finished ${stamp(s.finishedAt!)} (${stepDuration(s.startedAt, s.finishedAt, now)})',
      if (s.costUsd > 0) '${usd(s.costUsd)} API-equivalent',
      if (s.attempts > 1) '${s.attempts} attempts',
    ];
    Widget box(String body, Color bg, {Color? fg}) => Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(8)),
      child: Text(body, style: text.meta.copyWith(fontSize: 13, color: fg, height: 1.4)),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (s.description.isNotEmpty) ...[const SizedBox(height: 8), Text(dedash(s.description), style: text.body.copyWith(fontSize: 14, height: 1.45))],
        if (deps.isNotEmpty) ...[const SizedBox(height: 6), Text('After: ${deps.join(' · ')}', style: text.meta.copyWith(fontSize: 12.5))],
        if (view.output.isNotEmpty && s.status != StepStatus.running) box('Output: ${dedash(view.output)}', status.muted),
        if (s.error.isNotEmpty) box(humanPolicy(dedash(s.error)), status.blockedSoft, fg: status.blocked),
        if (facts.isNotEmpty) ...[const SizedBox(height: 6), Text(facts.join(' · '), style: text.meta.copyWith(fontSize: 12.5))],
      ],
    );
  }
}

/// Where a step stands, and where to go when it waits on the lawyer.
class _StepStatusCell extends StatelessWidget {
  const _StepStatusCell({required this.step});

  final PlanStep step;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final meta = stepMeta[step.status]!;
    Widget link(String label, VoidCallback onTap) => TextButton(
      style: TextButton.styleFrom(
        minimumSize: const Size(kMinTouchTarget, kMinTouchTarget),
        padding: EdgeInsets.zero,
        foregroundColor: ToneColors.of(context, Tone.judgment).foreground,
        alignment: Alignment.centerLeft,
      ),
      onPressed: onTap,
      child: Text('$label →', style: text.meta.copyWith(fontSize: 13, color: ToneColors.of(context, Tone.judgment).foreground).weight(500)),
    );
    if (step.status == StepStatus.waitingApproval) {
      return link('Waiting for your approval', () => context.push(step.approval.isEmpty ? AppRoutes.approvals : AppRoutes.approval(step.approval)));
    }
    if (step.status == StepStatus.waitingJudgment) {
      return link('Needs your judgment', () => MatterTabScope.go(context, 'issues', view: 'judgment'));
    }
    final color = meta.tone == Tone.muted || meta.tone == Tone.ok ? StatusColors.of(context).mutedFg : ToneColors.of(context, meta.tone).foreground;
    return Text(meta.label, style: text.meta.copyWith(fontSize: 12.5, color: color).weight(meta.tone == Tone.muted || meta.tone == Tone.ok ? 400 : 500));
  }
}

class _PreviousPlan extends StatefulWidget {
  const _PreviousPlan({required this.plan, required this.steps});

  final Plan plan;
  final List<PlanStep> steps;

  @override
  State<_PreviousPlan> createState() => _PreviousPlanState();
}

class _PreviousPlanState extends State<_PreviousPlan> {
  var _open = false;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final p = widget.plan;
    final (label, tone) = planStatusView(p.status);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TodayRowTap(
          onTap: () => setState(() => _open = !_open),
          label: '${dedash(p.objective)}, $label',
          child: Row(
            children: [
              Icon(Icons.history_rounded, size: 18, color: status.mutedFg),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(dedash(p.objective), style: text.body.copyWith(fontSize: 14.5), maxLines: 2, overflow: TextOverflow.ellipsis),
                    const SizedBox(height: 2),
                    Text(
                      [
                        p.kind == PlanKind.incremental ? 'Update run' : 'Objective plan',
                        if (p.created != null) dateTime(p.created!.toIso8601String()),
                        countOf(widget.steps.length, 'step'),
                        usd(p.costUsd),
                      ].join(' · '),
                      style: text.meta.copyWith(fontSize: 12.5),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Pill(label: label, tone: tone),
            ],
          ),
        ),
        if (_open)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (p.summary.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(dedash(p.summary), style: text.meta.copyWith(fontSize: 13.5))),
                if (widget.steps.isEmpty) Text('No steps recorded', style: text.meta),
                for (final s in widget.steps)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: Row(
                      children: [
                        StepGlyph(status: s.status, size: 14),
                        const SizedBox(width: 8),
                        Expanded(child: Text(dedash(s.title), style: text.body.copyWith(fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis)),
                      ],
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}
