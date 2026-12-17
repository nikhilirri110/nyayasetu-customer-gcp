import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart' show UploadFile;
import '../../core/me.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart' show Role;
import '../../ui/connectivity_banner.dart';
import '../../ui/empty_state.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/toast.dart';
import 'draft.dart';
import 'intake_controller.dart';
import 'intake_page.dart';
import 'new_matter_controller.dart';
import 'recording_controls.dart';
import 'steps_documents.dart';
import 'steps_identity.dart';
import 'steps_people.dart';
import 'steps_policy_objective.dart';
import 'steps_review.dart';

/// Something has been entered or started that leaving would lose (the matter
/// is not open yet).
bool newMatterDirty(NewMatterState s, IntakeState intake) {
  if (s.matterId != null) return false;
  final d = s.draft;
  return !intake.untouched ||
      d.clientId.isNotEmpty ||
      d.clientName.trim().isNotEmpty ||
      d.name.trim().isNotEmpty ||
      d.number.trim().isNotEmpty ||
      d.jurisdictions.isNotEmpty ||
      d.team.isNotEmpty ||
      d.walled.isNotEmpty ||
      d.files.isNotEmpty ||
      d.objective.trim().isNotEmpty;
}

/// New matter (the web's `/matters/new`): start from a call recorded here, an
/// uploaded recording, documents, or a blank form. Lisa fills the form with
/// the words each value came from; the lawyer checks every page and opens the
/// matter, which lands on its Plan tab.
class NewMatterView extends ConsumerStatefulWidget {
  const NewMatterView({super.key, this.lead, this.files = const [], this.caseNumber, this.court, this.name});

  /// An email lead to start from (`?lead=<id>` from the Inbox).
  final String? lead;

  /// Files shared into the app to start from: Lisa reads them in intake.
  final List<UploadFile> files;

  /// "This is my case" from a cause-list entry (`?case_numbers=&court=&name=`).
  final String? caseNumber;
  final String? court;
  final String? name;

  @override
  ConsumerState<NewMatterView> createState() => _NewMatterViewState();
}

class _NewMatterViewState extends ConsumerState<NewMatterView> {
  final _scroll = ScrollController();
  var _byHand = false;

  @override
  void initState() {
    super.initState();
    final caseNumber = widget.caseNumber;
    if (caseNumber != null && caseNumber.trim().isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref.read(newMatterProvider.notifier).prefillCase(caseNumber: caseNumber, court: widget.court ?? '', name: widget.name ?? '');
      });
    }
    final lead = widget.lead;
    if (lead != null && lead.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref.read(intakeProvider.notifier).prefillFromLead(lead);
        openIntake(context);
      });
    } else if (widget.files.isNotEmpty) {
      // Same as "Add documents" on the start card.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref.read(intakeProvider.notifier).addDocuments(widget.files);
        openIntake(context);
      });
    }
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<bool> _confirmDiscard(bool recording) async {
    final ok = await showAdaptiveConfirm(
      context,
      title: 'Discard this new ${terms.matter}?',
      body: 'Nothing has been opened yet. What you entered${recording ? ' and the recording' : ''} will be lost.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      destructive: true,
      fallback: () => showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text('Discard this new ${terms.matter}?'),
          content: Text('Nothing has been opened yet. What you entered${recording ? ' and the recording' : ''} will be lost.'),
          actions: [
            TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('Keep editing')),
            TextButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('Discard')),
          ],
        ),
      ),
    );
    return ok;
  }

  void _leave() {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go(AppRoutes.matters);
    }
  }

  Future<void> _open() async {
    final c = ref.read(newMatterProvider.notifier);
    final name = c.draft.name.trim();
    final briefed = c.draft.objective.trim().isNotEmpty;
    final out = await c.open();
    if (!mounted) return;
    if (out.ok) {
      HapticFeedback.lightImpact();
      // The app's messenger carries the toast over to the matter's screen.
      if (out.objectiveError != null) {
        AppToast.show(context, '$name is open, but the objective was not sent. ${out.objectiveError}', tone: ToastTone.error);
      } else {
        AppToast.show(
          context,
          '$name is open. ${briefed ? 'Lisa is compiling the plan.' : 'Add the objective when you\u2019re ready.'}',
          tone: ToastTone.success,
        );
      }
      context.go(AppRoutes.matter(out.matterId!, tab: 'plan'));
    } else if (out.stage == 'invalid') {
      _toTop();
    }
  }

  /// Starts intake one way, then shows it. The start card goes away as soon as
  /// intake is in use, so this runs on the screen's own context.
  Future<void> _start(Future<Object?> Function() begin) async {
    await begin();
    if (mounted) await openIntake(context);
  }

  void _toTop() {
    if (_scroll.hasClients) _scroll.jumpTo(0);
  }

  @override
  Widget build(BuildContext context) {
    final me = ref.watch(meProvider);
    if (me != null && !const {Role.partner, Role.associate, Role.admin}.contains(me.role)) {
      return Scaffold(
        appBar: AppBar(title: Text('New ${terms.matter}')),
        body: EmptyState(
          icon: Icons.shield_outlined,
          title: 'Only lawyers and administrators open ${terms.matters}',
          body: 'Ask the responsible partner to open the ${terms.matter} and add you to the team.',
          action: OutlinedButton(onPressed: _leave, child: Text('Back to ${terms.matters}')),
        ),
      );
    }

    final s = ref.watch(newMatterProvider);
    final intake = ref.watch(intakeProvider);
    final c = ref.read(newMatterProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    ref.listen(newMatterProvider.select((x) => x.step), (_, _) => _toTop());

    final step = s.step;
    final total = NewMatterStep.values.length;
    final dirty = newMatterDirty(s, intake);

    return PopScope(
      canPop: !dirty || s.phase == OpenPhase.done,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        if (await _confirmDiscard(intake.recorder.active) && mounted) _leave();
      },
      child: Scaffold(
        appBar: AppBar(
          centerTitle: ios,
          title: Text('New ${terms.matter}', style: text.title.copyWith(fontSize: 18)),
          leading: IconButton(
            tooltip: 'Back',
            icon: Icon(ios ? Icons.arrow_back_ios_new_rounded : Icons.arrow_back_rounded, size: ios ? 20 : 24),
            onPressed: () => Navigator.of(context).maybePop(),
          ),
          actions: [
            IconButton(
              key: const Key('new-matter-intake'),
              tooltip: 'Intake: start from a call or documents',
              onPressed: s.busy ? null : () => openIntake(context),
              icon: const Icon(Icons.mic_none_rounded),
            ),
          ],
        ),
        body: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const ConnectivityBanner(),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(step.label, style: text.meta.copyWith(fontSize: 13, color: Theme.of(context).colorScheme.onSurface).weight(500)),
                      ),
                      Text('Step ${step.index + 1} of $total', style: text.meta.copyWith(fontSize: 12.5)),
                    ],
                  ),
                  const SizedBox(height: 6),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: LinearProgressIndicator(
                      value: step.isReview ? 1 : (step.index / (total - 1)) + 0.04,
                      minHeight: 4,
                      color: status.ok,
                      backgroundColor: status.muted,
                    ),
                  ),
                ],
              ),
            ),
            if (intake.recorder.active) RecordingBar(onOpen: () => openIntake(context)),
            Expanded(
              child: SingleChildScrollView(
                controller: _scroll,
                keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (step == NewMatterStep.identity)
                      if (intake.untouched && !_byHand && (widget.lead ?? '').isEmpty && widget.files.isEmpty)
                        _StartCard(
                          onRecord: () => _start(() => recordCall(ref)),
                          onRecording: () => _start(() => addRecordingFile(context, ref)),
                          onDocuments: () => _start(() => addIntakeDocuments(context, ref)),
                          onByHand: () => setState(() => _byHand = true),
                        )
                      else if (!intake.untouched)
                        _IntakeSummary(state: intake, filled: s.applied.length, onOpen: () => openIntake(context)),
                    switch (step) {
                      NewMatterStep.identity => const IdentityStep(),
                      NewMatterStep.people => const PeopleStep(),
                      NewMatterStep.sources => const DocumentsStep(),
                      NewMatterStep.execution => const ExecutionStep(),
                      NewMatterStep.objective => const ObjectiveStep(),
                      NewMatterStep.review => const ReviewStep(),
                    },
                    if (step.isReview && s.phase != OpenPhase.idle) ...[
                      const SizedBox(height: 18),
                      OpeningProgress(
                        onRetry: _open,
                        onContinue: s.matterId == null ? null : () => context.go(AppRoutes.matter(s.matterId!, tab: 'plan')),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
        bottomNavigationBar: _Footer(
          step: step,
          busy: s.busy,
          openBlocked: s.phase == OpenPhase.error && s.matterId != null,
          briefs: s.draft.objective.trim().isNotEmpty,
          onBack: step.index == 0 ? null : c.back,
          onNext: () {
            if (step.isReview) {
              _open();
            } else if (!c.next()) {
              _toTop();
            }
          },
        ),
      ),
    );
  }
}

class _Footer extends StatelessWidget {
  const _Footer({required this.step, required this.busy, required this.openBlocked, required this.briefs, required this.onBack, required this.onNext});

  final NewMatterStep step;
  final bool busy;
  final bool openBlocked;
  final bool briefs;
  final VoidCallback? onBack;
  final VoidCallback onNext;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final label = switch (step) {
      NewMatterStep.review => briefs ? 'Open ${terms.matter} and brief Lisa' : 'Open ${terms.matter}',
      NewMatterStep.objective => 'Review',
      _ => 'Continue',
    };
    return DecoratedBox(
      decoration: BoxDecoration(
        color: scheme.surface,
        border: Border(top: BorderSide(color: status.border)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
          child: Row(
            children: [
              OutlinedButton(
                key: const Key('new-matter-back'),
                onPressed: busy ? null : onBack,
                style: OutlinedButton.styleFrom(minimumSize: const Size(96, kDecisionButtonHeight)),
                child: const Text('Back'),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: FilledButton(
                  key: const Key('new-matter-next'),
                  onPressed: busy || (step.isReview && openBlocked) ? null : onNext,
                  style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(kDecisionButtonHeight)),
                  child: busy && step.isReview
                      ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onSurface.withValues(alpha: 0.5)))
                      : Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The four ways to start, until one is chosen.
class _StartCard extends StatelessWidget {
  const _StartCard({required this.onRecord, required this.onRecording, required this.onDocuments, required this.onByHand});

  final VoidCallback onRecord;
  final VoidCallback onRecording;
  final VoidCallback onDocuments;
  final VoidCallback onByHand;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    Widget tile(Key key, IconData icon, String label, String detail, VoidCallback onTap) => Semantics(
      button: true,
      label: '$label. $detail',
      excludeSemantics: true,
      child: InkWell(
        key: key,
        borderRadius: BorderRadius.circular(10),
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 56),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          child: Row(
            children: [
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(shape: BoxShape.circle, color: Theme.of(context).colorScheme.primary.withValues(alpha: 0.08)),
                child: Icon(icon, size: 18, color: Theme.of(context).colorScheme.primary),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(label, style: text.body.copyWith(fontSize: 14.5).weight(500)),
                    Text(detail, style: text.meta.copyWith(fontSize: 12.5)),
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: status.mutedFg),
            ],
          ),
        ),
      ),
    );

    return Container(
      key: const Key('new-matter-start'),
      margin: const EdgeInsets.only(bottom: 22),
      padding: const EdgeInsets.fromLTRB(6, 12, 6, 6),
      decoration: BoxDecoration(
        border: Border.all(color: status.border),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10),
            child: Text('How do you want to start?', style: text.body.weight(500)),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 2, 10, 6),
            child: Text('Lisa can fill the form from a call or documents. You confirm every field.', style: text.meta),
          ),
          tile(const Key('start-record'), Icons.mic_none_rounded, 'Record a call', 'Keeps recording with the screen locked', onRecord),
          tile(
            const Key('start-recording'),
            Icons.graphic_eq_rounded,
            'Add a recording',
            'A voicemail or a call recorded elsewhere, up to 500 MB',
            onRecording,
          ),
          tile(const Key('start-documents'), Icons.attach_file_rounded, 'Add documents', 'Engagement letter, complaint, email or notes', onDocuments),
          tile(const Key('start-blank'), Icons.edit_outlined, 'Fill in by hand', 'Start with a blank form', onByHand),
        ],
      ),
    );
  }
}

/// Once intake is in use: where Lisa is, and the way back to it.
class _IntakeSummary extends StatelessWidget {
  const _IntakeSummary({required this.state, required this.filled, required this.onOpen});

  final IntakeState state;
  final int filled;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final sources = state.items.length;
    final line = state.running
        ? 'Lisa is reading'
        : filled > 0
        ? 'Lisa filled $filled field${filled == 1 ? '' : 's'} from $sources source${sources == 1 ? '' : 's'}. Check each one.'
        : 'Lisa reads what you add and fills the form.';
    return Padding(
      padding: const EdgeInsets.only(bottom: 22),
      child: InkWell(
        key: const Key('new-matter-intake-summary'),
        borderRadius: BorderRadius.circular(12),
        onTap: onOpen,
        child: Container(
          constraints: const BoxConstraints(minHeight: kMinTouchTarget + 12),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            border: Border.all(color: status.border),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Row(
            children: [
              LisaMark(size: 22, working: state.running),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Intake', style: text.body.copyWith(fontSize: 14.5).weight(500)),
                    Text(line, style: text.meta.copyWith(fontSize: 12.5)),
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: status.mutedFg),
            ],
          ),
        ),
      ),
    );
  }
}
