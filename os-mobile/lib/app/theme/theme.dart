import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'spacing.dart';

import 'tokens.dart';
import 'typography.dart';

/// Smallest touch target anywhere in the app, in logical points.
const double kMinTouchTarget = 44;

/// Height of the pinned approve and reject buttons.
const double kDecisionButtonHeight = 48;

/// The light and dark [ThemeData]. Both carry [StatusColors] and [AppText]
/// as theme extensions: `StatusColors.of(context)`, `AppText.of(context)`.
abstract final class AppTheme {
  static ThemeData light() => _build(Tokens.lightScheme, Tokens.lightStatus);

  static ThemeData dark() => _build(Tokens.darkScheme, Tokens.darkStatus);

  /// iOS has no ink ripple: a press shows a soft highlight and nothing spreads
  /// from the finger. Read when the theme is built, so a test that overrides
  /// the platform gets the matching look.
  static bool get _ios => switch (defaultTargetPlatform) {
    TargetPlatform.iOS || TargetPlatform.macOS => true,
    _ => false,
  };

  static ThemeData _build(ColorScheme scheme, StatusColors status) {
    final ios = _ios;
    final text = AppText.withColors(ink: scheme.onSurface, muted: status.mutedFg);
    final textTheme = TextTheme(
      displayMedium: text.display,
      headlineSmall: text.display,
      titleLarge: text.title,
      titleMedium: text.body.weight(500),
      labelSmall: text.section,
      labelLarge: text.body.weight(500),
      bodyLarge: text.body,
      bodyMedium: text.body,
      bodySmall: text.meta,
    );
    const shape = RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(8)));
    const minSize = Size(kMinTouchTarget, kMinTouchTarget);

    return ThemeData(
      useMaterial3: true,
      brightness: scheme.brightness,
      colorScheme: scheme,
      scaffoldBackgroundColor: scheme.surface,
      canvasColor: scheme.surface,
      fontFamily: AppText.sansFamily,
      textTheme: textTheme,
      primaryTextTheme: textTheme,
      dividerColor: status.border,
      dividerTheme: DividerThemeData(color: status.border, thickness: 1, space: 1),
      extensions: [status, text],
      materialTapTargetSize: MaterialTapTargetSize.padded,
      splashFactory: ios ? NoSplash.splashFactory : null,
      highlightColor: ios ? scheme.onSurface.withValues(alpha: 0.06) : null,
      visualDensity: VisualDensity.standard,
      appBarTheme: AppBarTheme(
        backgroundColor: scheme.surface,
        foregroundColor: scheme.onSurface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        titleTextStyle: text.title,
        // An icon action's glyph (24pt in a 48pt target) and a text action's
        // label both end on the page gutter.
        actionsPadding: const EdgeInsetsDirectional.only(end: Space.gutter - 12),
      ),
      cardTheme: CardThemeData(
        color: scheme.surfaceContainerLowest,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: const BorderRadius.all(Radius.circular(12)),
          side: BorderSide(color: status.border),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: minSize,
          shape: shape,
          textStyle: text.body.weight(500),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: minSize,
          shape: shape,
          side: BorderSide(color: status.border),
          textStyle: text.body.weight(500),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          minimumSize: minSize,
          shape: shape,
          textStyle: text.body.weight(500),
        ),
      ),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(minimumSize: minSize),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: scheme.surfaceContainerLowest,
        hintStyle: text.body.copyWith(color: status.mutedFg),
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        border: _inputBorder(status.border),
        enabledBorder: _inputBorder(status.border),
        focusedBorder: _inputBorder(scheme.primary, width: 1.5),
        errorBorder: _inputBorder(scheme.error),
        focusedErrorBorder: _inputBorder(scheme.error, width: 1.5),
      ),
      // iOS 26 sheets: larger corner radius and a short, soft grabber.
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: scheme.surfaceContainerLowest,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        dragHandleSize: ios ? const Size(36, 5) : null,
        dragHandleColor: ios ? scheme.onSurface.withValues(alpha: 0.18) : null,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(ios ? 28 : 16)),
        ),
      ),
      // iOS: the toast is a short capsule floating above the tab bar.
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: ios ? scheme.onSurface.withValues(alpha: 0.92) : scheme.onSurface,
        contentTextStyle: text.body.copyWith(color: scheme.surface),
        shape: ios ? const StadiumBorder() : shape,
        insetPadding: ios ? const EdgeInsets.fromLTRB(Space.x6, 0, Space.x6, Space.x3) : null,
        elevation: ios ? 0 : null,
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(color: scheme.primary),
      // No side padding around a switch, so its edge sits on the row's
      // trailing line like a chevron or a text action.
      switchTheme: const SwitchThemeData(padding: EdgeInsets.zero),
    );
  }

  static OutlineInputBorder _inputBorder(Color color, {double width = 1}) {
    return OutlineInputBorder(
      borderRadius: const BorderRadius.all(Radius.circular(8)),
      borderSide: BorderSide(color: color, width: width),
    );
  }
}
