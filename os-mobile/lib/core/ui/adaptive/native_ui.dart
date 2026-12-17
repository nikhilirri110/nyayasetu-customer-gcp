import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../app/theme/tokens.dart';

/// The bridge to UIKit for menus, action sheets, alerts and date pickers
/// (`ios/Runner/NativeUi.swift`). What UIKit presents gets the system look,
/// Liquid Glass on iOS 26 and later; what Flutter draws never does.
///
/// Native presentation is on only on a real iOS runtime. Under `flutter test`
/// it is off, so widget tests run the Flutter fallback (today's sheets and
/// dialogs); a test that wants the native path sets [debugAvailable] and mocks
/// [channel].
abstract final class NativeUi {
  static const channel = MethodChannel('com.councilgpt.os/native_ui');

  /// Forces [available] in tests; null means "decide from the platform".
  @visibleForTesting
  static bool? debugAvailable;

  static final bool _runtime = !kIsWeb && Platform.isIOS && !Platform.environment.containsKey('FLUTTER_TEST');

  /// The native channel can be used at all (iOS, not a test).
  static bool get available => debugAvailable ?? _runtime;

  /// The screen is drawn the iOS way and the native channel can be used. Keyed
  /// on the theme's platform, so a test that renders the iOS look still gets
  /// the Flutter fallback unless [debugAvailable] is set.
  static bool useNative(BuildContext context) => available && Theme.of(context).platform == TargetPlatform.iOS;

  /// The brand tint for native controls, light and dark.
  static Map<String, int> get tint => {
    'light': Tokens.lightScheme.primary.toARGB32(),
    'dark': Tokens.darkScheme.primary.toARGB32(),
  };

  /// Calls [method]. Completes with `(true, value)` when UIKit answered, and
  /// `(false, null)` when the channel is missing or failed, so the caller
  /// falls back to the Flutter widget.
  static Future<(bool, Object?)> invoke(String method, Map<String, Object?> args) async {
    try {
      final value = await channel.invokeMethod<Object?>(method, args);
      return (true, value);
    } on MissingPluginException {
      return (false, null);
    } on PlatformException {
      return (false, null);
    }
  }

  /// Where [context]'s widget is on screen, in the Flutter view's points (the
  /// rect native menus and popovers grow from). Null when it is not laid out.
  static Rect? rectOf(BuildContext context) {
    final box = context.findRenderObject();
    if (box is! RenderBox || !box.attached || !box.hasSize) return null;
    return box.localToGlobal(Offset.zero) & box.size;
  }

  static Map<String, double>? rectArgs(Rect? r) => r == null ? null : {'x': r.left, 'y': r.top, 'w': r.width, 'h': r.height};

  /// Where the last finger went down, in global coordinates ([TapTracker]).
  static Offset? lastTap;

  /// iOS Reduce Transparency is on: Flutter-drawn bars and sheets drop their
  /// blur for an opaque surface. Read at start and whenever the app comes back
  /// ([TapTracker]); Flutter does not report it itself.
  static final reduceTransparency = ValueNotifier<bool>(false);

  /// The bottom bar is UIKit's own (iOS 26 and later: a glass UITabBar with
  /// Lisa as a separate glass button, `ios/Runner/NativeTabBar.swift`). Read
  /// once before the first frame ([loadCapabilities]).
  static bool nativeTabBar = false;

  /// Asks UIKit what it can draw natively, before the first frame.
  static Future<void> loadCapabilities() async {
    if (!available) return;
    final (ok, value) = await invoke('nativeTabBar', const {});
    nativeTabBar = ok && value == true;
  }

  static Future<void> refreshAccessibility() async {
    if (!available) return;
    final (ok, value) = await invoke('reduceTransparency', const {});
    if (ok) reduceTransparency.value = value == true;
  }

  /// The rect a native menu or popover grows from: [at] when given, else
  /// [anchor]'s widget when it is a control-sized thing. When [anchor] is a
  /// whole screen or list (a call made from a screen's state), the menu
  /// grows from where the finger went down instead.
  static Rect? anchorRect(BuildContext anchor, Rect? at) {
    if (at != null) return at;
    final own = rectOf(anchor);
    final screen = MediaQuery.maybeSizeOf(anchor);
    final small = own != null && screen != null && own.width * own.height <= screen.width * screen.height / 6;
    if (small) return own;
    final tap = lastTap;
    if (tap != null) return Rect.fromCenter(center: tap, width: 44, height: 44);
    return own;
  }
}

/// Keeps [NativeUi.lastTap] and [NativeUi.reduceTransparency] up to date.
/// Wraps the app once; it never takes a gesture from anything under it.
class TapTracker extends StatefulWidget {
  const TapTracker({super.key, required this.child});

  final Widget child;

  @override
  State<TapTracker> createState() => _TapTrackerState();
}

class _TapTrackerState extends State<TapTracker> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    NativeUi.refreshAccessibility();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) NativeUi.refreshAccessibility();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Listener(
    behavior: HitTestBehavior.translucent,
    onPointerDown: (e) => NativeUi.lastTap = e.position,
    child: widget.child,
  );
}

/// Draw without blur: iOS Reduce Transparency, or Increase Contrast.
bool reduceTransparency(BuildContext context) => NativeUi.reduceTransparency.value || MediaQuery.highContrastOf(context);
