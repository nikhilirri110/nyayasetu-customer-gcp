import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../app/theme/spacing.dart';

import '../app/theme/tokens.dart';
import '../app/theme/typography.dart';
import 'list_row.dart';

/// The app's modal bottom sheet: grabber on top, drag down or tap outside to
/// dismiss, and it lifts above the keyboard so a field inside stays visible.
abstract final class AppSheet {
  /// Shows [child] in a sheet and completes with whatever is passed to
  /// `Navigator.pop`, or null if the sheet was dismissed.
  ///
  /// [useRootNavigator]: open over the whole app, tab bar included, even from
  /// inside a tab's own navigator.
  ///
  /// [hold]: while it is true the sheet stays up (no drag down, no tap
  /// outside, no back), for a sheet whose request is still on its way.
  static Future<T?> show<T>(
    BuildContext context, {
    required Widget child,
    String? title,
    bool useRootNavigator = false,
    ValueListenable<bool>? hold,
  }) {
    if (hold == null) {
      return showModalBottomSheet<T>(
        context: context,
        useRootNavigator: useRootNavigator,
        isScrollControlled: true,
        useSafeArea: true,
        showDragHandle: true,
        enableDrag: true,
        isDismissible: true,
        builder: (_) => _SheetBody(title: title, child: child),
      );
    }
    final navigator = Navigator.of(context, rootNavigator: useRootNavigator);
    final localizations = MaterialLocalizations.of(context);
    return navigator.push(
      _HeldSheetRoute<T>(
        hold: hold,
        builder: (_) => ValueListenableBuilder<bool>(
          valueListenable: hold,
          builder: (context, held, body) => PopScope(canPop: !held, child: body!),
          child: _SheetBody(title: title, child: child),
        ),
        capturedThemes: InheritedTheme.capture(from: context, to: navigator.context),
        isScrollControlled: true,
        useSafeArea: true,
        showDragHandle: true,
        barrierLabel: localizations.scrimLabel,
        barrierOnTapHint: localizations.scrimOnTapHint(localizations.bottomSheetLabel),
        modalBarrierColor: Theme.of(context).bottomSheetTheme.modalBarrierColor,
      ),
    );
  }

  /// A short list of things to do with something (open, share, delete). Completes
  /// with the [SheetAction.id] picked, or null if dismissed.
  static Future<String?> actions(
    BuildContext context, {
    required List<SheetAction> actions,
    String? title,
    bool useRootNavigator = true,
  }) {
    return show<String>(
      context,
      title: title,
      useRootNavigator: useRootNavigator,
      child: Builder(
        builder: (sheet) {
          final status = StatusColors.of(sheet);
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final a in actions)
                ListRow(
                  title: a.label,
                  leading: Icon(a.icon, size: 22, color: a.destructive ? status.blocked : null),
                  divider: false,
                  padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                  onTap: () => Navigator.of(sheet).pop(a.id),
                ),
            ],
          );
        },
      ),
    );
  }
}

/// One row of [AppSheet.actions].
class SheetAction {
  const SheetAction(this.id, this.icon, this.label, {this.destructive = false, this.symbol, this.checked = false, this.subtitle});

  final String id;
  final IconData icon;
  final String label;

  /// Shown in the blocked colour, for deleting.
  final bool destructive;

  /// The SF Symbol for the native iOS menu (`square.and.arrow.down`); none
  /// shows no image there.
  final String? symbol;

  /// The current choice: a checkmark in the native iOS menu.
  final bool checked;

  /// A second line in the native iOS menu (a count, a hint).
  final String? subtitle;
}

class _SheetBody extends StatelessWidget {
  const _SheetBody({required this.child, this.title});

  final Widget child;
  final String? title;

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    final text = AppText.of(context);
    // Room for the keyboard when it is up, otherwise the home indicator.
    final bottom = math.max(media.viewInsets.bottom, media.viewPadding.bottom);
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: media.size.height * 0.9 - kMinInteractiveDimension),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (title != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(Space.gutter, 0, Space.gutter, Space.x3),
              child: Semantics(header: true, child: Text(title!, style: text.title)),
            ),
          Flexible(
            child: SingleChildScrollView(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: EdgeInsets.fromLTRB(Space.gutter, 0, Space.gutter, Space.x4 + bottom),
              child: child,
            ),
          ),
        ],
      ),
    );
  }
}

/// A sheet that cannot be dragged down or tapped away while [hold] is true.
class _HeldSheetRoute<T> extends ModalBottomSheetRoute<T> {
  _HeldSheetRoute({
    required this.hold,
    required super.builder,
    super.capturedThemes,
    super.barrierLabel,
    super.barrierOnTapHint,
    super.modalBarrierColor,
    required super.isScrollControlled,
    super.showDragHandle,
    super.useSafeArea,
  }) {
    hold.addListener(_changed);
  }

  final ValueListenable<bool> hold;

  void _changed() {
    if (isActive) changedInternalState();
  }

  @override
  bool get enableDrag => !hold.value;

  // The route keeps its page once built; rebuilt here so a change to [hold]
  // reaches the sheet's drag.
  @override
  Widget buildPage(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation) => ValueListenableBuilder<bool>(
    valueListenable: hold,
    builder: (context, _, _) => super.buildPage(context, animation, secondaryAnimation),
  );

  @override
  bool get isDismissible => !hold.value;

  @override
  void dispose() {
    hold.removeListener(_changed);
    super.dispose();
  }
}
