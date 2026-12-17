import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/lisa_markdown.dart';
import '../../ui/pill.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import 'browser_data.dart';

/// "Oct 18, 3:04 PM".
String browserWhen(DateTime? d) => d == null ? '' : dateTime(d.toUtc().toIso8601String());

/// One task: where it stands, what Lisa is waiting for (with the answer to
/// give her), what she found, and every step she took.
class TaskPanel extends ConsumerStatefulWidget {
  const TaskPanel({super.key, required this.task});

  final BrowserTask task;

  @override
  ConsumerState<TaskPanel> createState() => _TaskPanelState();
}

class _TaskPanelState extends ConsumerState<TaskPanel> {
  final _note = TextEditingController();
  var _busy = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  /// One control at a time; a second tap while one is on its way does nothing.
  Future<void> _control(BrowserControl action, {String? note}) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final r = await ref.read(browserApiProvider).control(widget.task.id, action, note: note);
      if (!mounted) return;
      if (!r.ok && r.message != null) {
        AppToast.show(context, r.message!);
      } else {
        _note.clear();
        if (action == BrowserControl.stop) AppToast.show(context, 'Lisa stopped this task.', tone: ToastTone.success);
      }
    } on ApiError catch (e) {
      if (mounted) AppToast.show(context, e.message, tone: ToastTone.error);
    } catch (_) {
      if (mounted) AppToast.show(context, 'That did not go through. Try again.', tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final t = widget.task;
    final live = t.status.isLive;
    final ask = t.status == BrowserTaskStatus.waiting ? t.ask : null;

    return DecoratedBox(
      decoration: BoxDecoration(
        color: scheme.surfaceContainerLowest,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: status.border),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 8, 14),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Pill(label: t.status.label, tone: browserStatusTone(t.status), icon: browserStatusIcon(t.status)),
                        const SizedBox(height: 8),
                        SelectableText(t.goal, style: text.body.copyWith(height: 1.4)),
                        if (t.created != null) ...[
                          const SizedBox(height: 4),
                          Text('Started ${browserWhen(t.created)}', style: text.meta),
                        ],
                      ],
                    ),
                  ),
                  if (live)
                    TextButton.icon(
                      onPressed: _busy ? null : () => _control(BrowserControl.stop),
                      icon: const Icon(Icons.stop_rounded, size: 18),
                      label: const Text('Stop'),
                    ),
                ],
              ),
            ),
            if (ask != null) _AskBlock(ask: ask, note: _note, busy: _busy, onControl: _control),
            if (t.result.isNotEmpty)
              _Band(child: LisaMarkdown(t.result)),
            if (t.status == BrowserTaskStatus.failed && t.error.isNotEmpty)
              _Band(child: Text(t.error, style: text.body.copyWith(color: status.blocked))),
            _Band(child: _Steps(steps: t.steps, live: live)),
          ],
        ),
      ),
    );
  }
}

class _Band extends StatelessWidget {
  const _Band({required this.child, this.color});

  final Widget child;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: color, border: Border(top: BorderSide(color: status.border))),
      child: child,
    );
  }
}

/// Lisa stops for a click that submits, pays, files, sends or agrees: approving
/// it from a phone asks once more, with her words, before she clicks.
Future<bool> _confirmApproval(BuildContext context, String message) async {
  final yes = await showAdaptiveConfirm(
    context,
    title: 'Let Lisa do this?',
    body: '$message\n\nShe clicks it on the site straight away. It may submit, pay, file or send something, and it cannot be undone from here.',
    confirmLabel: 'Approve',
    fallback: () => showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Let Lisa do this?'),
        content: Text('$message\n\nShe clicks it on the site straight away. It may submit, pay, file or send something, and it cannot be undone from here.'),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.of(dialog).pop(true), child: const Text('Approve')),
        ],
      ),
    ),
  );
  return yes == true;
}

/// Approve and Don't at the decision height, side by side unless the text is large.
class _ApprovalButtons extends StatelessWidget {
  const _ApprovalButtons({required this.busy, required this.onApprove, required this.onDeny});

  final bool busy;
  final VoidCallback onApprove;
  final VoidCallback onDeny;

  @override
  Widget build(BuildContext context) {
    final approve = SizedBox(
      height: kDecisionButtonHeight,
      child: FilledButton.icon(onPressed: busy ? null : onApprove, icon: const Icon(Icons.check_rounded, size: 18), label: const Text('Approve')),
    );
    final deny = SizedBox(
      height: kDecisionButtonHeight,
      child: OutlinedButton.icon(onPressed: busy ? null : onDeny, icon: const Icon(Icons.close_rounded, size: 18), label: const Text("Don't")),
    );
    if (MediaQuery.textScalerOf(context).scale(15) > 15 * 1.3) {
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [approve, const SizedBox(height: 8), deny]);
    }
    return Row(children: [Expanded(child: approve), const SizedBox(width: 12), Expanded(child: deny)]);
  }
}

/// What Lisa stopped for, and the way to answer it from the phone.
class _AskBlock extends StatelessWidget {
  const _AskBlock({required this.ask, required this.note, required this.busy, required this.onControl});

  final BrowserAsk ask;
  final TextEditingController note;
  final bool busy;
  final Future<void> Function(BrowserControl action, {String? note}) onControl;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final message = ask.message.isEmpty ? 'Lisa is waiting for you.' : ask.message;

    final Widget answer = switch (ask.kind) {
      BrowserAskKind.approval => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(
            controller: note,
            enabled: !busy,
            textInputAction: TextInputAction.done,
            decoration: const InputDecoration(hintText: 'Why not, or what instead (optional)'),
          ),
          const SizedBox(height: Space.x3),
          _ApprovalButtons(
            busy: busy,
            onApprove: () async {
              if (await _confirmApproval(context, message)) await onControl(BrowserControl.approve);
            },
            onDeny: () => onControl(BrowserControl.deny, note: note.text),
          ),
        ],
      ),
      BrowserAskKind.ack when ask.ack.isNotEmpty => Align(
        alignment: Alignment.centerLeft,
        child: SizedBox(
          height: kMinTouchTarget,
          child: FilledButton.icon(
            key: const Key('task-ack'),
            onPressed: busy ? null : () => GoRouter.of(context).push(AppRoutes.ack(ask.ack)),
            icon: const Icon(Icons.fact_check_outlined, size: 18),
            label: const Text('Check and give your OK'),
          ),
        ),
      ),
      BrowserAskKind.question => _AnswerField(note: note, busy: busy, onSend: (v) => onControl(BrowserControl.answer, note: v)),
      _ => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'This needs you. Take over in the live view above (here or on a computer), do it, hand back, then tell Lisa to carry on.',
            style: text.meta,
          ),
          const SizedBox(height: Space.x3),
          Align(
            alignment: Alignment.centerLeft,
            child: SizedBox(
              height: kMinTouchTarget,
              child: FilledButton.tonalIcon(
                onPressed: busy ? null : () => onControl(BrowserControl.resume),
                icon: const Icon(Icons.play_arrow_rounded, size: 18),
                label: const Text('Done, carry on'),
              ),
            ),
          ),
        ],
      ),
    };

    return _Band(
      color: status.judgmentSoft,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(liveRegion: true, child: Text(message, style: text.body.copyWith(height: 1.4))),
          const SizedBox(height: Space.stack),
          answer,
        ],
      ),
    );
  }
}

class _AnswerField extends StatefulWidget {
  const _AnswerField({required this.note, required this.busy, required this.onSend});

  final TextEditingController note;
  final bool busy;
  final void Function(String value) onSend;

  @override
  State<_AnswerField> createState() => _AnswerFieldState();
}

class _AnswerFieldState extends State<_AnswerField> {
  @override
  void initState() {
    super.initState();
    widget.note.addListener(_changed);
  }

  @override
  void dispose() {
    widget.note.removeListener(_changed);
    super.dispose();
  }

  void _changed() => setState(() {});

  void _send() {
    final v = widget.note.text.trim();
    if (v.isEmpty || widget.busy) return;
    widget.onSend(v);
  }

  @override
  Widget build(BuildContext context) {
    final ready = widget.note.text.trim().isNotEmpty && !widget.busy;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: widget.note,
          enabled: !widget.busy,
          minLines: 1,
          maxLines: 4,
          textInputAction: TextInputAction.send,
          onSubmitted: (_) => _send(),
          decoration: const InputDecoration(hintText: 'Your answer', labelText: 'Answer Lisa'),
        ),
        const SizedBox(height: Space.x3),
        Align(
          alignment: Alignment.centerLeft,
          child: SizedBox(
            height: kMinTouchTarget,
            child: FilledButton(onPressed: ready ? _send : null, child: const Text('Reply')),
          ),
        ),
      ],
    );
  }
}

/// Everything Lisa did, oldest first, with the time of each.
class _Steps extends StatelessWidget {
  const _Steps({required this.steps, required this.live});

  final List<BrowserStep> steps;
  final bool live;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    if (steps.isEmpty) {
      return Text(live ? 'Lisa is opening the browser.' : 'No steps were recorded.', style: text.meta);
    }
    Color colour(BrowserStepKind k) => switch (k) {
      BrowserStepKind.note || BrowserStepKind.result => scheme.onSurface,
      BrowserStepKind.error => status.blocked,
      BrowserStepKind.ask || BrowserStepKind.lawyer => status.judgment,
      _ => status.mutedFg,
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(header: true, child: Text('WHAT LISA DID', style: text.section)),
        const SizedBox(height: 8),
        for (final s in steps)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text.rich(
              TextSpan(
                children: [
                  if (s.at != null) TextSpan(text: '${clockTime(s.at!)}  ', style: text.mono.copyWith(fontSize: 11.5, color: status.mutedFg)),
                  TextSpan(text: s.text, style: text.meta.copyWith(fontSize: 13.5, color: colour(s.kind), height: 1.4)),
                ],
              ),
            ),
          ),
      ],
    );
  }
}
