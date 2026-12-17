import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/ui/adaptive/native_ui.dart';
import 'tab_bar.dart';

/// The bottom bar on iOS 26 and later, drawn by UIKit
/// (`ios/Runner/NativeTabBar.swift`): a Liquid Glass UITabBar with the four
/// tabs and Lisa as a separate circular glass button at its trailing end, the
/// place iOS 26 gives the search tab. UIKit draws the glass, the text
/// vibrancy, the badges, dark mode and Reduce Transparency; Flutter keeps the
/// selection and decides what each tap does.
///
/// It is a platform view at the bottom of the signed-in shell. Pages pushed
/// over the shell, and Flutter's sheets and dialogs, are drawn above it.
class NativeTabBar extends StatefulWidget {
  const NativeTabBar({
    super.key,
    required this.tabs,
    required this.selected,
    required this.onSelect,
    required this.onLisa,
    required this.onLisaLong,
    this.badges = const [0, 0, 0, 0],
    this.lisaLabel = 'Ask Lisa',
    this.lisaHint,
    this.placeholder,
  });

  final List<TabItem> tabs;

  /// 0 to 3, or -1 when none is.
  final int selected;
  final ValueChanged<int> onSelect;
  final VoidCallback onLisa;
  final VoidCallback onLisaLong;
  final List<int> badges;
  final String lisaLabel;
  final String? lisaHint;

  /// Drawn until UIKit's bar has appeared (the platform view takes a moment
  /// at launch): the Flutter bar, laid out the same, so nothing pops in.
  final Widget? placeholder;

  static const viewType = 'com.councilgpt.os/tab_bar';

  /// The strip the bar takes at the bottom of the screen: room for the glass
  /// capsule's shadow, the 62 point capsule, and the gap UIKit keeps under it
  /// above the home indicator (see `TabBarContainer.layoutSubviews`).
  static double heightFor(double safeBottom) => 6 + 62 + math.max(safeBottom - 13, 8);

  @override
  State<NativeTabBar> createState() => _NativeTabBarState();
}

class _NativeTabBarState extends State<NativeTabBar> {
  bool _shown = false;
  static const _eager = <Factory<OneSequenceGestureRecognizer>>{Factory<OneSequenceGestureRecognizer>(EagerGestureRecognizer.new)};

  MethodChannel? _channel;
  Map<String, Object?>? _sent;

  Map<String, Object?> _args(double safeBottom) => {
    'tabs': [
      for (final t in widget.tabs) {'title': t.title, 'symbol': t.symbol, 'selectedSymbol': t.selectedSymbol},
    ],
    'selected': widget.selected,
    'badges': widget.badges,
    'lisaLabel': widget.lisaLabel,
    'lisaHint': widget.lisaHint,
    'bottomInset': safeBottom,
    'tint': NativeUi.tint,
  };

  void _created(int id) {
    final channel = MethodChannel('${NativeTabBar.viewType}/$id');
    channel.setMethodCallHandler((call) async {
      switch (call.method) {
        case 'select':
          final i = call.arguments as int;
          widget.onSelect(i);
          // The tab may not change (a tab that only opens a page): put
          // UIKit's highlight back on what Dart says is selected.
          WidgetsBinding.instance.addPostFrameCallback((_) => _push(force: true));
        case 'lisa':
          widget.onLisa();
        case 'lisaLong':
          widget.onLisaLong();
      }
      return null;
    });
    _channel = channel;
    // UIKit draws the view on its next frame or two; then the placeholder goes.
    Future<void>.delayed(const Duration(milliseconds: 150), () {
      if (mounted) setState(() => _shown = true);
    });
  }

  void _push({bool force = false}) {
    final channel = _channel;
    if (channel == null || !mounted) return;
    final args = _args(MediaQuery.viewPaddingOf(context).bottom);
    if (!force && mapEquals(_deep(args), _deep(_sent))) return;
    _sent = args;
    channel.invokeMethod<void>('update', args).catchError((_) {});
  }

  // Compares nested lists and maps by value.
  static Map<String, Object?>? _deep(Map<String, Object?>? m) => m == null ? null : {for (final e in m.entries) e.key: e.value is List || e.value is Map ? e.value.toString() : e.value};

  @override
  Widget build(BuildContext context) {
    final safeBottom = MediaQuery.viewPaddingOf(context).bottom;
    WidgetsBinding.instance.addPostFrameCallback((_) => _push());
    final args = _args(safeBottom);
    _sent ??= args;
    final view = UiKitView(
      viewType: NativeTabBar.viewType,
      creationParams: args,
      creationParamsCodec: const StandardMessageCodec(),
      onPlatformViewCreated: _created,
      // UIKit takes a touch on the bar at once: no Flutter gesture competes
      // for it, and a sheet or page drawn over the bar takes its touches by
      // hit test. Blocking through Flutter's gesture arena is not needed
      // here and can leave UIKit's recognizers stale (flutter/flutter#175099).
      gestureRecognizers: _eager,
      gestureBlockingPolicy: UiKitViewGestureBlockingPolicy.doNotBlockGesture,
    );
    return SizedBox(
      height: NativeTabBar.heightFor(safeBottom),
      child: Stack(
        children: [
          if (!_shown && widget.placeholder != null) Positioned(left: 0, right: 0, bottom: 0, child: IgnorePointer(child: widget.placeholder!)),
          Positioned.fill(child: view),
        ],
      ),
    );
  }
}
