import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// True when the person asked the phone to reduce motion (iOS Reduce Motion,
/// Android "Remove animations"). Every looping animation in the app checks this.
bool reduceMotion(BuildContext context) => MediaQuery.disableAnimationsOf(context);

/// A slow fade in and out, like the web's `animate-pulse`. Does nothing when
/// [active] is false or when the phone asks for reduced motion, so a screen that
/// only has pulsing parts settles and tests can `pumpAndSettle`.
class Pulse extends StatefulWidget {
  const Pulse({
    super.key,
    required this.child,
    this.active = true,
    this.lowestOpacity = 0.5,
    this.period = const Duration(milliseconds: 2000),
  });

  final Widget child;
  final bool active;
  final double lowestOpacity;

  /// One full cycle: bright, dim, bright.
  final Duration period;

  @override
  State<Pulse> createState() => _PulseState();
}

class _PulseState extends State<Pulse> with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: widget.period ~/ 2,
  );
  late final Animation<double> _opacity = Tween<double>(
    begin: 1,
    end: widget.lowestOpacity,
  ).animate(CurvedAnimation(parent: _controller, curve: Curves.easeInOut));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(Pulse oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
  }

  void _sync() {
    final shouldRun = widget.active && !reduceMotion(context);
    if (shouldRun) {
      if (!_controller.isAnimating) _controller.repeat(reverse: true);
    } else {
      _controller.stop();
      _controller.value = 0;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(opacity: _opacity, child: widget.child);
}

/// A pull-to-refresh callback that taps the phone's haptic once as the
/// refresh starts, so the pull is felt as well as seen.
Future<void> Function() withRefreshHaptic(Future<void> Function() refresh) => () {
  HapticFeedback.mediumImpact();
  return refresh();
};
