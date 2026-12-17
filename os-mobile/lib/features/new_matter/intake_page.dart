import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/files/pickers.dart';
import '../../core/terms.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/section_title.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import 'draft.dart';
import 'form_bits.dart';
import 'intake_controller.dart';
import 'intake_fields.dart';
import 'live_recorder.dart';
import 'new_matter_controller.dart';
import 'recording_controls.dart';
import 'steps_documents.dart' show pickDocuments;

/// Opens intake over the form. The recording and Lisa's reading carry on
/// whether intake or the form is showing.
Future<void> openIntake(BuildContext context) =>
    Navigator.of(context, rootNavigator: true).push(MaterialPageRoute<void>(builder: (_) => const IntakePage(), fullscreenDialog: true));

/// Starts recording the call (the microphone is asked for the first time).
Future<bool> recordCall(WidgetRef ref) => ref.read(intakeProvider.notifier).startRecording();

/// A recording from Files (a voicemail, a call recorded elsewhere), transcribed whole.
Future<void> addRecordingFile(BuildContext context, WidgetRef ref) async {
  final intake = ref.read(intakeProvider.notifier);
  try {
    final picked = await ref.read(pickersProvider).files();
    // Transcribing a long recording takes minutes; intake shows it under way.
    for (final f in picked) {
      unawaited(intake.addRecording(f));
    }
  } on PickerFailure catch (e) {
    if (context.mounted) AppToast.show(context, e.message, tone: ToastTone.error);
  }
}

/// Documents for Lisa to read (and to join the matter record).
Future<void> addIntakeDocuments(BuildContext context, WidgetRef ref) async {
  final picked = await pickDocuments(context, ref);
  // Lisa reads them while intake shows each one under way.
  if (picked.isNotEmpty) unawaited(ref.read(intakeProvider.notifier).addDocuments(picked));
}

/// Intake: record the client call, or add recordings and documents; Lisa fills
/// in the form as she reads them and lists what is still open. The lawyer
/// confirms everything on the form.
class IntakePage extends ConsumerStatefulWidget {
  const IntakePage({super.key});

  @override
  ConsumerState<IntakePage> createState() => _IntakePageState();
}

class _IntakePageState extends ConsumerState<IntakePage> {
  final _note = TextEditingController();
  final _focus = FocusNode();

  @override
  void dispose() {
    _note.dispose();
    _focus.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final t = _note.text;
    if (t.trim().isEmpty) return;
    _note.clear();
    await ref.read(intakeProvider.notifier).send(t);
  }

  void _jump(NewMatterStep step) {
    ref.read(newMatterProvider.notifier).show(step);
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(intakeProvider);
    final form = ref.watch(newMatterProvider);
    final dv = ref.watch(newMatterDirectoryProvider);
    final intake = ref.read(intakeProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final marks = liveMarks(form, dv.dir).values.toList()..sort((a, b) => a.step.index.compareTo(b.step.index));
    final result = s.result;
    final conflicts = conflictHits(result, dv.dir, form.draft.clientMode == ClientMode.existing ? form.draft.clientId : '');
    final ios = Theme.of(context).platform == TargetPlatform.iOS;

    return Scaffold(
      appBar: AppBar(
        centerTitle: ios,
        title: Text('Intake', style: text.title.copyWith(fontSize: 18)),
        leading: IconButton(tooltip: 'Back to the form', icon: const Icon(Icons.close_rounded), onPressed: () => Navigator.of(context).pop()),
      ),
      body: SafeArea(
        bottom: false,
        child: ListView(
          key: const Key('intake-list'),
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            Row(
              children: [
                LisaMark(size: 22, working: s.running),
                const SizedBox(width: 10),
                Expanded(child: Text(s.running ? 'Lisa is reading' : 'Lisa fills in the form. You confirm it.', style: text.meta.copyWith(fontSize: 14))),
              ],
            ),
            const SizedBox(height: 16),
            if (s.notice != null) _Notice(message: s.notice!, onDismiss: intake.dismissNotice),
            if (s.recorder.active)
              _LiveCard(state: s)
            else ...[
              Row(
                children: [
                  Expanded(
                    child: _CaptureButton(key: const Key('intake-record'), icon: Icons.mic_none_rounded, label: 'Record a call', onTap: () => recordCall(ref)),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _CaptureButton(
                      key: const Key('intake-recording'),
                      icon: Icons.graphic_eq_rounded,
                      label: 'Add a recording',
                      onTap: () => addRecordingFile(context, ref),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _CaptureButton(
                      key: const Key('intake-documents'),
                      icon: Icons.attach_file_rounded,
                      label: 'Add documents',
                      onTap: () => addIntakeDocuments(context, ref),
                    ),
                  ),
                ],
              ),
              if (s.recorder.message != null) ...[
                const SizedBox(height: Space.x3),
                FormNote(icon: Icons.mic_off_outlined, tone: status.blocked, text: s.recorder.message!),
              ],
            ],
            if (s.untouched) ...[
              const SizedBox(height: Space.stack),
              Text(
                'Recordings, voicemails, emails, engagement letters, complaints or notes. Audio is transcribed and not kept. Tell everyone on a call that it is being recorded.',
                style: text.meta,
              ),
            ],
            if (s.items.isNotEmpty) ...[
              const SizedBox(height: 16),
              DecoratedBox(
                decoration: BoxDecoration(
                  border: Border.all(color: status.border),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  children: [for (final i in s.items) _ItemRow(item: i, inRecord: i.docKey == null || form.draft.files.any((f) => f.key == i.docKey))],
                ),
              ),
            ],
            if (result != null) ...[
              if (result.summary.isNotEmpty) ...[const SizedBox(height: 20), Text(result.summary, style: text.body.copyWith(fontSize: 14.5))],
              for (final (party, client) in conflicts)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: FormNote(
                    icon: Icons.warning_amber_rounded,
                    tone: status.judgment,
                    text: 'Run a conflict check. ${party.name}${party.role.isEmpty ? '' : ' (${party.role})'} matches ${client.name}, an existing client.',
                  ),
                ),
            ],
            if (marks.isNotEmpty) ...[
              const SizedBox(height: 22),
              const SectionTitle('Filled in the form'),
              for (final m in marks) _FilledRow(mark: m, onTap: () => _jump(m.step)),
            ],
            if (form.suggestions.isNotEmpty) ...[
              const SizedBox(height: 22),
              const SectionTitle('You entered something different'),
              for (final sug in form.suggestions)
                Container(
                  margin: const EdgeInsets.only(bottom: 6),
                  padding: const EdgeInsets.only(left: 12),
                  decoration: BoxDecoration(
                    border: Border.all(color: status.border),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text.rich(
                          TextSpan(
                            children: [
                              TextSpan(text: '${sug.field.shortLabel}: ', style: text.meta),
                              const TextSpan(text: 'Lisa heard '),
                              TextSpan(text: sug.shown, style: text.body.copyWith(fontSize: 14).weight(500)),
                            ],
                          ),
                          style: text.body.copyWith(fontSize: 14),
                        ),
                      ),
                      TextButton(
                        onPressed: () => ref.read(newMatterProvider.notifier).useSuggestion(sug),
                        child: Text('Use', semanticsLabel: 'Use ${sug.shown}'),
                      ),
                    ],
                  ),
                ),
            ],
            if (result != null && result.dates.isNotEmpty) ...[
              const SizedBox(height: 22),
              const SectionTitle('Dates'),
              for (final x in result.dates)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(top: 7, right: 8),
                        child: Container(
                          width: 6,
                          height: 6,
                          decoration: BoxDecoration(shape: BoxShape.circle, color: x.deadline ? status.judgment : status.mutedFg),
                        ),
                      ),
                      Expanded(child: Text(x.what, style: text.body.copyWith(fontSize: 14))),
                      const SizedBox(width: 8),
                      Text(x.date, style: text.meta.copyWith(color: x.deadline ? status.judgment : null).weight(x.deadline ? 500 : 400)),
                    ],
                  ),
                ),
            ],
            if (result != null && result.questions.isNotEmpty) ...[
              const SizedBox(height: 22),
              const SectionTitle('Still to ask'),
              for (final q in result.questions)
                InkWell(
                  borderRadius: BorderRadius.circular(8),
                  onTap: () {
                    intake.answer(q.question);
                    _focus.requestFocus();
                  },
                  child: Container(
                    constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                    padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
                    decoration: BoxDecoration(color: s.answering == q.question ? status.muted : null, borderRadius: BorderRadius.circular(8)),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(q.question, style: text.body.copyWith(fontSize: 14)),
                        if (q.why.isNotEmpty) Text(q.why, style: text.meta.copyWith(fontSize: 12.5)),
                      ],
                    ),
                  ),
                ),
            ],
            if (s.messages.isNotEmpty) ...[const SizedBox(height: 22), for (final m in s.messages) _MessageBubble(message: m)],
          ],
        ),
      ),
      bottomNavigationBar: _Composer(
        controller: _note,
        focus: _focus,
        answering: s.answering,
        running: s.running,
        onCancelAnswer: () => intake.answer(null),
        onSend: _send,
      ),
    );
  }
}

class _CaptureButton extends StatelessWidget {
  const _CaptureButton({super.key, required this.icon, required this.label, required this.onTap});

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 84),
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 10),
          decoration: BoxDecoration(
            border: Border.all(color: status.border),
            borderRadius: BorderRadius.circular(12),
            color: scheme.surfaceContainerLowest,
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 22, color: scheme.primary),
              const SizedBox(height: 6),
              Text(
                label,
                textAlign: TextAlign.center,
                style: text.meta.copyWith(fontSize: 13, color: scheme.onSurface).weight(500),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The recording under way: controls and the transcript as it grows.
class _LiveCard extends StatelessWidget {
  const _LiveCard({required this.state});

  final IntakeState state;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final live = state.live;
    final words = live?.text ?? '';
    return Container(
      key: const Key('intake-live'),
      padding: const EdgeInsets.fromLTRB(12, 4, 8, 12),
      decoration: BoxDecoration(
        border: Border.all(color: status.border),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const RecordingControls(),
          if (state.recorder.message != null) Text(state.recorder.message!, style: text.meta.copyWith(color: status.judgment)),
          const SizedBox(height: 6),
          Semantics(
            liveRegion: true,
            child: Text(
              words.isEmpty
                  ? (state.recorder.phase == RecorderPhase.paused ? 'Paused.' : 'Listening. Text appears every few seconds.')
                  : '…${words.length > 320 ? words.substring(words.length - 320) : words}',
              key: const Key('intake-live-transcript'),
              style: words.isEmpty ? text.meta.copyWith(fontStyle: FontStyle.italic) : text.body.copyWith(fontSize: 14, color: status.mutedFg),
            ),
          ),
        ],
      ),
    );
  }
}

class _ItemRow extends ConsumerWidget {
  const _ItemRow({required this.item, required this.inRecord});

  final IntakeItem item;
  final bool inRecord;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final i = item;
    final failed = i.status == IntakeStatus.failed;
    final words = i.text.trim().isEmpty ? 0 : i.text.trim().split(RegExp(r'\s+')).length;
    final line = switch (i.status) {
      IntakeStatus.live => 'Recording',
      IntakeStatus.transcribing => i.kind == IntakeKind.audio ? 'Transcribing. Long recordings take a few minutes.' : 'Finishing the transcript',
      IntakeStatus.reading => 'Reading',
      IntakeStatus.failed => i.error ?? 'Could not be read',
      IntakeStatus.ready when i.kind == IntakeKind.document => inRecord ? 'Read. Added to the ${terms.matter} documents' : 'Read. Not in the ${terms.matter} documents',
      IntakeStatus.ready => [
        if (i.seconds != null && i.seconds! > 0) recordingClock(i.seconds!.round()),
        if (words > 0) '$words words' else if (i.missed.isEmpty) 'No speech found',
      ].join(' \u00b7 '),
    };
    final missed = i.missed.length;
    return Container(
      padding: const EdgeInsets.only(left: 12),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: status.border)),
      ),
      constraints: const BoxConstraints(minHeight: 56),
      child: Row(
        children: [
          Icon(i.kind == IntakeKind.document ? Icons.description_outlined : Icons.graphic_eq_rounded, size: 18, color: status.mutedFg),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(i.name, style: text.body.copyWith(fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis),
                  Text(line, style: text.meta.copyWith(fontSize: 12.5, color: failed ? status.blocked : null)),
                  if (missed > 0)
                    Text(
                      '$missed part${missed == 1 ? ' was' : 's were'} not transcribed${i.error == null ? '' : ': ${i.error}'}',
                      style: text.meta.copyWith(fontSize: 12.5, color: status.blocked),
                    ),
                ],
              ),
            ),
          ),
          if (missed > 0) TextButton(onPressed: () => ref.read(intakeProvider.notifier).retryMissed(i.id), child: const Text('Try again')),
          if (i.status == IntakeStatus.ready && missed == 0)
            Icon(Icons.check_rounded, size: 16, color: status.ok)
          else if (failed)
            Icon(Icons.warning_amber_rounded, size: 16, color: status.blocked)
          else if (i.status != IntakeStatus.live && missed == 0)
            const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
          if (i.status != IntakeStatus.live)
            IconButton(
              tooltip: 'Remove ${i.name}',
              onPressed: () => ref.read(intakeProvider.notifier).remove(i.id),
              icon: Icon(Icons.close_rounded, size: 18, color: status.mutedFg),
            )
          else
            const SizedBox(width: 12),
        ],
      ),
    );
  }
}

class _FilledRow extends StatelessWidget {
  const _FilledRow({required this.mark, required this.onTap});

  final AppliedField mark;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        constraints: const BoxConstraints(minHeight: kMinTouchTarget),
        padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: status.border)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                SizedBox(width: 118, child: Text(mark.field.shortLabel, style: text.meta.copyWith(fontSize: 12.5), maxLines: 2)),
                Expanded(
                  child: Text(mark.shown, style: text.body.copyWith(fontSize: 14), maxLines: 2, overflow: TextOverflow.ellipsis),
                ),
                if (mark.confidence == Confidence.low) Text('check', style: text.meta.copyWith(color: status.judgment, fontSize: 12.5)),
                Icon(Icons.chevron_right_rounded, size: 18, color: status.mutedFg),
              ],
            ),
            if (mark.quote.trim().isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(left: 118, top: 2),
                child: Text('“${mark.quote.trim()}”', style: text.meta.copyWith(fontSize: 12.5), maxLines: 3, overflow: TextOverflow.ellipsis),
              ),
          ],
        ),
      ),
    );
  }
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({required this.message});

  final IntakeMessage message;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    if (message.fromLawyer) {
      return Align(
        alignment: Alignment.centerRight,
        child: Container(
          margin: const EdgeInsets.only(bottom: 8, left: 48),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(color: status.muted, borderRadius: BorderRadius.circular(14)),
          child: Text(message.text, style: text.body.copyWith(fontSize: 14)),
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(bottom: 8, right: 32),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(padding: EdgeInsets.only(top: 2), child: LisaMark(size: 16)),
          const SizedBox(width: 8),
          Expanded(child: Text(message.text, style: text.body.copyWith(fontSize: 14))),
        ],
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.message, required this.onDismiss});

  final String message;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Semantics(
        liveRegion: true,
        child: Container(
          padding: const EdgeInsets.only(left: 12),
          decoration: BoxDecoration(color: status.blockedSoft, borderRadius: BorderRadius.circular(10)),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Icon(Icons.error_outline, size: 17, color: status.blocked),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 11),
                  child: Text(message, style: text.meta.copyWith(color: status.blocked, fontSize: 13.5)),
                ),
              ),
              IconButton(
                tooltip: 'Dismiss',
                onPressed: onDismiss,
                icon: Icon(Icons.close_rounded, size: 18, color: status.blocked),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Composer extends StatelessWidget {
  const _Composer({
    required this.controller,
    required this.focus,
    required this.answering,
    required this.running,
    required this.onCancelAnswer,
    required this.onSend,
  });

  final TextEditingController controller;
  final FocusNode focus;
  final String? answering;
  final bool running;
  final VoidCallback onCancelAnswer;
  final VoidCallback onSend;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: scheme.surface,
        border: Border(top: BorderSide(color: status.border)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: EdgeInsets.fromLTRB(12, 8, 8, 8 + MediaQuery.viewInsetsOf(context).bottom),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (answering != null)
                Row(
                  children: [
                    Expanded(
                      child: Text('Answering: $answering', style: text.meta.copyWith(fontSize: 12.5), maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                    IconButton(tooltip: 'Stop answering', onPressed: onCancelAnswer, icon: const Icon(Icons.close_rounded, size: 16)),
                  ],
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('intake-note'),
                      controller: controller,
                      focusNode: focus,
                      minLines: 1,
                      maxLines: 5,
                      textCapitalization: TextCapitalization.sentences,
                      inputFormatters: [LengthLimitingTextInputFormatter(8000)],
                      style: text.body,
                      decoration: fieldDecoration(context, hint: answering != null ? 'Type the answer' : 'Add a note or ask Lisa'),
                    ),
                  ),
                  const SizedBox(width: 6),
                  SizedBox(
                    width: kMinTouchTarget,
                    height: kMinTouchTarget,
                    child: IconButton.filled(
                      key: const Key('intake-send'),
                      tooltip: 'Send',
                      onPressed: running ? null : onSend,
                      icon: running
                          ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                          : const Icon(Icons.arrow_upward_rounded, size: 20),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
