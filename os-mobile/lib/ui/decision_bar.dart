import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../app/theme/theme.dart';
import '../app/theme/tokens.dart';

enum DecisionKind { primary, secondary, destructive }

/// One button in a [DecisionBar].
@immutable
class DecisionAction {
  const DecisionAction({
    required this.label,
    required this.kind,
    required this.onPressed,
    this.onError,
    this.enabled = true,
    this.confirm,
    this.onGone,
  });

  final String label;
  final DecisionKind kind;

  /// Runs when the button is pressed. The bar stays disabled until the future
  /// completes.
  final Future<void> Function() onPressed;

  /// Called with whatever [onPressed] threw, after the bar has re-enabled itself,
  /// so the screen can show the server's message. The error is also reported
  /// through `FlutterError.reportError`.
  final void Function(Object error)? onError;

  /// False greys this button out (the person may not take this decision, or it
  /// is not ready yet); the others stay usable.
  final bool enabled;

  /// Asked before [onPressed] runs (a sheet that takes a note, say). False
  /// backs out quietly: no request, no spinner, no haptic. While it is open no
  /// other action can start.
  final Future<bool> Function()? confirm;

  /// Called when [confirm] said go but the decision can no longer be taken:
  /// it was decided elsewhere while the question was open (this button went
  /// away, is off now, or the whole bar left the screen). Nothing is sent; the
  /// screen should say so and keep whatever the person typed.
  final VoidCallback? onGone;
}

/// The bar's own text grows with the text size up to this factor, so at the
/// largest sizes the buttons do not crowd out the item being decided.
const kDecisionBarMaxTextScale = 1.6;

/// The most of the screen's height the bar may take; beyond it the bar scrolls.
const kDecisionBarMaxHeightFraction = 0.4;

/// Approve, reject and the like, pinned to the bottom of a screen
/// (`Scaffold.bottomNavigationBar`). Full-width buttons at 48pt.
///
/// Single flight: while any action's future is running every button is disabled
/// and the pressed one shows a spinner, so a double tap or a tap on the other
/// button cannot send a second decision. A light haptic fires when the action
/// completes without error. If it throws, the bar re-enables, reports the error
/// and calls [DecisionAction.onError].
///
/// Two actions sit side by side; three, or two at large text sizes, stack.
/// The bar's text stops growing at [kDecisionBarMaxTextScale], and the bar
/// never takes more than [kDecisionBarMaxHeightFraction] of the screen (it
/// scrolls instead), so the item above it stays readable at any text size.
class DecisionBar extends StatefulWidget {
  const DecisionBar({super.key, required this.actions, this.message});

  final List<DecisionAction> actions;

  /// A line above the buttons: what deciding does, or why a button is greyed out.
  final Widget? message;

  @override
  State<DecisionBar> createState() => _DecisionBarState();
}

class _DecisionBarState extends State<DecisionBar> {
  int? _running;
  bool _confirming = false;

  Future<void> _run(int index) async {
    var action = widget.actions[index];
    if (_running != null || _confirming || !action.enabled) return;
    final confirm = action.confirm;
    if (confirm != null) {
      // Asking first (a note, a confirmation): nothing spins and no other
      // decision can start until the answer is in.
      _confirming = true;
      bool go;
      try {
        go = await confirm();
      } catch (error, stack) {
        // The question could not be asked: nothing is decided, the bar stays usable.
        FlutterError.reportError(
          FlutterErrorDetails(
            exception: error,
            stack: stack,
            library: 'decision bar',
          ),
        );
        go = false;
      } finally {
        _confirming = false;
      }
      if (!go) return;
      // While the question was open the item may have been decided elsewhere
      // (the screen reloaded and the button is off, or gone, or the bar itself
      // left the screen): run the button as it stands now, if it still may run.
      if (!mounted || index >= widget.actions.length) {
        action.onGone?.call();
        return;
      }
      final now = widget.actions[index];
      if (now.label != action.label || !now.enabled) {
        action.onGone?.call();
        return;
      }
      action = now;
    }
    setState(() => _running = index);
    try {
      await action.onPressed();
      HapticFeedback.lightImpact();
    } catch (error, stack) {
      FlutterError.reportError(
        FlutterErrorDetails(
          exception: error,
          stack: stack,
          library: 'decision bar',
          context: ErrorDescription('while running "${action.label}"'),
        ),
      );
      if (mounted) setState(() => _running = null);
      action.onError?.call(error);
      return;
    }
    if (mounted) setState(() => _running = null);
  }

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final buttons = [
      for (var i = 0; i < widget.actions.length; i++)
        _DecisionButton(
          action: widget.actions[i],
          running: _running == i,
          enabled: _running == null && widget.actions[i].enabled,
          onPressed: () => _run(i),
        ),
    ];
    final scaler = MediaQuery.textScalerOf(context)
        .clamp(maxScaleFactor: kDecisionBarMaxTextScale);
    final sideBySide = buttons.length == 2 && scaler.scale(15) <= 15 * 1.3;
    final maxHeight =
        MediaQuery.sizeOf(context).height * kDecisionBarMaxHeightFraction;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surface,
        border: Border(top: BorderSide(color: status.border)),
      ),
      child: SafeArea(
        top: false,
        child: MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: scaler),
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: maxHeight),
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: _withMessage(
                sideBySide
                    ? Row(
                        children: [
                          Expanded(child: buttons[0]),
                          const SizedBox(width: 12),
                          Expanded(child: buttons[1]),
                        ],
                      )
                    : Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          for (var i = 0; i < buttons.length; i++) ...[
                            if (i > 0) const SizedBox(height: 8),
                            buttons[i],
                          ],
                        ],
                      ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _withMessage(Widget buttons) {
    final message = widget.message;
    if (message == null) return buttons;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [message, const SizedBox(height: 10), buttons],
    );
  }
}

class _DecisionButton extends StatelessWidget {
  const _DecisionButton({
    required this.action,
    required this.running,
    required this.enabled,
    required this.onPressed,
  });

  final DecisionAction action;
  final bool running;
  final bool enabled;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    const minimum = Size.fromHeight(kDecisionButtonHeight);
    final callback = enabled ? onPressed : null;
    final label = Row(
      mainAxisSize: MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (running) ...[
          const SizedBox(
            width: 16,
            height: 16,
            child: CircularProgressIndicator(strokeWidth: 2, color: null),
          ),
          const SizedBox(width: 8),
        ],
        Flexible(child: Text(action.label, textAlign: TextAlign.center)),
      ],
    );
    switch (action.kind) {
      case DecisionKind.primary:
        return FilledButton(
          onPressed: callback,
          style: FilledButton.styleFrom(minimumSize: minimum),
          child: label,
        );
      case DecisionKind.secondary:
        return OutlinedButton(
          onPressed: callback,
          style: OutlinedButton.styleFrom(minimumSize: minimum),
          child: label,
        );
      case DecisionKind.destructive:
        return OutlinedButton(
          onPressed: callback,
          style: OutlinedButton.styleFrom(
            minimumSize: minimum,
            foregroundColor: status.blocked,
            side: BorderSide(color: scheme.error.withValues(alpha: 0.4)),
          ),
          child: label,
        );
    }
  }
}
