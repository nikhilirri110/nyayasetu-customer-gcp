import 'dart:io' show Platform;
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../app/theme/spacing.dart';
import '../app/theme/typography.dart';
import 'motion.dart';
import 'sheet.dart';

/// One line of text that, when it does not fit, scrolls sideways so all of it
/// can be read: it waits [startDelay], moves at [speed] points a second,
/// rests [endPause] at the end, then starts over. Text that fits is plain.
///
/// With Reduce Motion it never moves: it wraps to [staticLines] lines
/// instead. Tapping text that does not fit shows all of it in a sheet.
class MarqueeText extends StatefulWidget {
  const MarqueeText(
    this.text, {
    super.key,
    required this.style,
    this.staticLines = 2,
    this.textScaler,
    this.speed = 30,
    this.startDelay = const Duration(milliseconds: 1500),
    this.endPause = const Duration(seconds: 2),
    this.semanticsHeader = false,
  });

  final String text;
  final TextStyle style;

  /// Lines to wrap to when it may not move (Reduce Motion).
  final int staticLines;
  final TextScaler? textScaler;

  /// Points a second.
  final double speed;
  final Duration startDelay;
  final Duration endPause;

  /// Read out as a heading.
  final bool semanticsHeader;

  /// Moves under `flutter test` only when a test turns this on: an endless
  /// animation would keep `pumpAndSettle` from settling.
  @visibleForTesting
  static bool? debugAnimate;

  static final bool _underTest = !kIsWeb && Platform.environment.containsKey('FLUTTER_TEST');

  static bool get _animate => debugAnimate ?? !_underTest;

  @override
  State<MarqueeText> createState() => _MarqueeTextState();
}

class _MarqueeTextState extends State<MarqueeText> with SingleTickerProviderStateMixin {
  late final AnimationController _loop = AnimationController(vsync: this);
  double _overflow = 0;

  @override
  void dispose() {
    _loop.dispose();
    super.dispose();
  }

  /// Starts or stops the loop for [overflow] points of hidden text.
  void _sync(double overflow, bool move) {
    if (!move || overflow <= 0) {
      if (_loop.isAnimating) _loop.stop();
      _loop.value = 0;
      _overflow = overflow;
      return;
    }
    if (overflow == _overflow && _loop.isAnimating) return;
    _overflow = overflow;
    final scroll = Duration(milliseconds: (overflow / widget.speed * 1000).round());
    _loop.duration = widget.startDelay + scroll + widget.endPause;
    _loop.repeat();
  }

  double _offset() {
    final total = _loop.duration?.inMilliseconds ?? 0;
    if (total == 0) return 0;
    final t = _loop.value * total;
    final start = widget.startDelay.inMilliseconds;
    final scroll = _overflow / widget.speed * 1000;
    if (t < start) return 0;
    if (t < start + scroll) return (t - start) / scroll * _overflow;
    return _overflow;
  }

  void _showAll(BuildContext context) {
    AppSheet.show<void>(context, useRootNavigator: true, child: SelectableText(widget.text, style: AppText.of(context).body.copyWith(height: 1.45)));
  }

  @override
  Widget build(BuildContext context) {
    final scaler = widget.textScaler ?? MediaQuery.textScalerOf(context);
    return LayoutBuilder(
      builder: (context, box) {
        final painter = TextPainter(text: TextSpan(text: widget.text, style: widget.style), textDirection: Directionality.of(context), textScaler: scaler, maxLines: 1)
          ..layout();
        final width = painter.width;
        final height = painter.height;
        painter.dispose();
        final overflow = width - box.maxWidth;
        final still = reduceMotion(context) || !MarqueeText._animate;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _sync(overflow + Space.x4, !still && overflow > 0);
        });

        Widget body;
        if (overflow <= 0) {
          body = Text(widget.text, style: widget.style, textScaler: scaler, maxLines: 1);
        } else if (still) {
          body = Text(widget.text, style: widget.style, textScaler: scaler, maxLines: widget.staticLines, overflow: TextOverflow.ellipsis);
        } else {
          // Faded at the edges so the moving text slides in and out softly.
          final line = Padding(
            padding: const EdgeInsetsDirectional.only(end: Space.x4),
            child: Text(widget.text, style: widget.style, textScaler: scaler, maxLines: 1, softWrap: false),
          );
          // Faded at the trailing edge, and at the leading edge once it moves,
          // so the text slides in and out softly.
          body = SizedBox(
            height: height,
            child: AnimatedBuilder(
              animation: _loop,
              child: line,
              builder: (context, child) {
                final dx = _offset();
                return ShaderMask(
                  blendMode: BlendMode.dstIn,
                  shaderCallback: (rect) {
                    final edge = math.min(16 / rect.width, 0.5);
                    return LinearGradient(
                      stops: [0, edge, 1 - edge, 1],
                      colors: [dx > 0 ? Colors.transparent : Colors.black, Colors.black, Colors.black, Colors.transparent],
                    ).createShader(rect);
                  },
                  child: ClipRect(
                    child: OverflowBox(
                      alignment: AlignmentDirectional.centerStart,
                      maxWidth: double.infinity,
                      child: Transform.translate(offset: Offset(-dx, 0), child: child),
                    ),
                  ),
                );
              },
            ),
          );
        }
        if (overflow > 0) {
          body = GestureDetector(behavior: HitTestBehavior.opaque, onTap: () => _showAll(context), child: body);
        }
        return Semantics(
          header: widget.semanticsHeader,
          label: widget.text,
          excludeSemantics: true,
          onTap: overflow > 0 ? () => _showAll(context) : null,
          child: body,
        );
      },
    );
  }
}
