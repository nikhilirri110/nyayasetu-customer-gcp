import 'package:flutter/material.dart';

import '../app/theme/tokens.dart';
import 'motion.dart';

/// Lisa's mark: the broken "L" of law with a diamond set in the gap.
///
/// Drawn from the same geometry as `assets/brand/lisa-*.svg` and the web's
/// `LisaGlyph`. The L takes the text colour; the diamond is Lisa's one accent
/// and breathes only while she works.
class LisaMark extends StatelessWidget {
  const LisaMark({super.key, this.size = 24, this.working = false});

  final double size;

  /// True while Lisa is planning or running. Ignored when Reduce Motion is on.
  final bool working;

  @override
  Widget build(BuildContext context) {
    final ink = Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.85);
    final accent = StatusColors.of(context).lisaAccent;
    return Semantics(
      label: working ? 'Lisa, working' : 'Lisa',
      image: true,
      excludeSemantics: true,
      child: SizedBox(
        width: size,
        height: size,
        child: Stack(
          fit: StackFit.expand,
          children: [
            CustomPaint(painter: _LisaPainter(ink: ink, accent: null)),
            Pulse(
              active: working,
              child: CustomPaint(painter: _LisaPainter(ink: null, accent: accent)),
            ),
          ],
        ),
      ),
    );
  }
}

/// Paints either the L (when [ink] is set) or the diamond (when [accent] is set),
/// so the diamond can pulse on its own layer.
class _LisaPainter extends CustomPainter {
  _LisaPainter({this.ink, this.accent});

  final Color? ink;
  final Color? accent;

  @override
  void paint(Canvas canvas, Size size) {
    // 100 x 100 viewBox, then the web's translate(50,50) scale(1.12) translate(-51,-49.5).
    canvas.scale(size.width / 100, size.height / 100);
    canvas.translate(50, 50);
    canvas.scale(1.12);
    canvas.translate(-51, -49.5);
    if (ink != null) {
      final paint = Paint()..color = ink!;
      canvas.drawRect(const Rect.fromLTWH(30, 13, 13, 35), paint);
      canvas.drawRect(const Rect.fromLTWH(30, 73, 43, 13), paint);
    }
    if (accent != null) {
      final diamond = Path()
        ..moveTo(36.5, 52)
        ..lineTo(44, 59.5)
        ..lineTo(36.5, 67)
        ..lineTo(29, 59.5)
        ..close();
      canvas.drawPath(diamond, Paint()..color = accent!);
    }
  }

  @override
  bool shouldRepaint(_LisaPainter old) => old.ink != ink || old.accent != accent;
}
