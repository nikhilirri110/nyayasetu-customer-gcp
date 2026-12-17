import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/me.dart';
import '../features/matters/shell_matters.dart';
import '../ui/lisa_mark.dart';
import 'ask_sheet.dart';
import 'tab_bar.dart' show LisaOrbSize;
import 'theme/tokens.dart';

/// What a tap on the Lisa button does: the Ask Lisa sheet (type, or tap the
/// microphone in it to talk). Swappable in tests.
typedef OrbTapAction = void Function(BuildContext context, WidgetRef ref);

final lisaOrbTapProvider = Provider<OrbTapAction>(
  (ref) =>
      (context, ref) => AskSheet.show(context),
);

/// What a long press does: the same sheet, already talking to Lisa when the
/// firm has voice (it stays in text, with one line, if voice cannot start).
void lisaLongPress(BuildContext context, WidgetRef ref) => AskSheet.show(context, voice: ref.read(firmProvider)?.features.voiceAgent ?? false);

/// Lisa's button in the Flutter-drawn bar (Android, and iOS before 26): her
/// mark on a quiet disc. Calm on purpose: no glow; the diamond breathes only
/// while she works.
class LisaOrb extends ConsumerWidget {
  const LisaOrb({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final dark = scheme.brightness == Brightness.dark;
    final working = ref.watch(shellMattersProvider.select((m) => m.lisaWorking));
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    final size = LisaOrbSize.of(context);
    return Semantics(
      button: true,
      label: 'Ask Lisa',
      hint: 'Touch and hold to talk',
      excludeSemantics: true,
      onTap: () => ref.read(lisaOrbTapProvider)(context, ref),
      onLongPress: () => lisaLongPress(context, ref),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () {
          HapticFeedback.lightImpact();
          ref.read(lisaOrbTapProvider)(context, ref);
        },
        onLongPress: () {
          HapticFeedback.mediumImpact();
          lisaLongPress(context, ref);
        },
        child: Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            // iOS: the same opaque surface as the capsule beside it. Android:
            // Material 3's FAB, a rounded square on the container colour.
            shape: ios ? BoxShape.circle : BoxShape.rectangle,
            borderRadius: ios ? null : BorderRadius.circular(16),
            color: ios ? (dark ? scheme.surfaceContainerHighest : scheme.surfaceContainerLowest) : status.paper,
            border: Border.all(color: status.border, width: ios ? 0.5 : 1),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: dark ? 0.40 : 0.12),
                blurRadius: ios ? 16 : 8,
                offset: Offset(0, ios ? 4 : 3),
              ),
            ],
          ),
          alignment: Alignment.center,
          child: LisaMark(size: 30, working: working),
        ),
      ),
    );
  }
}
