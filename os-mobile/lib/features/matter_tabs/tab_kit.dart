import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/spacing.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../ui/motion.dart' show withRefreshHaptic;

// ---------------------------------------------------------------------------
// Small pieces the matter tabs share: the scrolling body with pull to refresh,
// the plain failure toast, and the confirmation sheet every irreversible step
// asks through.
// ---------------------------------------------------------------------------

/// What a failed write says: the server's words when it sent some.
String failureText(Object e, [String fallback = 'That did not work. Try again.']) => e is ApiError ? e.message : fallback;

/// Shows [e] as an error toast.
void showFailure(BuildContext context, Object e, [String fallback = 'That did not work. Try again.']) {
  if (context.mounted) AppToast.show(context, failureText(e, fallback), tone: ToastTone.error);
}

/// Who may approve, revise and cancel Lisa's plans (`POST /plans/:id`).
bool canRunPlans(Role role) => role == Role.partner || role == Role.associate || role == Role.admin || role == Role.unknown;

/// Partners and admins, and the matter's responsible partner, may close,
/// archive and export it (the server checks the same).
bool canManageMatter(OsUser? me, Matter matter) =>
    me != null && (me.role == Role.partner || me.role == Role.admin || (me.id.isNotEmpty && matter.responsiblePartner == me.id));

/// A tab body: a list that pulls to refresh every live list on the screen.
class TabList extends ConsumerWidget {
  const TabList({super.key, required this.children, this.bottomGap = 32, this.waitFor});

  final List<Widget> children;

  /// Extra room at the foot (a pinned bar sits over it).
  final double bottomGap;

  /// The list the refresh waits for, so the spinner stays until it has arrived.
  final LiveQuery? waitFor;

  @override
  Widget build(BuildContext context, WidgetRef ref) => TabSlivers(
    waitFor: waitFor,
    bottomGap: bottomGap,
    slivers: [SliverList.list(children: children)],
  );
}

/// [TabList] for long lists: the caller gives slivers, so rows are built only
/// as they scroll into view.
class TabSlivers extends ConsumerWidget {
  const TabSlivers({super.key, required this.slivers, this.bottomGap = 32, this.waitFor});

  final List<Widget> slivers;
  final double bottomGap;
  final LiveQuery? waitFor;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bottom = MediaQuery.paddingOf(context).bottom;
    return RefreshIndicator.adaptive(
      onRefresh: withRefreshHaptic(() async {
        ref.read(liveRefreshProvider.notifier).refreshAll();
        final q = waitFor;
        try {
          await Future.wait([if (q != null) ref.read(liveListProvider(q).future), Future<void>.delayed(const Duration(milliseconds: 600))])
              .timeout(const Duration(seconds: 6));
        } catch (_) {
          // Offline or slow: whatever arrives later still shows.
        }
      }),
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        slivers: [
          // A little air under the pinned tab bar.
          const SliverPadding(padding: EdgeInsets.only(top: Space.x1)),
          for (final s in slivers) SliverPadding(padding: Insets.page, sliver: s),
          SliverPadding(padding: EdgeInsets.only(bottom: bottom + bottomGap)),
        ],
      ),
    );
  }
}

/// A bordered card on the page, the size of its content.
class TabPanel extends StatelessWidget {
  const TabPanel({super.key, required this.child, this.padding = Insets.card, this.tone});

  final Widget child;
  final EdgeInsetsGeometry padding;

  /// Tints the card (judgment for a review that waits on the lawyer).
  final Tone? tone;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final colors = tone == null ? null : ToneColors.of(context, tone!);
    // A Material, so ink and list tiles inside it paint on the card.
    return Material(
      color: colors?.background ?? Theme.of(context).colorScheme.surfaceContainerLowest,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: colors == null ? status.border : colors.foreground.withValues(alpha: 0.3)),
      ),
      child: Padding(padding: padding, child: child),
    );
  }
}

/// A small heading in capitals inside a card ("LISA'S ASSUMPTIONS").
class CapsLabel extends StatelessWidget {
  const CapsLabel(this.label, {super.key, this.color, this.icon});

  final String label;
  final Color? color;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final style = text.section.copyWith(color: color);
    return Row(
      children: [
        if (icon != null) ...[Icon(icon, size: 14, color: color ?? style.color), const SizedBox(width: Space.x2)],
        Flexible(child: Text(label.toUpperCase(), style: style)),
      ],
    );
  }
}

/// A thin progress bar, 0 to 100.
class ThinProgress extends StatelessWidget {
  const ThinProgress({super.key, required this.value, this.tone = Tone.run});

  final double value;
  final Tone tone;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(3),
      child: LinearProgressIndicator(
        value: (value.clamp(0, 100)) / 100,
        minHeight: 4,
        backgroundColor: status.muted,
        color: ToneColors.of(context, tone).foreground,
      ),
    );
  }
}

/// A button that fits a row: at least 44pt tall.
ButtonStyle compactButton() => OutlinedButton.styleFrom(
  minimumSize: const Size(kMinTouchTarget, kMinTouchTarget),
  padding: const EdgeInsets.symmetric(horizontal: 14),
  tapTargetSize: MaterialTapTargetSize.padded,
);

/// Asks before an irreversible step, in a sheet. True only on [confirmLabel].
/// With [field], the sheet carries a text box; its text comes back through
/// [onText] and [canConfirm] decides whether the button is live.
///
/// A plain question (no [note], no field) is a native alert on iOS.
Future<bool> confirmSheet(
  BuildContext context, {
  required String title,
  required String body,
  required String confirmLabel,
  String? note,
  bool destructive = false,
  String? fieldLabel,
  String? fieldHint,
  bool fieldAutocorrect = true,
  bool Function(String text)? canConfirm,
  void Function(String text)? onText,
}) async {
  Future<bool?> sheet() => AppSheet.show<bool>(
    context,
    title: title,
    useRootNavigator: true,
    child: _ConfirmBody(
      body: body,
      note: note,
      confirmLabel: confirmLabel,
      destructive: destructive,
      fieldLabel: fieldLabel,
      fieldHint: fieldHint,
      fieldAutocorrect: fieldAutocorrect,
      canConfirm: canConfirm,
      onText: onText,
    ),
  );
  if (note == null && fieldLabel == null) {
    return showAdaptiveConfirm(context, title: title, body: body, confirmLabel: confirmLabel, destructive: destructive, fallback: sheet);
  }
  return await sheet() ?? false;
}

class _ConfirmBody extends StatefulWidget {
  const _ConfirmBody({
    required this.body,
    required this.confirmLabel,
    required this.destructive,
    this.note,
    this.fieldLabel,
    this.fieldHint,
    this.fieldAutocorrect = true,
    this.canConfirm,
    this.onText,
  });

  final String body;
  final String? note;
  final String confirmLabel;
  final bool destructive;
  final String? fieldLabel;
  final String? fieldHint;

  /// On for free text (what Lisa should change), off for a name to type exactly.
  final bool fieldAutocorrect;
  final bool Function(String text)? canConfirm;
  final void Function(String text)? onText;

  @override
  State<_ConfirmBody> createState() => _ConfirmBodyState();
}

class _ConfirmBodyState extends State<_ConfirmBody> {
  final _field = TextEditingController();

  @override
  void dispose() {
    _field.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final ok = widget.canConfirm?.call(_field.text) ?? true;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(widget.body, style: text.body.copyWith(height: 1.45)),
        if (widget.note != null) ...[const SizedBox(height: 8), Text(widget.note!, style: text.meta.copyWith(fontSize: 13.5, height: 1.4))],
        if (widget.fieldLabel != null) ...[
          const SizedBox(height: 16),
          Text(widget.fieldLabel!, style: text.body.weight(500)),
          const SizedBox(height: 6),
          TextField(
            controller: _field,
            autocorrect: widget.fieldAutocorrect,
            enableSuggestions: widget.fieldAutocorrect,
            textCapitalization: widget.fieldAutocorrect ? TextCapitalization.sentences : TextCapitalization.none,
            minLines: 1,
            maxLines: 3,
            decoration: InputDecoration(hintText: widget.fieldHint),
            onChanged: (v) {
              widget.onText?.call(v);
              setState(() {});
            },
          ),
        ],
        const SizedBox(height: 20),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            style: widget.destructive ? FilledButton.styleFrom(backgroundColor: status.blocked, foregroundColor: onSolid(context)) : null,
            onPressed: ok ? () => Navigator.of(context).pop(true) : null,
            child: Text(widget.confirmLabel),
          ),
        ),
        const SizedBox(height: 8),
        SizedBox(
          height: kDecisionButtonHeight,
          child: TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('Cancel')),
        ),
      ],
    );
  }
}

/// Runs [action] once at a time for a screen: a second tap while the first is
/// in flight does nothing. Shows the server's words if it fails.
class SingleFlight {
  bool _busy = false;

  bool get busy => _busy;

  Future<bool> run(BuildContext context, Future<void> Function() action, {VoidCallback? onChange}) async {
    if (_busy) return false;
    _busy = true;
    onChange?.call();
    try {
      await action();
      return true;
    } catch (e) {
      if (context.mounted) showFailure(context, e);
      return false;
    } finally {
      _busy = false;
      onChange?.call();
    }
  }
}

/// Fires [action] without waiting, for a button that has its own feedback.
void fire(Future<void> Function() action) => unawaited(action());
